/**
 * Safe Zero-Downtime WebP Activation Script for Qamar Fragrances.
 *
 * Pre-flight guard:
 *   Refuses to switch Neon DB `products.images` to `.webp` unless the live
 *   deployment (`PUBLIC_APP_URL` or `https://qamar-fragrances.com`) already serves
 *   converted `.webp` assets with HTTP 200 and `image/webp` Content-Type.
 *
 * Usage:
 *   node --env-file=.env scripts/activate_webp_images.mjs
 *   node --env-file=.env scripts/activate_webp_images.mjs --skip-remote-check
 *   node --env-file=.env scripts/activate_webp_images.mjs --prune-originals
 */

import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const PUBLIC_IMAGES_DIR = path.resolve('public/qamar-images');
const CANONICAL_SEED_PATH = path.resolve('scripts/seed_data/qamar_canonical.json');
const args = new Set(process.argv.slice(2));
const skipRemoteCheck = args.has('--skip-remote-check');
const pruneOriginals = args.has('--prune-originals');
const siteBase = String(process.env.PUBLIC_APP_URL || 'https://qamar-fragrances.com').replace(/\/+$/, '');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function buildWebpUpgradeMap() {
  const files = new Set(fs.readdirSync(PUBLIC_IMAGES_DIR));
  const map = new Map(); // originalFilename -> webpFilename
  const originalsToPrune = [];

  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (!['.jpg', '.jpeg', '.png'].includes(ext)) continue;
    if (file === 'dcfeffa82651d149.png') continue; // Preserve favicon PNG

    const base = file.slice(0, -ext.length);
    const webpName = `${base}.webp`;
    if (!files.has(webpName)) continue;

    const origSize = fs.statSync(path.join(PUBLIC_IMAGES_DIR, file)).size;
    const webpSize = fs.statSync(path.join(PUBLIC_IMAGES_DIR, webpName)).size;
    if (webpSize > 0 && webpSize < origSize) {
      map.set(file, webpName);
      originalsToPrune.push(file);
    }
  }
  return { map, originalsToPrune, allFiles: files };
}

async function verifyLiveWebpServed(samples) {
  for (const webpFile of samples) {
    const url = `${siteBase}/qamar-images/${webpFile}`;
    const res = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA } });
    const ct = res.headers.get('content-type') || '';
    await res.body?.cancel?.().catch(() => {});
    if (!res.ok || !ct.toLowerCase().includes('image/webp')) {
      throw new Error(
        `Live site check failed for ${url}: HTTP ${res.status} (${ct || 'no content-type'}). ` +
          'Commit and deploy public/qamar-images/*.webp to Vercel first before switching the database.'
      );
    }
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required (pass --env-file=.env).');
  }

  const { map, originalsToPrune } = buildWebpUpgradeMap();
  if (map.size === 0) {
    console.log('No smaller .webp upgrade pairs found in public/qamar-images/.');
    return;
  }

  const webpList = [...map.values()];
  const samples = [webpList[0], webpList[Math.floor(webpList.length / 2)], webpList[webpList.length - 1]];

  if (!skipRemoteCheck) {
    console.log(`Verifying live WebP availability on ${siteBase} (${samples.length} samples)...`);
    await verifyLiveWebpServed(samples);
    console.log('Live CDN confirmed HTTP 200 image/webp for all samples.');
  }

  const sql = neon(process.env.DATABASE_URL);
  const rows = await sql.query('SELECT id, images, variants FROM products');
  let dbRowsUpdated = 0;

  for (const row of rows) {
    let changed = false;
    const nextImages = (Array.isArray(row.images) ? row.images : []).map(url => {
      if (typeof url !== 'string' || !url.startsWith('/qamar-images/')) return url;
      const fname = url.slice('/qamar-images/'.length);
      const next = map.get(fname);
      if (next) {
        changed = true;
        return `/qamar-images/${next}`;
      }
      return url;
    });

    const nextVariants = (Array.isArray(row.variants) ? row.variants : []).map(v => {
      if (v && typeof v.image === 'string' && v.image.startsWith('/qamar-images/')) {
        const fname = v.image.slice('/qamar-images/'.length);
        const next = map.get(fname);
        if (next) {
          changed = true;
          return { ...v, image: `/qamar-images/${next}` };
        }
      }
      return v;
    });

    if (changed) {
      await sql.query(
        'UPDATE products SET images = $1::jsonb, variants = $2::jsonb, updated_at = NOW() WHERE id = $3',
        [JSON.stringify(nextImages), JSON.stringify(nextVariants), row.id]
      );
      dbRowsUpdated++;
    }
  }

  if (fs.existsSync(CANONICAL_SEED_PATH)) {
    let seedRaw = fs.readFileSync(CANONICAL_SEED_PATH, 'utf8');
    let seedReplacements = 0;
    for (const [orig, webp] of map.entries()) {
      const from = `/qamar-images/${orig}`;
      const to = `/qamar-images/${webp}`;
      if (seedRaw.includes(from)) {
        seedRaw = seedRaw.split(from).join(to);
        seedReplacements++;
      }
    }
    if (seedReplacements > 0) {
      fs.writeFileSync(CANONICAL_SEED_PATH, seedRaw, 'utf8');
      console.log(`Updated ${seedReplacements} references in canonical seed JSON.`);
    }
  }

  if (pruneOriginals) {
    for (const orig of originalsToPrune) {
      const fullPath = path.join(PUBLIC_IMAGES_DIR, orig);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    }
    console.log(`Pruned ${originalsToPrune.length} superseded original files.`);
  }

  console.log(`Done. Eligible WebP upgrades: ${map.size} | Neon DB product rows updated: ${dbRowsUpdated}`);
}

main().catch(err => {
  console.error('[activate_webp_images]', err.message);
  process.exitCode = 1;
});
