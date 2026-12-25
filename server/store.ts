import { neon } from '@neondatabase/serverless';
import { randomBytes, createHash } from 'node:crypto';
import { cancelOrder as cancelStoredOrder } from './orderWrites.js';
import { decodeDeliveryNotes } from '../src/utils/deliveryAddress.js';
import {
  calcDiscountPercentage,
  normalizeProductPricing,
  sanitizeVariantCompareAt
} from '../src/utils/pricing.js';
import { encryptSecret, safePublicErrorMessage, sanitizeText } from '../lib/security.js';
import { ensureBreachReportsTable, ensureSystemErrorsTable, recordSystemError } from '../lib/monitoring.js';
import { ensureBackgroundJobsTable, enqueueBackgroundJob, processDueBackgroundJobs } from './jobs.js';
import {
  buildServerOrderWhatsAppMessage,
  dispatchWhatsAppViaCrm,
  ensureWhatsAppNotificationsTable,
  resolveCrmConfig,
  resolveWhatsAppAutoTriggers,
  testWhatsAppCrmConnection,
  DEFAULT_WHATSAPP_TEMPLATES
} from './whatsappCrm.js';
import {
  toAdminPaymentGatewayState,
  resolvePaymentGatewayConfig
} from './paymentGateway.js';
import {
  dispatchAdminNotificationEmail,
  ensureEmailNotificationsTable,
  toAdminEmailState
} from './mailer.js';
import type { Product, Order, OrderStatus, PaymentMethod, PaymentStatus, StoreCollection, WhatsAppNotificationType } from '../src/types.js';

const queryClient = () => neon(process.env.DATABASE_URL || '');
const sql: any = Object.assign((strings: any, ...values: any[]) => queryClient()(strings, ...values), {
  query: (...args: any[]) => (queryClient().query as any)(...args)
});

let userCrmSchemaEnsured = false;
async function ensureUserCrmColumns() {
  if (userCrmSchemaEnsured) return;
  try {
    const existing = await sql`SELECT 1 FROM visitor_sessions LIMIT 1;`;
    if (Array.isArray(existing) && existing.length > 0) {
      userCrmSchemaEnsured = true;
      return;
    }
  } catch {
    // Table does not exist yet or schema is incomplete; proceed with initialization below.
  }
  try {
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;`;
    await sql`ALTER TABLE active_carts ADD COLUMN IF NOT EXISTS customer_id VARCHAR(100);`;
    await sql`ALTER TABLE active_carts ADD COLUMN IF NOT EXISTS customer_email VARCHAR(255);`;
    await sql`CREATE INDEX IF NOT EXISTS customer_activity_customer_idx ON customer_activity(customer_id, created_at DESC);`;
    await sql`
      CREATE TABLE IF NOT EXISTS visitor_sessions (
        session_id VARCHAR(120) PRIMARY KEY,
        customer_id VARCHAR(100),
        customer_name VARCHAR(200),
        customer_phone VARCHAR(40),
        customer_email VARCHAR(255),
        source_channel VARCHAR(80) NOT NULL DEFAULT 'direct',
        source_label VARCHAR(120) NOT NULL DEFAULT 'دخول مباشر / تطبيق المتجر',
        utm_source VARCHAR(150),
        utm_medium VARCHAR(150),
        utm_campaign VARCHAR(200),
        referrer TEXT,
        device_type VARCHAR(60),
        landing_path TEXT,
        last_path TEXT,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `;
    await sql`CREATE INDEX IF NOT EXISTS visitor_sessions_seen_idx ON visitor_sessions(last_seen_at DESC);`;
    await sql`CREATE INDEX IF NOT EXISTS visitor_sessions_customer_idx ON visitor_sessions(customer_id);`;
    await sql`
      INSERT INTO visitor_sessions (session_id, customer_name, customer_phone, first_seen_at, last_seen_at)
      SELECT ac.session_id, ac.customer_name, ac.customer_phone, ac.last_updated_at, ac.last_updated_at
      FROM active_carts ac
      WHERE ac.customer_id IS NULL
      ON CONFLICT (session_id) DO NOTHING;
    `;
    await sql`
      INSERT INTO visitor_sessions (session_id, first_seen_at, last_seen_at)
      SELECT ca.session_id, MIN(ca.created_at), MAX(ca.created_at)
      FROM customer_activity ca
      WHERE ca.customer_id IS NULL
      GROUP BY ca.session_id
      ON CONFLICT (session_id) DO NOTHING;
    `;
    userCrmSchemaEnsured = true;
  } catch {}
}

async function upsertVisitorSession(data: {
  sessionId?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  attribution?: any;
}) {
  const sid = String(data.sessionId || '').trim().slice(0, 120);
  if (!sid) return;
  const attr = data.attribution || {};
  const channel = String(attr.source_channel || 'direct').slice(0, 80);
  const label = String(attr.source_label || 'دخول مباشر / تطبيق المتجر').slice(0, 120);
  const utmSource = attr.utm_source ? String(attr.utm_source).slice(0, 150) : null;
  const utmMedium = attr.utm_medium ? String(attr.utm_medium).slice(0, 150) : null;
  const utmCampaign = attr.utm_campaign ? String(attr.utm_campaign).slice(0, 200) : null;
  const referrer = attr.referrer ? String(attr.referrer).slice(0, 300) : null;
  const deviceType = attr.device_type ? String(attr.device_type).slice(0, 60) : null;
  const landingPath = attr.landing_path ? String(attr.landing_path).slice(0, 300) : null;
  const lastPath = attr.last_path ? String(attr.last_path).slice(0, 300) : null;

  try {
    await sql`
      INSERT INTO visitor_sessions (
        session_id, customer_id, customer_name, customer_phone, customer_email,
        source_channel, source_label, utm_source, utm_medium, utm_campaign,
        referrer, device_type, landing_path, last_path, first_seen_at, last_seen_at
      )
      VALUES (
        ${sid}, ${data.customerId || null}, ${data.customerName || null}, ${data.customerPhone || null}, ${data.customerEmail || null},
        ${channel}, ${label}, ${utmSource}, ${utmMedium}, ${utmCampaign},
        ${referrer}, ${deviceType}, ${landingPath}, ${lastPath}, NOW(), NOW()
      )
      ON CONFLICT (session_id) DO UPDATE SET
        customer_id = COALESCE(EXCLUDED.customer_id, visitor_sessions.customer_id),
        customer_name = COALESCE(NULLIF(EXCLUDED.customer_name, ''), visitor_sessions.customer_name),
        customer_phone = COALESCE(NULLIF(EXCLUDED.customer_phone, ''), visitor_sessions.customer_phone),
        customer_email = COALESCE(NULLIF(EXCLUDED.customer_email, ''), visitor_sessions.customer_email),
        source_channel = CASE
          WHEN EXCLUDED.source_channel <> 'direct' THEN EXCLUDED.source_channel
          ELSE visitor_sessions.source_channel
        END,
        source_label = CASE
          WHEN EXCLUDED.source_channel <> 'direct' THEN EXCLUDED.source_label
          ELSE visitor_sessions.source_label
        END,
        utm_source = COALESCE(NULLIF(EXCLUDED.utm_source, ''), visitor_sessions.utm_source),
        utm_medium = COALESCE(NULLIF(EXCLUDED.utm_medium, ''), visitor_sessions.utm_medium),
        utm_campaign = COALESCE(NULLIF(EXCLUDED.utm_campaign, ''), visitor_sessions.utm_campaign),
        referrer = COALESCE(NULLIF(EXCLUDED.referrer, ''), visitor_sessions.referrer),
        device_type = COALESCE(NULLIF(EXCLUDED.device_type, ''), visitor_sessions.device_type),
        last_path = COALESCE(NULLIF(EXCLUDED.last_path, ''), visitor_sessions.last_path),
        last_seen_at = NOW();
    `;
  } catch {}
}

function summarizeInsightMetrics(recentViews: any[], orderRows: any[]) {
  const orders = (orderRows as any[]).map(mapRowToOrder);
  const executedOrders = orders.filter(o => o.order_status !== 'cancelled');
  const deliveredOrders = orders.filter(o => o.order_status === 'delivered');
  const cancelledOrders = orders.filter(o => o.order_status === 'cancelled');
  const totalSpent = executedOrders.reduce((s, o) => s + Number(o.total || 0), 0);

  const categoryMap = new Map<string, number>();
  for (const v of recentViews as any[]) {
    if (v.category) categoryMap.set(v.category, (categoryMap.get(v.category) || 0) + Number(v.view_count || 1));
  }
  for (const o of executedOrders) {
    for (const item of o.items || []) {
      const cat = item?.product?.category;
      if (cat) categoryMap.set(cat, (categoryMap.get(cat) || 0) + 2);
    }
  }
  const topCategories = Array.from(categoryMap.entries())
    .map(([category, score]) => ({ category, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const mappedViews = (recentViews as any[]).map(v => ({
    product_id: v.product_id,
    name_ar: v.name_ar,
    handle: v.handle,
    category: v.category,
    price: Number(v.price || 0),
    image: Array.isArray(v.images) && v.images[0] ? v.images[0] : '/qamar-images/626c06f2fe557fd9.webp',
    viewed_at: v.viewed_at,
    view_count: Number(v.view_count || 1)
  }));

  return {
    recentViews: mappedViews,
    orders,
    topCategories,
    stats: {
      total_orders: orders.length,
      executed_orders: executedOrders.length,
      delivered_orders: deliveredOrders.length,
      cancelled_orders: cancelledOrders.length,
      total_spent: totalSpent,
      views_count: mappedViews.length
    }
  };
}

function mapRowToProduct(row: any): Product {
  const specsObj = row.specs && typeof row.specs === 'object' ? row.specs : {};
  const details = specsObj.__product_data && typeof specsObj.__product_data === 'object' ? specsObj.__product_data : {};
  const publicSpecs = Object.fromEntries(
    Object.entries(specsObj).filter(([k, v]) => !k.startsWith('__') && !k.startsWith('description_') && typeof v === 'string')
  ) as Record<string, string>;
  const rawVariants = Array.isArray(row.variants) ? row.variants : [];
  const variants = rawVariants.map((v: any) => sanitizeVariantCompareAt(v));
  const sizeOptions = Array.isArray(row.size_options) ? row.size_options : variants.map((v: any) => v.label).filter(Boolean);
  const isSingleItem = specsObj.product_kind === 'single' || (variants.length === 0 && sizeOptions.length === 0);
  const categories = Array.isArray(row.categories) && row.categories.length ? row.categories : [row.category].filter(Boolean);
  const images = Array.isArray(row.images) && row.images.length ? row.images : ['/qamar-images/626c06f2fe557fd9.webp'];
  const currentPrice = Number(row.price || 0);
  const positiveVars = variants.filter((v: any) => Number(v.price) > 0);
  const minVariant = (positiveVars.length ? positiveVars : variants)
    .slice()
    .sort((a: any, b: any) => Number(a.price || 0) - Number(b.price || 0))[0];
  const rawOriginalPrice =
    variants.length > 1
      ? (minVariant?.compareAtPrice != null ? Number(minVariant.compareAtPrice) : null)
      : variants.length === 1
        ? (variants[0]?.compareAtPrice != null
            ? Number(variants[0].compareAtPrice)
            : row.old_price
              ? Number(row.old_price)
              : null)
        : row.old_price
          ? Number(row.old_price)
          : null;
  const originalPrice =
    rawOriginalPrice != null && Number.isFinite(rawOriginalPrice) && rawOriginalPrice > currentPrice && currentPrice > 0
      ? rawOriginalPrice
      : undefined;
  const discountPercentage = calcDiscountPercentage(originalPrice, currentPrice) ?? undefined;

  return {
    id: row.id,
    handle: row.handle || row.name_ar,
    sku: details.sku || row.id.slice(-8).toUpperCase(),
    name_ar: row.name_ar,
    name_en: row.name_en || row.name_ar,
    category: row.category,
    categories,
    brand: row.brand || 'Qamar Fragrances',
    price: currentPrice,
    original_price: originalPrice,
    cost_price: row.cost_price != null ? Number(row.cost_price) : undefined,
    discount_percentage: discountPercentage,
    stock: Math.max(0, Number(row.stock_quantity ?? 0)),
    recorded_stock: row.stock_quantity == null ? undefined : Number(row.stock_quantity),
    in_stock: Number(row.stock_quantity ?? 0) > 0 && Number(row.price) > 0 && row.is_active !== false,
    is_active: row.is_active !== false,
    is_featured: Boolean(row.is_featured),
    featured_order: row.featured_order ?? null,
    shop_order: Number(row.shop_order ?? 0),
    concentration: row.concentration || (isSingleItem ? '' : 'Extrait / EDP'),
    gender: row.gender || (isSingleItem ? 'home' : 'unisex'),
    scent_family: row.scent_family || '',
    notes_top: row.notes_top || '',
    notes_heart: row.notes_heart || '',
    notes_base: row.notes_base || '',
    size_options: sizeOptions,
    variants,
    images,
    description_ar: specsObj.description_ar || details.description_ar || row.name_ar,
    description_en: specsObj.description_en || details.description_en || row.name_en || row.name_ar,
    specs: publicSpecs,
    rating: details.rating ?? 5,
    reviews_count: details.reviews_count ?? 0,
    created_at: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : '2026-03-01'
  };
}

export function mapRowToOrder(r: any): Order {
  const delivery = decodeDeliveryNotes(r.notes);
  return {
    ...delivery,
    id: r.id,
    order_number: r.order_number || r.id,
    customer_name: r.customer_name || 'عميل قمر للعطور',
    customer_phone: r.customer_phone || '',
    customer_whatsapp: delivery.customer_whatsapp || r.customer_phone || '',
    customer_email: r.customer_email || undefined,
    governorate: r.governorate || 'الدقهلية - المنصورة',
    city: delivery.city || '',
    address_details: delivery.address_details || r.address || '',
    notes: delivery.notes,
    items: Array.isArray(r.items) ? r.items : [],
    subtotal: Number(r.subtotal || 0),
    shipping_fee: Number(r.shipping_fee || 0),
    discount: Math.max(0, Number(delivery.discount || 0)),
    applied_offers: Array.isArray(delivery.applied_offers) ? delivery.applied_offers : [],
    vat_rate: Number(r.vat_rate || 0),
    vat_amount: Number(r.vat_amount || 0),
    invoice_number: r.invoice_number || undefined,
    invoice_issued_at: r.invoice_issued_at ? new Date(r.invoice_issued_at).toISOString() : undefined,
    idempotency_key: r.idempotency_key || undefined,
    total: Number(r.total || 0),
    payment_method: (r.payment_method || 'cod') as PaymentMethod,
    payment_status: (r.payment_status || 'unpaid') as PaymentStatus,
    payment_reference: r.payment_reference || undefined,
    order_status: (r.status || 'pending') as OrderStatus,
    tracking_number: r.order_number || r.id,
    courier_name: r.courier_name || undefined,
    packed_at: r.packed_at || undefined,
    packed_by: r.packed_by || undefined,
    cancellation_reason: r.cancellation_reason || undefined,
    cancelled_by: r.cancelled_by || undefined,
    cancelled_at: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : undefined,
    created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString()
  };
}

export async function logAudit(entry: {
  actorId?: string; actorName?: string; action: string; entity: string; entityId?: string;
  before?: any; after?: any; reason?: string;
}) {
  try {
    await sql`
      INSERT INTO audit_log (id, actor_id, actor_name, action, entity, entity_id, before_data, after_data, reason)
      VALUES (
        ${`audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`},
        ${entry.actorId || null},
        ${entry.actorName || null},
        ${entry.action},
        ${entry.entity},
        ${entry.entityId || null},
        ${entry.before !== undefined ? JSON.stringify(entry.before) : null}::jsonb,
        ${entry.after !== undefined ? JSON.stringify(entry.after) : null}::jsonb,
        ${entry.reason || null}
      );
    `;
  } catch (error) {
    console.warn('Could not write audit log entry:', error);
  }
}

export function prepareProductInsert(p: Product) {
  const hasExplicitVariants = Array.isArray(p.variants);
  const rawVariants = hasExplicitVariants
    ? p.variants
    : [{ id: `var-${p.id}-default`, label: '100ml', price: p.price || 0, stock: p.stock ?? 50 }];
  const normalized = normalizeProductPricing({ ...p, variants: rawVariants });
  const variants = normalized.variants;
  const sizeOptions = variants.map((v: any) => String(v?.label || '').trim()).filter(Boolean);
  const isSingleItem = p.specs?.product_kind === 'single' || (hasExplicitVariants && variants.length === 0);
  const specsPayload = {
    ...(p.specs && typeof p.specs === 'object' ? p.specs : {}),
    description_ar: p.description_ar || p.name_ar
  };
  const cats = Array.isArray(p.categories) && p.categories.length
    ? p.categories
    : [p.category || 'عطور-نيش-وعطور-عربية-للجنسين'];
  return {
    variants,
    sizeOptions,
    isSingleItem,
    specsPayload,
    cats,
    price: normalized.price,
    originalPrice: normalized.original_price ?? null,
    concentration: p.concentration !== undefined ? p.concentration : (isSingleItem ? '' : 'Extrait / EDP'),
    gender: p.gender || (isSingleItem ? 'home' : 'unisex')
  };
}

export const neonDb = {
  async getCollections(): Promise<StoreCollection[]> {
    try {
      const rows = await sql`
        SELECT c.*, (
          SELECT COUNT(*)::int FROM products p
          WHERE p.is_active = true AND (p.category = c.handle OR p.categories ? c.handle)
        ) AS products_count
        FROM collections c
        WHERE c.is_visible = true
        ORDER BY c.sort_order ASC;
      `;
      return rows as StoreCollection[];
    } catch (error) {
      console.error('getCollections error:', error);
      return [];
    }
  },

  async getAdminCollections(): Promise<StoreCollection[]> {
    try {
      const rows = await sql`
        SELECT c.*, (
          SELECT COUNT(*)::int FROM products p
          WHERE p.category = c.handle OR p.categories ? c.handle
        ) AS products_count
        FROM collections c
        ORDER BY c.sort_order ASC, c.title ASC;
      `;
      return rows as StoreCollection[];
    } catch (error) {
      console.error('getAdminCollections error:', error);
      return [];
    }
  },

  async createCollection(
    input: { title: string; handle?: string; short_description?: string; image?: string; sort_order?: number; is_visible?: boolean },
    actor?: { id: string; name: string }
  ) {
    const title = String(input?.title || '').trim();
    if (!title) return { success: false, error: 'أدخل اسم التصنيف (Category).' };
    const rawSlug = String(input?.handle || title)
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 90);
    const baseHandle = rawSlug || `category-${Date.now().toString(36)}`;
    let handle = baseHandle;
    const existing = await sql`SELECT id FROM collections WHERE handle = ${handle} LIMIT 1;`.catch(() => []);
    if (existing?.[0]) handle = `${baseHandle}-${Date.now().toString(36).slice(-4)}`;

    const id = `ProductCollection_${randomBytes(6).toString('hex')}`;
    const image = String(input?.image || '/qamar-images/626c06f2fe557fd9.webp').trim();
    const shortDesc = String(input?.short_description || '').trim();
    const sortOrder = Number.isFinite(Number(input?.sort_order)) ? Number(input.sort_order) : 99;
    const isVisible = input?.is_visible !== false;

    const rows = await sql`
      INSERT INTO collections (id, handle, title, short_description, image, sort_order, is_visible)
      VALUES (${id}, ${handle}, ${title}, ${shortDesc}, ${image}, ${sortOrder}, ${isVisible})
      RETURNING *;
    `;
    if (actor) {
      await logAudit({
        actorId: actor.id,
        actorName: actor.name,
        action: 'COLLECTION_CREATED',
        entity: 'collection',
        entityId: id,
        after: { handle, title, isVisible }
      });
    }
    return { success: true, collection: rows?.[0] };
  },

  async updateCollection(
    id: string,
    updates: { title?: string; handle?: string; short_description?: string; image?: string; sort_order?: number; is_visible?: boolean },
    actor?: { id: string; name: string }
  ) {
    if (!id) return { success: false, error: 'معرّف التصنيف مطلوب.' };
    const currentRows = await sql`SELECT * FROM collections WHERE id = ${id} LIMIT 1;`;
    const before = currentRows?.[0];
    if (!before) return { success: false, error: 'التصنيف غير موجود.' };

    const nextTitle = typeof updates?.title === 'string' && updates.title.trim() ? updates.title.trim() : before.title;
    const nextDesc = typeof updates?.short_description === 'string' ? updates.short_description.trim() : before.short_description;
    const nextImage = typeof updates?.image === 'string' && updates.image.trim() ? updates.image.trim() : before.image;
    const nextSort = Number.isFinite(Number(updates?.sort_order)) ? Number(updates.sort_order) : before.sort_order;
    const nextVisible = updates?.is_visible !== undefined ? Boolean(updates.is_visible) : before.is_visible;

    const rows = await sql`
      UPDATE collections
      SET title = ${nextTitle},
          short_description = ${nextDesc},
          image = ${nextImage},
          sort_order = ${nextSort},
          is_visible = ${nextVisible}
      WHERE id = ${id}
      RETURNING *;
    `;
    if (actor) {
      await logAudit({
        actorId: actor.id,
        actorName: actor.name,
        action: 'COLLECTION_UPDATED',
        entity: 'collection',
        entityId: id,
        before: { title: before.title, is_visible: before.is_visible },
        after: { title: nextTitle, is_visible: nextVisible }
      });
    }
    return { success: true, collection: rows?.[0] };
  },

  async deleteCollection(id: string, actor?: { id: string; name: string }) {
    if (!id) return { success: false, error: 'معرّف التصنيف مطلوب.' };
    const rows = await sql`DELETE FROM collections WHERE id = ${id} RETURNING id, title, handle;`;
    if (!rows?.[0]) return { success: false, error: 'التصنيف غير موجود.' };
    if (actor) {
      await logAudit({
        actorId: actor.id,
        actorName: actor.name,
        action: 'COLLECTION_DELETED',
        entity: 'collection',
        entityId: id,
        before: rows[0]
      });
    }
    return { success: true };
  },

  async getAllProducts(params?: { includeHidden?: boolean }): Promise<Product[]> {
    const pageSize = 400;
    const first = await this.getProducts({ limit: pageSize, includeHidden: params?.includeHidden });
    if (first.total <= pageSize) return first.products;
    const remaining = await Promise.all(
      Array.from({ length: Math.ceil(first.total / pageSize) - 1 }, (_, index) =>
        this.getProducts({ limit: pageSize, offset: (index + 1) * pageSize, includeHidden: params?.includeHidden })
      )
    );
    const products = [...first.products, ...remaining.flatMap(p => p.products)];
    if (new Set(products.map(p => p.id)).size !== first.total) {
      throw new Error('The catalog could not be loaded completely.');
    }
    return products;
  },

  async getProducts(params?: {
    category?: string;
    search?: string;
    size?: string;
    minPrice?: number;
    maxPrice?: number;
    sort?: string;
    limit?: number;
    offset?: number;
    includeHidden?: boolean;
  }): Promise<{ products: Product[]; total: number }> {
    try {
      const limit = Math.max(1, Math.min(500, Number(params?.limit) || 50));
      const offset = Math.max(0, Number(params?.offset) || 0);
      const category = params?.category;
      const search = params?.search?.trim();
      const size = params?.size?.trim();
      const minPrice = Number.isFinite(params?.minPrice) ? Number(params?.minPrice) : null;
      const maxPrice = Number.isFinite(params?.maxPrice) ? Number(params?.maxPrice) : null;
      const includeHidden = params?.includeHidden ?? false;

      let queryStr = `SELECT * FROM products WHERE 1=1`;
      let countStr = `SELECT COUNT(*)::int AS total FROM products WHERE 1=1`;
      const queryParams: any[] = [];
      let pIdx = 1;

      if (!includeHidden) {
        queryStr += ` AND is_active = true`;
        countStr += ` AND is_active = true`;
      }
      if (category && category !== 'all') {
        queryStr += ` AND (category = $${pIdx} OR categories ? $${pIdx})`;
        countStr += ` AND (category = $${pIdx} OR categories ? $${pIdx})`;
        queryParams.push(category);
        pIdx++;
      }
      if (search) {
        queryStr += ` AND (name_ar ILIKE $${pIdx} OR name_en ILIKE $${pIdx} OR brand ILIKE $${pIdx} OR handle ILIKE $${pIdx})`;
        countStr += ` AND (name_ar ILIKE $${pIdx} OR name_en ILIKE $${pIdx} OR brand ILIKE $${pIdx} OR handle ILIKE $${pIdx})`;
        queryParams.push(`%${search}%`);
        pIdx++;
      }
      if (size) {
        queryStr += ` AND size_options ? $${pIdx}`;
        countStr += ` AND size_options ? $${pIdx}`;
        queryParams.push(size);
        pIdx++;
      }
      if (minPrice !== null) {
        queryStr += ` AND price >= $${pIdx}`;
        countStr += ` AND price >= $${pIdx}`;
        queryParams.push(minPrice);
        pIdx++;
      }
      if (maxPrice !== null) {
        queryStr += ` AND price <= $${pIdx}`;
        countStr += ` AND price <= $${pIdx}`;
        queryParams.push(maxPrice);
        pIdx++;
      }

      const sortMap: Record<string, string> = {
        price_asc: 'price ASC, shop_order ASC',
        price_desc: 'price DESC, shop_order ASC',
        name_asc: 'name_ar ASC, shop_order ASC',
        name_desc: 'name_ar DESC, shop_order ASC',
        featured: 'is_featured DESC, featured_order ASC NULLS LAST, shop_order ASC',
        default: 'shop_order ASC, is_featured DESC, created_at DESC'
      };
      const orderBy = sortMap[params?.sort || 'default'] || sortMap.default;

      queryStr += ` ORDER BY ${orderBy} LIMIT $${pIdx} OFFSET $${pIdx + 1}`;
      const [rows, countRows] = await Promise.all([
        sql.query(queryStr, [...queryParams, limit, offset]),
        sql.query(countStr, queryParams)
      ]);
      return {
        products: (rows as any[]).map(mapRowToProduct),
        total: Number(countRows[0]?.total || 0)
      };
    } catch (error) {
      console.error('getProducts error:', error);
      return { products: [], total: 0 };
    }
  },

  async toggleProductVisibility(productId: string, isActive: boolean) {
    try {
      await sql`UPDATE products SET is_active = ${isActive}, updated_at = NOW() WHERE id = ${productId};`;
      return true;
    } catch (error) {
      console.error('toggleProductVisibility error:', error);
      return false;
    }
  },

  async updateProduct(productId: string, updates: any, actor?: { id: string; name: string }) {
    try {
      const pd = updates.product || {};
      const before = (await sql`SELECT price, old_price, cost_price, stock_quantity FROM products WHERE id = ${productId};`)[0];
      const variants = Array.isArray(pd.variants)
        ? pd.variants.map((v: any) => sanitizeVariantCompareAt(v))
        : null;
      const sizeOptions = variants
        ? variants.map((v: any) => String(v?.label || '').trim()).filter(Boolean)
        : (Array.isArray(pd.size_options) ? pd.size_options : null);
      const positiveVariantPrices = variants ? variants.map((v: any) => Number(v.price || 0)).filter(n => n > 0) : [];
      const nextPrice =
        updates.price ??
        (variants && variants.length
          ? Math.min(...(positiveVariantPrices.length ? positiveVariantPrices : variants.map((v: any) => Number(v.price || 0))))
          : null);
      const hasExplicitOldPrice =
        (Object.prototype.hasOwnProperty.call(updates, 'old_price') && updates.old_price !== undefined) ||
        (Object.prototype.hasOwnProperty.call(pd, 'original_price') && pd.original_price !== undefined) ||
        Boolean(variants && variants.length > 0);
      let nextOldPrice: number | null = null;
      if (hasExplicitOldPrice) {
        const effectivePrice = Number(nextPrice ?? before?.price ?? 0);
        if (variants && variants.length > 0) {
          const ordered = (variants.filter((v: any) => Number(v.price) > 0).length
            ? variants.filter((v: any) => Number(v.price) > 0)
            : variants
          )
            .slice()
            .sort((a: any, b: any) => Number(a.price || 0) - Number(b.price || 0));
          const minVar = ordered[0];
          const cmp = minVar?.compareAtPrice != null ? Number(minVar.compareAtPrice) : null;
          nextOldPrice = cmp && Number.isFinite(cmp) && cmp > effectivePrice && effectivePrice > 0 ? cmp : null;
        } else {
          const rawOld = updates.old_price !== undefined ? updates.old_price : pd.original_price;
          const numOld = rawOld !== null && rawOld !== undefined ? Number(rawOld) : null;
          nextOldPrice =
            numOld !== null && Number.isFinite(numOld) && numOld > effectivePrice && effectivePrice > 0
              ? numOld
              : null;
        }
      }
      const specsPatch: Record<string, any> = {};
      if (pd.specs && typeof pd.specs === 'object') {
        for (const [k, v] of Object.entries(pd.specs)) {
          if (!k.startsWith('__') && v !== undefined) specsPatch[k] = v;
        }
      }
      if (pd.description_ar !== undefined && pd.description_ar !== null) {
        specsPatch.description_ar = String(pd.description_ar);
      }
      const hasSpecsPatch = Object.keys(specsPatch).length > 0;

      await sql`
        UPDATE products SET
          name_ar = COALESCE(${pd.name_ar ?? null}, name_ar),
          name_en = COALESCE(${pd.name_en ?? null}, name_en),
          brand = COALESCE(${pd.brand ?? null}, brand),
          category = COALESCE(${pd.category ?? null}, category),
          categories = COALESCE(${pd.categories ? JSON.stringify(pd.categories) : null}::jsonb, categories),
          price = COALESCE(${nextPrice}, price),
          old_price = CASE WHEN ${hasExplicitOldPrice} THEN ${nextOldPrice} ELSE old_price END,
          cost_price = COALESCE(${pd.cost_price ?? null}, cost_price),
          stock_quantity = COALESCE(${updates.stock_quantity ?? pd.stock ?? null}, stock_quantity),
          is_active = COALESCE(${updates.is_active ?? pd.is_active ?? null}, is_active),
          is_featured = COALESCE(${updates.is_featured ?? pd.is_featured ?? null}, is_featured),
          concentration = COALESCE(${pd.concentration ?? null}, concentration),
          gender = COALESCE(${pd.gender ?? null}, gender),
          scent_family = COALESCE(${pd.scent_family ?? null}, scent_family),
          notes_top = COALESCE(${pd.notes_top ?? null}, notes_top),
          notes_heart = COALESCE(${pd.notes_heart ?? null}, notes_heart),
          notes_base = COALESCE(${pd.notes_base ?? null}, notes_base),
          variants = COALESCE(${variants ? JSON.stringify(variants) : null}::jsonb, variants),
          size_options = COALESCE(${sizeOptions ? JSON.stringify(sizeOptions) : null}::jsonb, size_options),
          images = COALESCE(${Array.isArray(pd.images) ? JSON.stringify(pd.images) : null}::jsonb, images),
          specs = CASE
            WHEN ${hasSpecsPatch}
              THEN COALESCE(specs, '{}'::jsonb) || ${JSON.stringify(specsPatch)}::jsonb
            ELSE specs
          END,
          updated_at = NOW()
        WHERE id = ${productId};
      `;

      if (actor && before) {
        await logAudit({
          actorId: actor.id,
          actorName: actor.name,
          action: 'PRODUCT_UPDATED',
          entity: 'product',
          entityId: productId,
          before,
          after: { price: nextPrice ?? before.price, cost_price: pd.cost_price ?? before.cost_price }
        });
      }
      return true;
    } catch (error) {
      console.error('updateProduct error:', error);
      return false;
    }
  },

  async bulkInsertProducts(products: Product[]) {
    let inserted = 0, errors = 0;
    for (const p of products) {
      try {
        const {
          variants,
          sizeOptions,
          specsPayload,
          cats,
          price: resolvedPrice,
          originalPrice,
          concentration,
          gender
        } = prepareProductInsert(p);
        await sql`
          INSERT INTO products (
            id, handle, name_ar, name_en, category, categories, brand,
            price, old_price, cost_price, stock_quantity, is_active, is_featured,
            shop_order, concentration, gender, scent_family, notes_top, notes_heart, notes_base,
            size_options, variants, images, specs
          ) VALUES (
            ${p.id}, ${p.handle || p.name_ar}, ${p.name_ar}, ${p.name_en || p.name_ar},
            ${cats[0]}, ${JSON.stringify(cats)}::jsonb, ${p.brand || 'Qamar Fragrances'},
            ${resolvedPrice || 0}, ${originalPrice}, ${p.cost_price ?? Math.round((resolvedPrice || 0) * 0.45)},
            ${p.stock ?? 50}, ${p.is_active !== false}, ${Boolean(p.is_featured)},
            ${p.shop_order ?? 999}, ${concentration}, ${gender},
            ${p.scent_family || ''}, ${p.notes_top || ''}, ${p.notes_heart || ''}, ${p.notes_base || ''},
            ${JSON.stringify(sizeOptions)}::jsonb, ${JSON.stringify(variants)}::jsonb,
            ${JSON.stringify(p.images || [])}::jsonb,
            ${JSON.stringify(specsPayload)}::jsonb
          )
          ON CONFLICT (id) DO UPDATE SET
            name_ar = EXCLUDED.name_ar,
            brand = EXCLUDED.brand,
            category = EXCLUDED.category,
            categories = EXCLUDED.categories,
            price = EXCLUDED.price,
            old_price = EXCLUDED.old_price,
            cost_price = EXCLUDED.cost_price,
            stock_quantity = EXCLUDED.stock_quantity,
            is_featured = EXCLUDED.is_featured,
            concentration = EXCLUDED.concentration,
            gender = EXCLUDED.gender,
            variants = EXCLUDED.variants,
            size_options = EXCLUDED.size_options,
            images = EXCLUDED.images,
            specs = COALESCE(products.specs, '{}'::jsonb) || EXCLUDED.specs,
            updated_at = NOW();
        `;
        inserted++;
      } catch (err) {
        console.error('bulkInsertProducts item error:', err);
        errors++;
      }
    }
    return { inserted, errors };
  },

  async deleteProduct(productId: string, actor?: { id: string; name: string }) {
    try {
      await sql`DELETE FROM products WHERE id = ${productId};`;
      if (actor) await logAudit({ actorId: actor.id, actorName: actor.name, action: 'PRODUCT_DELETED', entity: 'product', entityId: productId });
      return true;
    } catch (error) {
      console.error('deleteProduct error:', error);
      return false;
    }
  },

  async trackActivity(activity: { sessionId: string; customerId?: string; customerName?: string; customerPhone?: string; customerEmail?: string; actionType: string; targetId?: string; metadata?: Record<string, any>; attribution?: any }) {
    try {
      await ensureUserCrmColumns();
      const meta = {
        ...(activity.metadata || {}),
        ...(activity.attribution?.source_channel ? { source_channel: activity.attribution.source_channel, source_label: activity.attribution.source_label } : {})
      };
      await sql`
        INSERT INTO customer_activity (session_id, customer_id, action_type, target_id, metadata)
        VALUES (${activity.sessionId}, ${activity.customerId || null}, ${activity.actionType}, ${activity.targetId || null}, ${JSON.stringify(meta)}::jsonb);
      `;
      await upsertVisitorSession({
        sessionId: activity.sessionId,
        customerId: activity.customerId,
        customerName: activity.customerName,
        customerPhone: activity.customerPhone,
        customerEmail: activity.customerEmail,
        attribution: activity.attribution
      });
      if (activity.customerId) {
        await sql`UPDATE users SET last_seen_at = NOW() WHERE id = ${activity.customerId};`;
        if (activity.sessionId) {
          await sql`UPDATE customer_activity SET customer_id = ${activity.customerId} WHERE session_id = ${activity.sessionId} AND customer_id IS NULL;`;
          await sql`UPDATE visitor_sessions SET customer_id = ${activity.customerId} WHERE session_id = ${activity.sessionId} AND customer_id IS NULL;`;
        }
      }
    } catch {}
  },

  async syncActiveCart(cart: { sessionId: string; customerId?: string; customerEmail?: string; customerName?: string; customerPhone?: string; items: any[]; subtotal: number; attribution?: any }) {
    try {
      await ensureUserCrmColumns();
      await upsertVisitorSession({
        sessionId: cart.sessionId,
        customerId: cart.customerId,
        customerName: cart.customerName,
        customerPhone: cart.customerPhone,
        customerEmail: cart.customerEmail,
        attribution: cart.attribution
      });
      if (!cart.items || cart.items.length === 0) {
        await sql`DELETE FROM active_carts WHERE session_id = ${cart.sessionId};`;
        return;
      }
      await sql`
        INSERT INTO active_carts (session_id, customer_id, customer_email, customer_name, customer_phone, items, subtotal, is_abandoned, last_updated_at)
        VALUES (${cart.sessionId}, ${cart.customerId || null}, ${cart.customerEmail || null}, ${cart.customerName || null}, ${cart.customerPhone || null}, ${JSON.stringify(cart.items)}::jsonb, ${cart.subtotal}, false, NOW())
        ON CONFLICT (session_id) DO UPDATE SET
          customer_id = COALESCE(EXCLUDED.customer_id, active_carts.customer_id),
          customer_email = COALESCE(EXCLUDED.customer_email, active_carts.customer_email),
          customer_name = COALESCE(NULLIF(EXCLUDED.customer_name, ''), active_carts.customer_name),
          customer_phone = COALESCE(NULLIF(EXCLUDED.customer_phone, ''), active_carts.customer_phone),
          items = EXCLUDED.items,
          subtotal = EXCLUDED.subtotal,
          is_abandoned = false,
          last_updated_at = NOW();
      `;
      if (cart.customerId) {
        await sql`UPDATE users SET last_seen_at = NOW() WHERE id = ${cart.customerId};`;
      }
    } catch {}
  },

  async getRecentlyViewedProductIds(sessionId: string, customerId?: string): Promise<string[]> {
    try {
      await ensureUserCrmColumns();
      const cleanSid = String(sessionId || '').trim();
      if (!cleanSid && !customerId) return [];
      const rows = await sql`
        SELECT ca.target_id, MAX(ca.created_at) AS latest_at
        FROM customer_activity ca
        WHERE ca.action_type = 'view_product'
          AND ca.target_id IS NOT NULL
          AND (
            (${customerId || null}::text IS NOT NULL AND ca.customer_id = ${customerId || null})
            OR (${cleanSid} <> '' AND ca.session_id = ${cleanSid})
          )
        GROUP BY ca.target_id
        ORDER BY MAX(ca.created_at) DESC
        LIMIT 15;
      `;
      return (rows as any[]).map(r => String(r.target_id)).filter(Boolean);
    } catch {
      return [];
    }
  },

  async getActiveCarts() {
    try {
      await sql`UPDATE active_carts SET is_abandoned = true WHERE last_updated_at < NOW() - INTERVAL '15 minutes' AND is_abandoned = false;`;
      return await sql`SELECT * FROM active_carts ORDER BY last_updated_at DESC LIMIT 50;`;
    } catch { return []; }
  },

  async getOrders(): Promise<Order[]> {
    try {
      const rows = await sql`SELECT * FROM orders ORDER BY created_at DESC LIMIT 150;`;
      return (rows as any[]).map(mapRowToOrder);
    } catch { return []; }
  },

  async getOrdersPaginated(params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    paymentStatus?: string;
    governorate?: string;
  }) {
    try {
      const page = Math.max(1, Math.min(10000, Math.round(Number(params?.page) || 1)));
      const limit = Math.max(1, Math.min(100, Math.round(Number(params?.limit) || 50)));
      const offset = (page - 1) * limit;
      const search = sanitizeText(String(params?.search || ''), 120);
      const status = sanitizeText(String(params?.status || ''), 40);
      const paymentStatus = sanitizeText(String(params?.paymentStatus || ''), 40);
      const governorate = sanitizeText(String(params?.governorate || ''), 100);

      const conditions: string[] = [];
      const args: any[] = [];
      if (search) {
        args.push(`%${search}%`);
        const idx = args.length;
        conditions.push(
          `(order_number ILIKE $${idx} OR customer_name ILIKE $${idx} OR customer_phone ILIKE $${idx} OR COALESCE(customer_email, '') ILIKE $${idx})`
        );
      }
      if (status && status !== 'all') {
        args.push(status);
        conditions.push(`status = $${args.length}`);
      }
      if (paymentStatus && paymentStatus !== 'all') {
        args.push(paymentStatus);
        conditions.push(`payment_status = $${args.length}`);
      }
      if (governorate && governorate !== 'all') {
        args.push(governorate);
        conditions.push(`governorate = $${args.length}`);
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const countRows = await sql.query(`SELECT COUNT(*)::int AS total FROM orders ${whereSql};`, args);
      const total = Number(countRows?.[0]?.total || 0);

      const queryArgs = [...args, limit, offset];
      const rows = await sql.query(
        `SELECT * FROM orders ${whereSql} ORDER BY created_at DESC LIMIT $${queryArgs.length - 1} OFFSET $${queryArgs.length};`,
        queryArgs
      );
      return {
        items: (rows as any[]).map(mapRowToOrder),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit))
      };
    } catch {
      return { items: [], total: 0, page: 1, limit: 50, totalPages: 1 };
    }
  },

  async getPersonalizedRecommendations(sessionId: string) {
    try {
      const activities = await sql`SELECT action_type, target_id, metadata FROM customer_activity WHERE session_id = ${sessionId} ORDER BY created_at DESC LIMIT 20;`;
      if (!activities?.length) {
        const rows = await sql`SELECT * FROM products WHERE is_active = true ORDER BY is_featured DESC, featured_order ASC NULLS LAST LIMIT 6;`;
        return { hasHistory: false, recommendedProducts: (rows as any[]).map(mapRowToProduct), searchTags: [] };
      }
      const rows = await sql`SELECT * FROM products WHERE is_active = true ORDER BY is_featured DESC, shop_order ASC LIMIT 6;`;
      return { hasHistory: true, recommendedProducts: (rows as any[]).map(mapRowToProduct), searchTags: [] };
    } catch {
      return { hasHistory: false, recommendedProducts: [], searchTags: [] };
    }
  },

  async getAllUsers() {
    try {
      const res = await this.getUsersPaginated({ page: 1, limit: 250 });
      return res.items;
    } catch {
      try {
        return await sql`SELECT id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, updated_at, admin_permissions FROM users ORDER BY created_at DESC LIMIT 250;`;
      } catch {
        return [];
      }
    }
  },

  async getUsersPaginated(params?: { page?: number; limit?: number; search?: string; role?: string }) {
    try {
      await ensureUserCrmColumns();
      const page = Math.max(1, Math.min(10000, Math.round(Number(params?.page) || 1)));
      const limit = Math.max(1, Math.min(250, Math.round(Number(params?.limit) || 50)));
      const offset = (page - 1) * limit;
      const search = sanitizeText(String(params?.search || ''), 120);
      const role = sanitizeText(String(params?.role || ''), 40);

      const conditions: string[] = [];
      const args: any[] = [];
      if (search) {
        args.push(`%${search}%`);
        const idx = args.length;
        conditions.push(
          `(u.name ILIKE $${idx} OR u.email ILIKE $${idx} OR COALESCE(u.phone, '') ILIKE $${idx})`
        );
      }
      if (role && role !== 'all') {
        args.push(role);
        conditions.push(`u.role = $${args.length}`);
      }
      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const countRows = await sql.query(`SELECT COUNT(*)::int AS total FROM users u ${whereSql};`, args);
      const total = Number(countRows?.[0]?.total || 0);

      const queryArgs = [...args, limit, offset];
      const rows = await sql.query(
        `
        SELECT
          u.id, u.name, u.email, u.phone, u.avatar, u.role, u.provider,
          u.email_verified, u.addresses, u.created_at, u.updated_at, u.last_seen_at, u.admin_permissions,
          COALESCE(u.marketing_opt_in, false) AS marketing_opt_in,
          COALESCE(u.ai_training_opt_out, true) AS ai_training_opt_out,
          COALESCE(u.age_confirmed, true) AS age_confirmed,
          COALESCE(ord.orders_count, 0)::int AS orders_count,
          COALESCE(ord.completed_orders_count, 0)::int AS completed_orders_count,
          COALESCE(ord.total_spent, 0)::numeric AS total_spent,
          COALESCE(cart.cart_items_count, 0)::int AS cart_items_count,
          COALESCE(cart.cart_subtotal, 0)::numeric AS cart_subtotal,
          COALESCE(act.views_count, 0)::int AS views_count,
          GREATEST(u.last_seen_at, u.updated_at, act.last_activity_at, ord.last_order_at) AS last_activity_at,
          vs.source_channel,
          vs.source_label,
          vs.utm_campaign,
          vs.device_type
        FROM users u
        LEFT JOIN LATERAL (
          SELECT
            COUNT(*)::int AS orders_count,
            COUNT(*) FILTER (WHERE o.status <> 'cancelled')::int AS completed_orders_count,
            COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'cancelled'), 0)::numeric AS total_spent,
            MAX(o.created_at) AS last_order_at
          FROM orders o
          WHERE o.customer_id = u.id
             OR (o.customer_email IS NOT NULL AND lower(o.customer_email) = lower(u.email))
             OR (NULLIF(u.phone, '') IS NOT NULL AND o.customer_phone = u.phone)
        ) ord ON true
        LEFT JOIN LATERAL (
          SELECT
            SUM(CASE WHEN jsonb_typeof(ac.items) = 'array' THEN jsonb_array_length(ac.items) ELSE 0 END)::int AS cart_items_count,
            SUM(ac.subtotal)::numeric AS cart_subtotal
          FROM active_carts ac
          WHERE ac.customer_id = u.id
             OR (ac.customer_email IS NOT NULL AND lower(ac.customer_email) = lower(u.email))
             OR (NULLIF(u.phone, '') IS NOT NULL AND ac.customer_phone = u.phone)
        ) cart ON true
        LEFT JOIN LATERAL (
          SELECT
            COUNT(DISTINCT ca.target_id) FILTER (WHERE ca.action_type = 'view_product')::int AS views_count,
            MAX(ca.created_at) AS last_activity_at
          FROM customer_activity ca
          WHERE ca.customer_id = u.id
        ) act ON true
        LEFT JOIN LATERAL (
          SELECT source_channel, source_label, utm_campaign, device_type
          FROM visitor_sessions vs
          WHERE vs.customer_id = u.id
          ORDER BY vs.last_seen_at DESC
          LIMIT 1
        ) vs ON true
        ${whereSql}
        ORDER BY u.created_at DESC
        LIMIT $${queryArgs.length - 1} OFFSET $${queryArgs.length};
        `,
        queryArgs
      );
      return {
        items: rows || [],
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit))
      };
    } catch {
      try {
        const rows = await sql`SELECT id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, updated_at, admin_permissions FROM users ORDER BY created_at DESC LIMIT 50;`;
        return { items: rows || [], total: (rows || []).length, page: 1, limit: 50, totalPages: 1 };
      } catch {
        return { items: [], total: 0, page: 1, limit: 50, totalPages: 1 };
      }
    }
  },

  async getUserInsights(userId: string) {
    try {
      await ensureUserCrmColumns();
      const userRows = await sql`
        SELECT id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, updated_at, last_seen_at, admin_permissions
        FROM users WHERE id = ${userId} LIMIT 1;
      `;
      const u = userRows[0];
      if (!u) return { success: false, error: 'الحساب غير موجود.' };
      const cleanPhone = String(u.phone || '').trim();
      const emailLower = String(u.email || '').trim().toLowerCase();

      const [recentViews, recentActions, carts, orderRows, reviews] = await Promise.all([
        sql`
          SELECT
            ca.target_id AS product_id,
            MAX(ca.created_at) AS viewed_at,
            COUNT(*)::int AS view_count,
            COALESCE(p.name_ar, MAX(ca.metadata->>'name_ar'), ca.target_id) AS name_ar,
            COALESCE(p.handle, MAX(ca.metadata->>'handle'), ca.target_id) AS handle,
            COALESCE(p.category, MAX(ca.metadata->>'category'), '') AS category,
            COALESCE(p.price, 0)::numeric AS price,
            COALESCE(p.images, '[]'::jsonb) AS images
          FROM customer_activity ca
          LEFT JOIN products p ON p.id = ca.target_id
          WHERE ca.action_type = 'view_product'
            AND ca.target_id IS NOT NULL
            AND (
              ca.customer_id = ${u.id}
              OR ca.session_id IN (SELECT DISTINCT session_id FROM customer_activity WHERE customer_id = ${u.id})
              OR ca.session_id IN (
                SELECT session_id FROM active_carts
                WHERE customer_id = ${u.id}
                   OR (customer_email IS NOT NULL AND lower(customer_email) = ${emailLower})
                   OR (${cleanPhone} <> '' AND customer_phone = ${cleanPhone})
              )
            )
          GROUP BY ca.target_id, p.name_ar, p.handle, p.category, p.price, p.images
          ORDER BY MAX(ca.created_at) DESC
          LIMIT 15;
        `.catch(() => []),
        sql`
          SELECT action_type, target_id, metadata, created_at
          FROM customer_activity
          WHERE customer_id = ${u.id}
          ORDER BY created_at DESC
          LIMIT 25;
        `.catch(() => []),
        sql`
          SELECT * FROM active_carts
          WHERE customer_id = ${u.id}
             OR (customer_email IS NOT NULL AND lower(customer_email) = ${emailLower})
             OR (${cleanPhone} <> '' AND customer_phone = ${cleanPhone})
          ORDER BY last_updated_at DESC
          LIMIT 5;
        `.catch(() => []),
        sql`
          SELECT * FROM orders
          WHERE (customer_email IS NOT NULL AND lower(customer_email) = ${emailLower})
             OR customer_id = ${u.id}
             OR (${cleanPhone} <> '' AND customer_phone = ${cleanPhone})
          ORDER BY created_at DESC
          LIMIT 100;
        `.catch(() => []),
        sql`
          SELECT id, product_id, product_name_ar, rating, comment, status, created_at
          FROM product_reviews
          WHERE user_id = ${u.id}
             OR (${cleanPhone} <> '' AND author_phone = ${cleanPhone})
          ORDER BY created_at DESC
          LIMIT 20;
        `.catch(() => [])
      ]);

      const orders = (orderRows as any[]).map(mapRowToOrder);
      const executedOrders = orders.filter(o => o.order_status !== 'cancelled');
      const deliveredOrders = orders.filter(o => o.order_status === 'delivered');
      const cancelledOrders = orders.filter(o => o.order_status === 'cancelled');
      const totalSpent = executedOrders.reduce((s, o) => s + Number(o.total || 0), 0);

      const categoryMap = new Map<string, number>();
      for (const v of recentViews as any[]) {
        if (v.category) categoryMap.set(v.category, (categoryMap.get(v.category) || 0) + Number(v.view_count || 1));
      }
      for (const o of executedOrders) {
        for (const item of o.items || []) {
          const cat = item?.product?.category;
          if (cat) categoryMap.set(cat, (categoryMap.get(cat) || 0) + 2);
        }
      }
      const topCategories = Array.from(categoryMap.entries())
        .map(([category, score]) => ({ category, score }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      const timestamps = [
        u.last_seen_at,
        u.updated_at,
        recentActions[0]?.created_at,
        recentViews[0]?.viewed_at,
        carts[0]?.last_updated_at,
        orderRows[0]?.created_at
      ]
        .filter(Boolean)
        .map(t => new Date(t).getTime())
        .filter(n => Number.isFinite(n));
      const lastActivityAt = timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : u.created_at;
      const vsRows = await sql`
        SELECT source_channel, source_label, utm_source, utm_medium, utm_campaign, referrer, device_type, landing_path, last_path
        FROM visitor_sessions WHERE customer_id = ${u.id} ORDER BY last_seen_at DESC LIMIT 1;
      `.catch(() => []);

      const metrics = summarizeInsightMetrics(recentViews, orderRows);
      return {
        success: true,
        user: {
          ...u,
          last_activity_at: lastActivityAt,
          ...(vsRows[0] || {})
        },
        ...metrics,
        recentActions,
        activeCarts: carts,
        reviews
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'تعذر تحميل تحليلات الحساب.' };
    }
  },

  async getGuestVisitors(limit = 120) {
    try {
      await ensureUserCrmColumns();
      const safeLimit = Math.max(1, Math.min(250, Number(limit) || 120));
      return await sql`
        SELECT
          vs.session_id,
          COALESCE(NULLIF(vs.customer_name, ''), (SELECT ac.customer_name FROM active_carts ac WHERE ac.session_id = vs.session_id LIMIT 1), '') AS customer_name,
          COALESCE(NULLIF(vs.customer_phone, ''), (SELECT ac.customer_phone FROM active_carts ac WHERE ac.session_id = vs.session_id LIMIT 1), '') AS customer_phone,
          vs.source_channel,
          vs.source_label,
          vs.utm_source,
          vs.utm_medium,
          vs.utm_campaign,
          vs.referrer,
          vs.device_type,
          vs.landing_path,
          vs.last_path,
          vs.first_seen_at,
          vs.last_seen_at,
          COALESCE((SELECT COUNT(DISTINCT ca.target_id)::int FROM customer_activity ca WHERE ca.session_id = vs.session_id AND ca.action_type = 'view_product'), 0) AS views_count,
          COALESCE((SELECT SUM(CASE WHEN jsonb_typeof(ac.items) = 'array' THEN jsonb_array_length(ac.items) ELSE 0 END)::int FROM active_carts ac WHERE ac.session_id = vs.session_id), 0) AS cart_items_count,
          COALESCE((SELECT SUM(ac.subtotal)::numeric FROM active_carts ac WHERE ac.session_id = vs.session_id), 0) AS cart_subtotal,
          COALESCE((
            SELECT COUNT(*)::int FROM orders o
            WHERE (NULLIF(vs.customer_phone, '') IS NOT NULL AND o.customer_phone = vs.customer_phone)
               OR o.order_number IN (SELECT ca.target_id FROM customer_activity ca WHERE ca.session_id = vs.session_id AND ca.action_type = 'order_placed')
          ), 0) AS orders_count,
          COALESCE((
            SELECT COUNT(*)::int FROM orders o
            WHERE o.status <> 'cancelled'
              AND ((NULLIF(vs.customer_phone, '') IS NOT NULL AND o.customer_phone = vs.customer_phone)
                OR o.order_number IN (SELECT ca.target_id FROM customer_activity ca WHERE ca.session_id = vs.session_id AND ca.action_type = 'order_placed'))
          ), 0) AS completed_orders_count,
          COALESCE((
            SELECT SUM(o.total)::numeric FROM orders o
            WHERE o.status <> 'cancelled'
              AND ((NULLIF(vs.customer_phone, '') IS NOT NULL AND o.customer_phone = vs.customer_phone)
                OR o.order_number IN (SELECT ca.target_id FROM customer_activity ca WHERE ca.session_id = vs.session_id AND ca.action_type = 'order_placed'))
          ), 0) AS total_spent
        FROM visitor_sessions vs
        WHERE vs.customer_id IS NULL
        ORDER BY vs.last_seen_at DESC
        LIMIT ${safeLimit};
      `;
    } catch {
      return [];
    }
  },

  async getGuestInsights(sessionId: string) {
    try {
      await ensureUserCrmColumns();
      const sid = String(sessionId || '').trim();
      const rows = await sql`SELECT * FROM visitor_sessions WHERE session_id = ${sid} LIMIT 1;`;
      const vs = rows[0] || {
        session_id: sid,
        source_channel: 'direct',
        source_label: 'دخول مباشر / تطبيق المتجر',
        first_seen_at: new Date().toISOString(),
        last_seen_at: new Date().toISOString()
      };

      const carts = await sql`SELECT * FROM active_carts WHERE session_id = ${sid} ORDER BY last_updated_at DESC LIMIT 3;`.catch(() => []);
      const cleanPhone = String(vs.customer_phone || carts[0]?.customer_phone || '').trim();
      const cleanName = String(vs.customer_name || carts[0]?.customer_name || '').trim();

      const [recentViews, recentActions, orderRows] = await Promise.all([
        sql`
          SELECT
            ca.target_id AS product_id,
            MAX(ca.created_at) AS viewed_at,
            COUNT(*)::int AS view_count,
            COALESCE(p.name_ar, MAX(ca.metadata->>'name_ar'), ca.target_id) AS name_ar,
            COALESCE(p.handle, MAX(ca.metadata->>'handle'), ca.target_id) AS handle,
            COALESCE(p.category, MAX(ca.metadata->>'category'), '') AS category,
            COALESCE(p.price, 0)::numeric AS price,
            COALESCE(p.images, '[]'::jsonb) AS images
          FROM customer_activity ca
          LEFT JOIN products p ON p.id = ca.target_id
          WHERE ca.action_type = 'view_product'
            AND ca.target_id IS NOT NULL
            AND ca.session_id = ${sid}
          GROUP BY ca.target_id, p.name_ar, p.handle, p.category, p.price, p.images
          ORDER BY MAX(ca.created_at) DESC
          LIMIT 15;
        `.catch(() => []),
        sql`
          SELECT action_type, target_id, metadata, created_at
          FROM customer_activity
          WHERE session_id = ${sid}
          ORDER BY created_at DESC
          LIMIT 25;
        `.catch(() => []),
        sql`
          SELECT * FROM orders
          WHERE (${cleanPhone} <> '' AND customer_phone = ${cleanPhone})
             OR order_number IN (SELECT target_id FROM customer_activity WHERE session_id = ${sid} AND action_type = 'order_placed')
          ORDER BY created_at DESC
          LIMIT 50;
        `.catch(() => [])
      ]);

      const metrics = summarizeInsightMetrics(recentViews, orderRows);
      return {
        success: true,
        guest: {
          ...vs,
          customer_name: cleanName,
          customer_phone: cleanPhone,
          last_activity_at: vs.last_seen_at || recentActions[0]?.created_at || carts[0]?.last_updated_at || vs.first_seen_at
        },
        ...metrics,
        recentActions,
        activeCarts: carts
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'تعذر تحميل بيانات الزائر.' };
    }
  },

  async deleteGuestVisitor(sessionId: string) {
    try {
      await ensureUserCrmColumns();
      await sql`DELETE FROM active_carts WHERE session_id = ${sessionId};`;
      await sql`DELETE FROM customer_activity WHERE session_id = ${sessionId} AND customer_id IS NULL;`;
      await sql`DELETE FROM visitor_sessions WHERE session_id = ${sessionId} AND customer_id IS NULL;`;
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'تعذر حذف سجل الزائر.' };
    }
  },

  async updateUserProfile(userId: string, data: any) {
    try {
      const rows = await sql`
        UPDATE users SET
          name = COALESCE(${data.name || null}, name),
          phone = COALESCE(${data.phone || null}, phone),
          avatar = COALESCE(${data.avatar || null}, avatar),
          addresses = COALESCE(${data.addresses ? JSON.stringify(data.addresses) : null}::jsonb, addresses),
          updated_at = NOW()
        WHERE id = ${userId}
        RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at;
      `;
      return rows[0] ? { success: true, user: rows[0] } : { success: false, error: 'لم يتم العثور على المستخدم.' };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async getAuditLog(limit = 100) {
    try { return await sql`SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ${limit};`; } catch { return []; }
  },

  async getPickingList() {
    try {
      const rows = await sql`SELECT * FROM orders WHERE status IN ('confirmed', 'processing') AND packed_at IS NULL ORDER BY created_at ASC;`;
      return (rows as any[]).map(mapRowToOrder);
    } catch { return []; }
  },

  async confirmPacking(orderId: string, _codes: string[], options?: { courierName?: string; override?: boolean; reason?: string; actor?: { id: string; name: string } }) {
    try {
      const rows = await sql`SELECT payment_method, payment_status FROM orders WHERE id = ${orderId} OR order_number = ${orderId};`;
      if (!rows.length) return { success: false, error: 'الطلب غير موجود.' };
      if (['instapay', 'vodafone_cash'].includes(rows[0].payment_method) && !['paid', 'verified'].includes(rows[0].payment_status) && !options?.override) {
        return { success: false, error: 'تأكيد التحويل الإلكتروني مطلوب قبل التجهيز والشحن.' };
      }
      await sql`
        UPDATE orders SET
          packed_at = NOW(),
          packed_by = ${options?.actor?.name || options?.actor?.id || 'فريق التجهيز'},
          courier_name = COALESCE(${options?.courierName || null}, courier_name),
          status = 'shipped',
          updated_at = NOW()
        WHERE id = ${orderId} OR order_number = ${orderId};
      `;
      await logAudit({ actorId: options?.actor?.id, actorName: options?.actor?.name, action: 'ORDER_PACKED_AND_SHIPPED', entity: 'order', entityId: orderId, reason: options?.reason });
      const updatedRows = await sql`SELECT * FROM orders WHERE id = ${orderId} OR order_number = ${orderId} LIMIT 1;`;
      if (updatedRows[0]) {
        const orderObj = mapRowToOrder(updatedRows[0]);
        const settings = await this.getStoreSettings();
        const crm = resolveCrmConfig(settings);
        if (crm.configured && crm.shouldAutoSend('shipped') && (orderObj.customer_whatsapp || orderObj.customer_phone)) {
          const text = buildServerOrderWhatsAppMessage('shipped', orderObj, settings);
          await enqueueBackgroundJob(sql, 'whatsapp', {
            recipient: orderObj.customer_whatsapp || orderObj.customer_phone,
            text,
            type: 'shipped',
            orderId: orderObj.id,
            orderNumber: orderObj.order_number,
            settings
          });
        }
      }
      return { success: true };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async updateOrderStatus(orderId: string, status: string, options?: { courierName?: string; override?: boolean; overrideReason?: string; actor?: { id: string; name: string } }) {
    try {
      const rows = await sql`SELECT status FROM orders WHERE id = ${orderId} OR order_number = ${orderId};`;
      if (!rows.length) return { success: false, error: 'الطلب غير موجود.' };
      await sql`UPDATE orders SET status = ${status}, courier_name = COALESCE(${options?.courierName || null}, courier_name), updated_at = NOW() WHERE id = ${orderId} OR order_number = ${orderId};`;
      await logAudit({ actorId: options?.actor?.id, actorName: options?.actor?.name, action: 'ORDER_STATUS_CHANGED', entity: 'order', entityId: orderId, before: { status: rows[0].status }, after: { status }, reason: options?.overrideReason });
      const notifMap: Record<string, WhatsAppNotificationType> = {
        confirmed: 'order_confirmed',
        processing: 'processing',
        shipped: 'shipped',
        out_for_delivery: 'out_for_delivery',
        delivered: 'delivered',
        cancelled: 'cancelled'
      };
      const waType = notifMap[status];
      if (waType) {
        const updatedRows = await sql`SELECT * FROM orders WHERE id = ${orderId} OR order_number = ${orderId} LIMIT 1;`;
        if (updatedRows[0]) {
          const orderObj = mapRowToOrder(updatedRows[0]);
          const settings = await this.getStoreSettings();
          const crm = resolveCrmConfig(settings);
          if (crm.configured && crm.shouldAutoSend(waType as any) && (orderObj.customer_whatsapp || orderObj.customer_phone)) {
            const text = buildServerOrderWhatsAppMessage(waType, orderObj, settings);
            await enqueueBackgroundJob(sql, 'whatsapp', {
              recipient: orderObj.customer_whatsapp || orderObj.customer_phone,
              text,
              type: waType,
              orderId: orderObj.id,
              orderNumber: orderObj.order_number,
              settings
            });
          }
        }
      }
      return { success: true };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async getDeliveryBoard() {
    try {
      const rows = await sql`SELECT * FROM orders WHERE status IN ('processing', 'shipped', 'out_for_delivery') ORDER BY updated_at DESC;`;
      return (rows as any[]).map(mapRowToOrder);
    } catch { return []; }
  },

  async recordDeliveryRefusal(orderId: string, reason: string, courierName?: string, actor?: { id: string; name: string }) {
    try {
      const rows = await sql`SELECT customer_phone FROM orders WHERE id = ${orderId} OR order_number = ${orderId};`;
      if (!rows.length) return { success: false, error: 'الطلب غير موجود.' };
      await sql`
        INSERT INTO delivery_refusals (id, order_id, customer_phone, reason, courier_name, created_by)
        VALUES (${`refusal-${Date.now()}`}, ${orderId}, ${rows[0].customer_phone}, ${reason}, ${courierName || null}, ${actor?.id || null});
      `;
      await cancelStoredOrder(sql, orderId, `رفض استلام: ${reason}`, 'admin');
      await logAudit({ actorId: actor?.id, actorName: actor?.name, action: 'DELIVERY_REFUSED', entity: 'order', entityId: orderId, reason });
      return { success: true };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async getRefusalHistory(phone: string) {
    try { return await sql`SELECT * FROM delivery_refusals WHERE customer_phone = ${phone} AND created_at > NOW() - INTERVAL '90 days' ORDER BY created_at DESC;`; } catch { return []; }
  },

  async getAllRefusals(limit = 100) {
    try { return await sql`SELECT * FROM delivery_refusals ORDER BY created_at DESC LIMIT ${limit};`; } catch { return []; }
  },

  async addSupplierQuote(productId: string, supplierName: string, price: number, actor?: { id: string }) {
    try {
      await sql`INSERT INTO supplier_quotes (id, product_id, supplier_name, quoted_price, created_by) VALUES (${`quote-${Date.now()}`}, ${productId}, ${supplierName}, ${price}, ${actor?.id || null});`;
      return true;
    } catch { return false; }
  },

  async getSupplierQuotes(productId: string) {
    try { return await sql`SELECT * FROM supplier_quotes WHERE product_id = ${productId} ORDER BY quoted_price ASC;`; } catch { return []; }
  },

  async findOrCreateSupportTicket(phone: string, name?: string, subject?: string, orderId?: string) {
    const existing = await sql`SELECT * FROM support_tickets WHERE customer_phone = ${phone} AND status IN ('open', 'pending', 'escalated') ORDER BY created_at DESC LIMIT 1;`;
    if (existing.length) return existing[0];
    const rows = await sql`
      INSERT INTO support_tickets (id, customer_phone, customer_name, order_id, subject)
      VALUES (${`ticket-${Date.now()}`}, ${phone}, ${name || null}, ${orderId || null}, ${subject || 'استفسار عميل'})
      RETURNING *;
    `;
    return rows[0];
  },

  async createSupportTicket(phone: string, message: string, name?: string, subject?: string, orderId?: string) {
    try {
      const ticket = await this.findOrCreateSupportTicket(phone, name, subject, orderId);
      if (message.trim()) {
        await sql`INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, body) VALUES (${`msg-${Date.now()}`}, ${ticket.id}, 'customer', null, ${message.trim()});`;
        await sql`UPDATE support_tickets SET status = CASE WHEN status = 'escalated' THEN status ELSE 'pending' END, updated_at = NOW() WHERE id = ${ticket.id};`;
      }
      return { success: true, ticket };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async listSupportTickets(status?: string) {
    try {
      return status
        ? await sql`SELECT * FROM support_tickets WHERE status = ${status} ORDER BY updated_at DESC LIMIT 100;`
        : await sql`SELECT * FROM support_tickets ORDER BY updated_at DESC LIMIT 100;`;
    } catch { return []; }
  },

  async getSupportTicket(ticketId: string) {
    try {
      const tickets = await sql`SELECT * FROM support_tickets WHERE id = ${ticketId};`;
      if (!tickets.length) return null;
      const messages = await sql`SELECT * FROM support_messages WHERE ticket_id = ${ticketId} ORDER BY created_at;`;
      return { ticket: tickets[0], messages };
    } catch { return null; }
  },

  async replySupportTicket(ticketId: string, senderType: 'staff' | 'customer', body: string, actor?: { id: string; name: string }) {
    try {
      if (!body.trim()) return { success: false, error: 'نص الرسالة مطلوب.' };
      await sql`INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, body) VALUES (${`msg-${Date.now()}`}, ${ticketId}, ${senderType}, ${actor?.id || null}, ${body.trim()});`;
      if (senderType === 'staff') {
        await sql`UPDATE support_tickets SET assigned_to = COALESCE(assigned_to, ${actor?.name || actor?.id || null}), status = CASE WHEN status = 'pending' THEN 'open' ELSE status END, updated_at = NOW() WHERE id = ${ticketId};`;
      } else {
        await sql`UPDATE support_tickets SET status = 'pending', updated_at = NOW() WHERE id = ${ticketId};`;
      }
      return { success: true };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async escalateSupportTicket(ticketId: string, reason: string, actor?: { id: string; name: string }) {
    if (!reason.trim()) return { success: false, error: 'سبب التصعيد مطلوب.' };
    try {
      await sql`UPDATE support_tickets SET status = 'escalated', escalation_reason = ${reason}, updated_at = NOW() WHERE id = ${ticketId};`;
      await logAudit({ actorId: actor?.id, actorName: actor?.name, action: 'TICKET_ESCALATED', entity: 'support_ticket', entityId: ticketId, reason });
      return { success: true };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async closeSupportTicket(ticketId: string, actor?: { id: string; name: string }) {
    try {
      await sql`UPDATE support_tickets SET status = 'closed', closed_at = NOW(), updated_at = NOW() WHERE id = ${ticketId};`;
      await logAudit({ actorId: actor?.id, actorName: actor?.name, action: 'TICKET_CLOSED', entity: 'support_ticket', entityId: ticketId });
      return { success: true };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async rateSupportTicket(ticketId: string, rating: number, comment?: string) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { success: false, error: 'التقييم من 1 إلى 5.' };
    try {
      const rows = await sql`UPDATE support_tickets SET csat_rating = ${rating}, csat_comment = ${comment || null} WHERE id = ${ticketId} AND status = 'closed' AND csat_rating IS NULL RETURNING id;`;
      return rows.length ? { success: true } : { success: false, error: 'لا يمكن تقييم هذه المحادثة الآن.' };
    } catch (err: any) { return { success: false, error: safePublicErrorMessage(err) }; }
  },

  async logWishlistEvent(customerId: string, productId: string) {
    try { await sql`INSERT INTO wishlist_events (id, customer_id, product_id) VALUES (${`wish-${Date.now()}`}, ${customerId}, ${productId});`; } catch {}
  },

  async getWishlistGap(limit = 5) {
    try {
      return await sql`
        SELECT w.product_id, p.name_ar, COUNT(*)::int AS interest_count
        FROM wishlist_events w JOIN products p ON p.id = w.product_id
        WHERE p.stock_quantity <= 0 AND w.created_at > NOW() - INTERVAL '60 days'
        GROUP BY w.product_id, p.name_ar ORDER BY interest_count DESC LIMIT ${limit};
      `;
    } catch { return []; }
  },

  async getStoreSettings() {
    try {
      const rows = await sql`SELECT settings FROM store_settings WHERE id = 'main' LIMIT 1;`;
      return rows[0]?.settings || null;
    } catch { return null; }
  },

  async updateStoreSettings(newSettings: any) {
    try {
      if (!newSettings || typeof newSettings !== 'object') return { success: false, error: 'بيانات غير صالحة' };
      await sql`
        INSERT INTO store_settings (id, settings, updated_at)
        VALUES ('main', ${JSON.stringify(newSettings)}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = NOW();
      `;
      return { success: true };
    } catch (error: any) { return { success: false, error: safePublicErrorMessage(error) }; }
  },

  async submitProductReview(review: any) {
    try {
      const author = sanitizeText(String(review.author_name || ''), 100);
      const comment = sanitizeText(String(review.comment || ''), 600);
      if (!review.product_id || !author || !comment) return { success: false, error: 'الاسم والتعليق والمنتج مطلوبين.' };
      const rating = Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5)));
      const id = `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const rows = await sql`
        INSERT INTO product_reviews (id, product_id, product_name_ar, author_name, author_phone, user_id, session_id, rating, comment, images, status)
        VALUES (${id}, ${review.product_id}, ${review.product_name_ar || null}, ${author}, ${review.author_phone || null}, ${review.user_id || null}, ${review.session_id || null}, ${rating}, ${comment}, '[]'::jsonb, 'pending')
        RETURNING *;
      `;
      return { success: true, review: rows[0] };
    } catch (error: any) { return { success: false, error: safePublicErrorMessage(error) }; }
  },

  async getProductReviews(productId: string, sessionId?: string, userId?: string) {
    try {
      if (!productId) return [];
      if (sessionId || userId) {
        return await sql`
          SELECT * FROM product_reviews WHERE product_id = ${productId}
          AND (status = 'approved' OR (status = 'pending' AND ((${sessionId || null}::text IS NOT NULL AND session_id = ${sessionId || null}) OR (${userId || null}::text IS NOT NULL AND user_id = ${userId || null}))))
          ORDER BY created_at DESC;
        `;
      }
      return await sql`SELECT * FROM product_reviews WHERE product_id = ${productId} AND status = 'approved' ORDER BY created_at DESC;`;
    } catch { return []; }
  },

  async getAllProductReviews(params?: { status?: string; limit?: number }) {
    try {
      const limit = Math.min(300, Math.max(1, Number(params?.limit) || 100));
      const status = params?.status && ['pending', 'approved', 'rejected'].includes(params.status) ? params.status : null;
      const reviews = status
        ? await sql`SELECT * FROM product_reviews WHERE status = ${status} ORDER BY created_at DESC LIMIT ${limit};`
        : await sql`SELECT * FROM product_reviews ORDER BY created_at DESC LIMIT ${limit};`;
      const countsRows = await sql`
        SELECT COUNT(*)::int AS all,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
          COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected
        FROM product_reviews;
      `;
      return { reviews, counts: countsRows[0] || { pending: 0, approved: 0, rejected: 0, all: 0 } };
    } catch { return { reviews: [], counts: { pending: 0, approved: 0, rejected: 0, all: 0 } }; }
  },

  async updateProductReviewStatus(reviewId: string, status: 'approved' | 'rejected', actor?: { id: string; name: string }) {
    try {
      await sql`UPDATE product_reviews SET status = ${status}, updated_at = NOW() WHERE id = ${reviewId};`;
      if (actor) await logAudit({ actorId: actor.id, actorName: actor.name, action: `REVIEW_${status.toUpperCase()}`, entity: 'product_review', entityId: reviewId });
      return { success: true };
    } catch (error: any) { return { success: false, error: safePublicErrorMessage(error) }; }
  },

  async deleteProductReview(reviewId: string, actor?: { id: string; name: string }) {
    try {
      await sql`DELETE FROM product_reviews WHERE id = ${reviewId};`;
      if (actor) await logAudit({ actorId: actor.id, actorName: actor.name, action: 'REVIEW_DELETED', entity: 'product_review', entityId: reviewId });
      return { success: true };
    } catch (error: any) { return { success: false, error: safePublicErrorMessage(error) }; }
  },

  // Perfume-specific ERP methods
  async getOilReserves() {
    try { return await sql`SELECT * FROM oil_reserves ORDER BY updated_at DESC, perfume_title ASC;`; } catch { return []; }
  },

  async upsertOilReserve(entry: any, actor?: { id: string }) {
    try {
      const id = entry.id || `oil-${Date.now().toString(36)}`;
      const rows = await sql`
        INSERT INTO oil_reserves (id, product_id, perfume_title, brand, oil_supplier, stock_ml, cost_per_ml, concentration_pct, maceration_days, batch_code, shelf_location, notes, updated_by, updated_at)
        VALUES (${id}, ${entry.product_id || null}, ${entry.perfume_title}, ${entry.brand || ''}, ${entry.oil_supplier || ''}, ${Number(entry.stock_ml || 0)}, ${Number(entry.cost_per_ml || 0)}, ${Number(entry.concentration_pct || 30)}, ${Number(entry.maceration_days || 14)}, ${entry.batch_code || ''}, ${entry.shelf_location || ''}, ${entry.notes || ''}, ${actor?.id || null}, NOW())
        ON CONFLICT (id) DO UPDATE SET
          perfume_title = EXCLUDED.perfume_title,
          brand = EXCLUDED.brand,
          oil_supplier = EXCLUDED.oil_supplier,
          stock_ml = EXCLUDED.stock_ml,
          cost_per_ml = EXCLUDED.cost_per_ml,
          concentration_pct = EXCLUDED.concentration_pct,
          maceration_days = EXCLUDED.maceration_days,
          batch_code = EXCLUDED.batch_code,
          shelf_location = EXCLUDED.shelf_location,
          notes = EXCLUDED.notes,
          updated_by = EXCLUDED.updated_by,
          updated_at = NOW()
        RETURNING *;
      `;
      return { success: true, entry: rows[0] };
    } catch (error: any) { return { success: false, error: safePublicErrorMessage(error) }; }
  },

  async deleteOilReserve(id: string) {
    try { await sql`DELETE FROM oil_reserves WHERE id = ${id};`; return { success: true }; } catch (e: any) { return { success: false, error: safePublicErrorMessage(e) }; }
  },

  async getBottleSupplies() {
    try { return await sql`SELECT * FROM bottle_supplies ORDER BY size_label ASC;`; } catch { return []; }
  },

  async updateBottleSupply(id: string, stockQty: number, costPerUnit?: number) {
    try {
      await sql`UPDATE bottle_supplies SET stock_qty = ${Math.max(0, Math.round(stockQty))}, cost_per_unit = COALESCE(${costPerUnit ?? null}, cost_per_unit), updated_at = NOW() WHERE id = ${id};`;
      return { success: true };
    } catch (e: any) { return { success: false, error: safePublicErrorMessage(e) }; }
  },

  async getFragranceNotes() {
    try { return await sql`SELECT * FROM fragrance_notes_catalog ORDER BY updated_at DESC;`; } catch { return []; }
  },

  async upsertFragranceNotes(entry: any, actor?: { id: string }) {
    try {
      const id = entry.id || `notes-${entry.product_id}`;
      const rows = await sql`
        INSERT INTO fragrance_notes_catalog (id, product_id, scent_family, inspired_by, concentration, gender, season, top_notes, heart_notes, base_notes, longevity_hours, sillage, updated_by, updated_at)
        VALUES (${id}, ${entry.product_id}, ${entry.scent_family || ''}, ${entry.inspired_by || ''}, ${entry.concentration || 'Extrait / EDP'}, ${entry.gender || 'unisex'}, ${entry.season || 'طوال العام'}, ${entry.top_notes || ''}, ${entry.heart_notes || ''}, ${entry.base_notes || ''}, ${entry.longevity_hours || '8-12 ساعة'}, ${entry.sillage || 'فواح'}, ${actor?.id || null}, NOW())
        ON CONFLICT (product_id) DO UPDATE SET
          scent_family = EXCLUDED.scent_family,
          inspired_by = EXCLUDED.inspired_by,
          concentration = EXCLUDED.concentration,
          gender = EXCLUDED.gender,
          season = EXCLUDED.season,
          top_notes = EXCLUDED.top_notes,
          heart_notes = EXCLUDED.heart_notes,
          base_notes = EXCLUDED.base_notes,
          longevity_hours = EXCLUDED.longevity_hours,
          sillage = EXCLUDED.sillage,
          updated_by = EXCLUDED.updated_by,
          updated_at = NOW()
        RETURNING *;
      `;
      return { success: true, entry: rows[0] };
    } catch (error: any) { return { success: false, error: safePublicErrorMessage(error) }; }
  },

  // WhatsApp CRM Automation & Notification Logs
  async getWhatsAppAdminConfig() {
    const settings = (await this.getStoreSettings()) || {};
    const crm = resolveCrmConfig(settings);
    return {
      whatsapp_automation_url: settings.whatsapp_automation_url || crm.baseUrl || '',
      whatsapp_automation_email: settings.whatsapp_automation_email || crm.email || '',
      has_saved_password: Boolean(settings.whatsapp_automation_pass),
      using_env_fallback: !settings.whatsapp_automation_url || !settings.whatsapp_automation_email || !settings.whatsapp_automation_pass,
      env_configured: Boolean(process.env.WHATSAPP_CRM_URL && process.env.WHATSAPP_CRM_EMAIL && process.env.WHATSAPP_CRM_PASSWORD),
      auto_send_on_order: crm.autoSendOnOrder,
      auto_send_on_status_change: crm.autoSendOnStatusChange,
      auto_alert_admin_on_order: crm.autoAlertAdminOnOrder,
      whatsapp_auto_triggers: crm.triggers,
      admin_alert_whatsapp_number: settings.admin_alert_whatsapp_number || settings.whatsapp_number || '201003732029',
      whatsapp_number: settings.whatsapp_number || '201003732029',
      whatsapp_templates: { ...DEFAULT_WHATSAPP_TEMPLATES, ...(settings.whatsapp_templates || {}) }
    };
  },

  async saveWhatsAppAdminConfig(config: {
    whatsapp_automation_url?: string;
    whatsapp_automation_email?: string;
    whatsapp_automation_pass?: string;
    auto_send_on_order?: boolean;
    auto_send_on_status_change?: boolean;
    auto_alert_admin_on_order?: boolean;
    whatsapp_auto_triggers?: Record<string, boolean>;
    admin_alert_whatsapp_number?: string;
    whatsapp_templates?: Record<string, string>;
  }) {
    const current = (await this.getStoreSettings()) || {};
    const merged: any = { ...current };
    if (config.whatsapp_auto_triggers && typeof config.whatsapp_auto_triggers === 'object') {
      const sanitized = resolveWhatsAppAutoTriggers({
        whatsapp_auto_triggers: {
          ...resolveWhatsAppAutoTriggers(current),
          ...config.whatsapp_auto_triggers
        }
      });
      merged.whatsapp_auto_triggers = sanitized;
      merged.auto_alert_admin_on_order = sanitized.admin_new_order;
      merged.auto_send_on_order = sanitized.order_confirmed;
      merged.auto_send_on_status_change = Boolean(
        sanitized.payment_verified ||
        sanitized.processing ||
        sanitized.shipped ||
        sanitized.out_for_delivery ||
        sanitized.delivered ||
        sanitized.cancelled
      );
    } else {
      if (config.auto_send_on_order !== undefined) merged.auto_send_on_order = Boolean(config.auto_send_on_order);
      if (config.auto_send_on_status_change !== undefined) merged.auto_send_on_status_change = Boolean(config.auto_send_on_status_change);
      if (config.auto_alert_admin_on_order !== undefined) merged.auto_alert_admin_on_order = Boolean(config.auto_alert_admin_on_order);
    }
    if (typeof config.admin_alert_whatsapp_number === 'string') {
      merged.admin_alert_whatsapp_number = config.admin_alert_whatsapp_number.trim();
    }
    if (typeof config.whatsapp_automation_url === 'string') merged.whatsapp_automation_url = config.whatsapp_automation_url.trim();
    if (typeof config.whatsapp_automation_email === 'string') merged.whatsapp_automation_email = config.whatsapp_automation_email.trim();
    if (typeof config.whatsapp_automation_pass === 'string' && config.whatsapp_automation_pass.trim()) {
      merged.whatsapp_automation_pass = encryptSecret(config.whatsapp_automation_pass.trim());
    }
    if (config.whatsapp_templates && typeof config.whatsapp_templates === 'object') {
      merged.whatsapp_templates = { ...(current.whatsapp_templates || {}), ...config.whatsapp_templates };
    }
    return this.updateStoreSettings(merged);
  },

  async testWhatsAppConnection() {
    const settings = (await this.getStoreSettings()) || {};
    return testWhatsAppCrmConnection(settings);
  },

  async getWhatsAppNotifications(limit = 80) {
    try {
      await ensureWhatsAppNotificationsTable(sql);
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 80));
      return await sql`SELECT * FROM whatsapp_notifications ORDER BY created_at DESC LIMIT ${safeLimit};`;
    } catch {
      return [];
    }
  },

  async sendOrderWhatsApp(orderId: string, type: WhatsAppNotificationType = 'custom', customText?: string, recipientOverride?: string) {
    const rows = await sql`SELECT * FROM orders WHERE id = ${orderId} OR order_number = ${orderId} LIMIT 1;`;
    if (!rows[0]) return { success: false, error: 'الطلب غير موجود.' };
    const orderObj = mapRowToOrder(rows[0]);
    const settings = (await this.getStoreSettings()) || {};
    const recipient = recipientOverride || orderObj.customer_whatsapp || orderObj.customer_phone;
    const text = buildServerOrderWhatsAppMessage(type, orderObj, settings, customText);
    const waRes = await dispatchWhatsAppViaCrm(sql, {
      recipient,
      text,
      type,
      orderId: orderObj.id,
      orderNumber: orderObj.order_number,
      settings
    });
    if (String(type).startsWith('admin_')) {
      await dispatchAdminNotificationEmail(sql, {
        type,
        text,
        order: orderObj,
        settings
      }).catch(() => {});
    }
    return waRes;
  },

  async sendTestWhatsApp(phone: string, text: string) {
    const settings = (await this.getStoreSettings()) || {};
    return dispatchWhatsAppViaCrm(sql, {
      recipient: phone,
      text: text?.trim() || '✨ رسالة اختبارية من لوحة تحكم قمر للعطور (Qamar Fragrances)',
      type: 'custom',
      settings
    });
  },

  // Admin Email Alerts & Domain Mailer Config
  async getEmailAdminConfig() {
    const settings = (await this.getStoreSettings()) || {};
    return toAdminEmailState(settings);
  },

  async saveEmailAdminConfig(config: any) {
    if (!config || typeof config !== 'object') {
      return { success: false, error: 'بيانات البريد غير صالحة.' };
    }
    const current = (await this.getStoreSettings()) || {};
    const merged: any = { ...current };
    if (typeof config.admin_alert_email === 'string') {
      merged.admin_alert_email = config.admin_alert_email.trim();
    }
    if (config.email_mirror_admin_whatsapp !== undefined) {
      merged.email_mirror_admin_whatsapp = Boolean(config.email_mirror_admin_whatsapp);
    }
    if (typeof config.email_provider === 'string' && ['auto', 'resend', 'smtp'].includes(config.email_provider.toLowerCase())) {
      merged.email_provider = config.email_provider.toLowerCase();
    }
    if (typeof config.email_from_name === 'string') {
      merged.email_from_name = config.email_from_name.trim();
    }
    if (typeof config.email_from_address === 'string') {
      merged.email_from_address = config.email_from_address.trim().toLowerCase();
    }
    if (typeof config.smtp_host === 'string') {
      merged.smtp_host = config.smtp_host.trim();
    }
    if (config.smtp_port !== undefined && Number.isFinite(Number(config.smtp_port))) {
      merged.smtp_port = Math.max(1, Math.min(65535, Number(config.smtp_port)));
    }
    if (config.smtp_secure !== undefined) {
      merged.smtp_secure = Boolean(config.smtp_secure);
    }
    if (typeof config.smtp_user === 'string') {
      merged.smtp_user = config.smtp_user.trim();
    }
    if (config.clear_smtp_pass === true) {
      delete merged.smtp_pass;
    } else if (typeof config.smtp_pass === 'string' && config.smtp_pass.trim()) {
      merged.smtp_pass = encryptSecret(config.smtp_pass.replace(/\s+/g, ''));
    }
    if (config.clear_resend_api_key === true) {
      delete merged.resend_api_key;
    } else if (typeof config.resend_api_key === 'string' && config.resend_api_key.trim()) {
      merged.resend_api_key = encryptSecret(config.resend_api_key.trim());
    }
    const saved = await this.updateStoreSettings(merged);
    return {
      ...(saved && typeof saved === 'object' ? saved : { success: true }),
      email: toAdminEmailState(merged)
    };
  },

  async testEmailConfig() {
    const settings = (await this.getStoreSettings()) || {};
    const state = toAdminEmailState(settings);
    if (!state.configured) {
      return { success: false, error: 'أدخل Resend API Key أو اضبط بيانات SMTP أولاً.' };
    }
    return {
      success: true,
      message: state.using_custom_domain
        ? `خدمة البريد مفعّلة من الدومين (${state.from_email}) عبر ${state.provider.toUpperCase()}.`
        : `خدمة البريد مفعّلة حالياً عبر (${state.from_email}) — يمكنك تفعيل الدومين @qamar-fragrances.com عبر Resend أو Hostinger SMTP.`
    };
  },

  async getEmailNotifications(limit = 80) {
    try {
      await ensureEmailNotificationsTable(sql);
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 80));
      return await sql`SELECT * FROM email_notifications ORDER BY created_at DESC LIMIT ${safeLimit};`;
    } catch {
      return [];
    }
  },

  async sendTestAdminEmail(toEmail?: string, customText?: string) {
    const settings = (await this.getStoreSettings()) || {};
    return dispatchAdminNotificationEmail(sql, {
      type: 'custom',
      text: customText?.trim() || '✨ رسالة اختبارية من نظام تنبيهات إدارة قمر للعطور (Qamar Fragrances).',
      settings,
      recipientOverride: typeof toEmail === 'string' && toEmail.trim() ? toEmail.trim() : undefined,
      force: true
    });
  },

  // Unified Online Payment Gateway (Kashier / Paymob) Admin Config
  async getPaymentGatewayAdminConfig() {
    const settings = (await this.getStoreSettings()) || {};
    return toAdminPaymentGatewayState(settings);
  },

  async savePaymentGatewayConfig(config: any) {
    if (!config || typeof config !== 'object') {
      return { success: false, error: 'بيانات البوابة غير صالحة.' };
    }
    const current = (await this.getStoreSettings()) || {};
    const provider = ['none', 'kashier', 'paymob'].includes(String(config.payment_gateway_provider || '').toLowerCase())
      ? String(config.payment_gateway_provider).toLowerCase()
      : 'none';
    const mode = String(config.payment_gateway_mode || '').toLowerCase() === 'live' ? 'live' : 'test';

    const merged: any = {
      ...current,
      payment_gateway_provider: provider,
      payment_gateway_mode: mode,
      payment_gateway_merchant_id:
        typeof config.payment_gateway_merchant_id === 'string'
          ? config.payment_gateway_merchant_id.trim()
          : current.payment_gateway_merchant_id || '',
      payment_gateway_public_key:
        typeof config.payment_gateway_public_key === 'string'
          ? config.payment_gateway_public_key.trim()
          : current.payment_gateway_public_key || '',
      payment_gateway_card_integration_id:
        typeof config.payment_gateway_card_integration_id === 'string'
          ? config.payment_gateway_card_integration_id.trim()
          : current.payment_gateway_card_integration_id || '',
      payment_gateway_wallet_integration_id:
        typeof config.payment_gateway_wallet_integration_id === 'string'
          ? config.payment_gateway_wallet_integration_id.trim()
          : current.payment_gateway_wallet_integration_id || '',
      payment_gateway_instapay_integration_id:
        typeof config.payment_gateway_instapay_integration_id === 'string'
          ? config.payment_gateway_instapay_integration_id.trim()
          : current.payment_gateway_instapay_integration_id || '',
      payment_gateway_enable_card: config.payment_gateway_enable_card !== false,
      payment_gateway_enable_wallet: Boolean(config.payment_gateway_enable_wallet),
      payment_gateway_enable_instapay: Boolean(config.payment_gateway_enable_instapay)
    };

    if (typeof config.payment_gateway_api_key === 'string' && config.payment_gateway_api_key.trim()) {
      merged.payment_gateway_api_key = encryptSecret(config.payment_gateway_api_key.trim());
    }
    if (typeof config.payment_gateway_secret_key === 'string' && config.payment_gateway_secret_key.trim()) {
      merged.payment_gateway_secret_key = encryptSecret(config.payment_gateway_secret_key.trim());
    }
    if (typeof config.payment_gateway_hmac_secret === 'string' && config.payment_gateway_hmac_secret.trim()) {
      merged.payment_gateway_hmac_secret = encryptSecret(config.payment_gateway_hmac_secret.trim());
    }

    const saved = await this.updateStoreSettings(merged);
    return {
      ...(saved && typeof saved === 'object' ? saved : { success: true }),
      gateway: toAdminPaymentGatewayState(merged)
    };
  },

  async testPaymentGatewayConfig() {
    const settings = (await this.getStoreSettings()) || {};
    const cfg = resolvePaymentGatewayConfig(settings);
    if (cfg.provider === 'none') {
      return { success: false, error: 'اختر كاشير (Kashier) أو باي موب (Paymob) أولاً ثم احفظ البيانات.' };
    }
    if (!cfg.configured) {
      return {
        success: false,
        error:
          cfg.provider === 'kashier'
            ? 'أدخل Merchant ID و Payment API Key الخاصين بحساب Kashier ثم احفظ أولاً.'
            : 'أدخل Public Key و Secret Key ومعرّف التكامل (Integration ID) لحساب Paymob ثم احفظ أولاً.'
      };
    }
    return {
      success: true,
      message: `بوابة ${cfg.provider === 'kashier' ? 'Kashier' : 'Paymob'} (${cfg.mode === 'live' ? 'تشغيل فعلي' : 'وضع اختبار'}) مهيأة وجاهزة لاستقبال المدفوعات!`
    };
  },

  // System Errors, Background Jobs, Breach Reports, Privacy & RUM
  async getSystemErrors(params?: { limit?: number; unresolvedOnly?: boolean; severity?: string }) {
    try {
      await ensureSystemErrorsTable(sql);
      const limit = Math.max(1, Math.min(200, Number(params?.limit) || 60));
      const unresolvedOnly = Boolean(params?.unresolvedOnly);
      const severity = sanitizeText(String(params?.severity || ''), 24);
      const conditions: string[] = [];
      const args: any[] = [];
      if (unresolvedOnly) conditions.push('resolved = false');
      if (severity && severity !== 'all') {
        args.push(severity);
        conditions.push(`severity = $${args.length}`);
      }
      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      args.push(limit);
      const rows = await sql.query(
        `SELECT * FROM system_errors ${whereSql} ORDER BY created_at DESC LIMIT $${args.length};`,
        args
      );
      const stats = await sql`
        SELECT
          COUNT(*) FILTER (WHERE resolved = false)::int AS open_total,
          COUNT(*) FILTER (WHERE resolved = false AND severity IN ('critical', 'security'))::int AS open_critical
        FROM system_errors;
      `.catch(() => [{ open_total: 0, open_critical: 0 }]);
      return { items: rows || [], stats: stats[0] || { open_total: 0, open_critical: 0 } };
    } catch {
      return { items: [], stats: { open_total: 0, open_critical: 0 } };
    }
  },

  async resolveSystemError(errorId: string, actor?: { id: string; name: string }) {
    try {
      await ensureSystemErrorsTable(sql);
      await sql`
        UPDATE system_errors
        SET resolved = true, resolved_by = ${actor?.name || actor?.id || 'admin'}, resolved_at = NOW()
        WHERE id = ${errorId};
      `;
      return { success: true };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async getBackgroundJobsSummary(limit = 40) {
    try {
      await ensureBackgroundJobsTable(sql);
      const safeLimit = Math.max(1, Math.min(150, Number(limit) || 40));
      const items = await sql`SELECT * FROM background_jobs ORDER BY created_at DESC LIMIT ${safeLimit};`;
      const counts = await sql`
        SELECT
          COUNT(*) FILTER (WHERE status = 'pending' AND attempts = 0)::int AS pending,
          COUNT(*) FILTER (WHERE status = 'pending' AND attempts > 0)::int AS retry,
          COUNT(*) FILTER (WHERE status = 'processing')::int AS processing,
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE status = 'skipped')::int AS skipped,
          COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
        FROM background_jobs;
      `.catch(() => [{ pending: 0, retry: 0, processing: 0, completed: 0, skipped: 0, failed: 0 }]);
      return { items: items || [], counts: counts[0] || { pending: 0, retry: 0, processing: 0, completed: 0, skipped: 0, failed: 0 } };
    } catch {
      return { items: [], counts: { pending: 0, processing: 0, completed: 0, failed: 0 } };
    }
  },

  async retryBackgroundJobs() {
    try {
      await sql`UPDATE background_jobs SET status = 'pending', run_after = NOW(), attempts = 0 WHERE status = 'failed';`.catch(() => {});
      const result = await processDueBackgroundJobs(sql, 25);
      return { success: true, ...result };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async submitBreachReport(data: {
    reporterName?: string;
    reporterEmail?: string;
    reporterPhone?: string;
    userId?: string;
    summary: string;
    severity?: string;
  }) {
    try {
      const cleanSummary = sanitizeText(String(data?.summary || ''), 2000);
      if (cleanSummary.length < 10) {
        return { success: false, error: 'يرجى كتابة وصف واضح للمشكلة أو الحادث الأمني (10 أحرف على الأقل).' };
      }
      const cleanName = sanitizeText(String(data?.reporterName || ''), 160);
      const cleanEmail = sanitizeText(String(data?.reporterEmail || ''), 200).toLowerCase();
      const cleanPhone = sanitizeText(String(data?.reporterPhone || ''), 40);
      const severity = ['low', 'medium', 'high', 'critical'].includes(String(data?.severity || '').toLowerCase())
        ? String(data.severity).toLowerCase()
        : 'high';
      await ensureBreachReportsTable(sql);
      const id = `br-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
      const rows = await sql`
        INSERT INTO breach_reports (id, reporter_name, reporter_email, reporter_phone, user_id, summary, severity, status, deadline_at)
        VALUES (${id}, ${cleanName}, ${cleanEmail}, ${cleanPhone}, ${data?.userId || null}, ${cleanSummary}, ${severity}, 'open', NOW() + INTERVAL '48 hours')
        RETURNING *;
      `;
      await recordSystemError(sql, {
        severity: 'security',
        source: 'breach_report',
        message: `بلاغ أمني جديد (${id}): ${cleanSummary.slice(0, 140)}`,
        context: { id, reporterEmail: cleanEmail, severity },
        alertAdmin: true,
        alertDedupKey: `breach:${id}`
      }).catch(() => {});
      return { success: true, report: rows[0] };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async listBreachReports(limit = 50) {
    try {
      await ensureBreachReportsTable(sql);
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
      return await sql`SELECT * FROM breach_reports ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, deadline_at ASC LIMIT ${safeLimit};`;
    } catch {
      return [];
    }
  },

  async updateBreachReportStatus(id: string, status: string, adminNotes = '', actor?: { id: string; name: string }) {
    try {
      await ensureBreachReportsTable(sql);
      const allowed = ['open', 'investigating', 'notified_users', 'resolved', 'dismissed'];
      const cleanStatus = allowed.includes(status) ? status : 'investigating';
      const cleanNotes = sanitizeText(adminNotes, 1500);
      await sql`
        UPDATE breach_reports
        SET status = ${cleanStatus},
            admin_notes = ${cleanNotes},
            notified_at = CASE WHEN ${cleanStatus} = 'notified_users' AND notified_at IS NULL THEN NOW() ELSE notified_at END,
            updated_at = NOW()
        WHERE id = ${id};
      `;
      if (actor) {
        await logAudit({ actorId: actor.id, actorName: actor.name, action: 'BREACH_REPORT_UPDATED', entity: 'breach_report', entityId: id, after: { status: cleanStatus } });
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async exportUserPersonalData(userId: string) {
    try {
      const uRows = await sql`
        SELECT id, name, email, phone, provider, email_verified, addresses,
               COALESCE(marketing_opt_in, false) AS marketing_opt_in,
               COALESCE(ai_training_opt_out, true) AS ai_training_opt_out,
               COALESCE(age_confirmed, false) AS age_confirmed,
               created_at, updated_at, last_seen_at
        FROM users WHERE id = ${userId} LIMIT 1;
      `;
      if (!uRows[0]) return { success: false, error: 'الحساب غير موجود.' };
      const u = uRows[0];
      const orders = await sql`
        SELECT id, order_number, status, payment_method, payment_status, subtotal, shipping_fee, vat_rate, vat_amount, total, invoice_number, governorate, address, items, created_at
        FROM orders
        WHERE customer_id = ${userId} OR (customer_email IS NOT NULL AND lower(customer_email) = lower(${u.email}))
        ORDER BY created_at DESC LIMIT 200;
      `.catch(() => []);
      const consents = await sql`SELECT essential, analytics, marketing, ai_training_opt_out, age_confirmed, created_at FROM user_consents WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 30;`.catch(() => []);
      const reviews = await sql`SELECT id, product_id, product_name_ar, rating, comment, status, created_at FROM product_reviews WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 50;`.catch(() => []);
      return {
        success: true,
        exportedAt: new Date().toISOString(),
        profile: u,
        orders: (orders || []).map(mapRowToOrder),
        consents,
        reviews
      };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async scrubUserPersonalData(userId: string, email?: string) {
    const anonLabel = `حساب محذوف #${String(userId || '').slice(-6)}`;
    const cleanEmail = email ? String(email).trim().toLowerCase() : '';
    try {
      await sql`
        UPDATE orders
        SET customer_name = ${anonLabel},
            customer_email = NULL,
            customer_phone = '',
            address = 'تم حذف بيانات العميل بناءً على طلبه',
            notes = '',
            customer_id = NULL,
            guest_access_hash = NULL,
            updated_at = NOW()
        WHERE customer_id = ${userId} OR (${cleanEmail} <> '' AND lower(customer_email) = ${cleanEmail});
      `.catch(() => {});
      await sql`DELETE FROM active_carts WHERE customer_id = ${userId} OR (${cleanEmail} <> '' AND lower(customer_email) = ${cleanEmail});`.catch(() => {});
      await sql`DELETE FROM customer_activity WHERE customer_id = ${userId};`.catch(() => {});
      await sql`UPDATE visitor_sessions SET customer_id = NULL, customer_name = NULL, customer_phone = NULL, customer_email = NULL WHERE customer_id = ${userId};`.catch(() => {});
      await sql`DELETE FROM wishlist_events WHERE customer_id = ${userId};`.catch(() => {});
      await sql`UPDATE product_reviews SET user_id = NULL, author_name = 'عميل قمر', author_phone = NULL WHERE user_id = ${userId};`.catch(() => {});
      await sql`DELETE FROM user_consents WHERE user_id = ${userId};`.catch(() => {});
    } catch {}
  },

  async recordConsentChoice(data: {
    userId?: string;
    sessionId?: string;
    email?: string;
    essential?: boolean;
    analytics?: boolean;
    marketing?: boolean;
    aiTrainingOptOut?: boolean;
    ageConfirmed?: boolean;
    ipMasked?: string;
  }) {
    try {
      const id = `cns-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
      await sql`
        INSERT INTO user_consents (id, user_id, session_id, email, essential, analytics, marketing, ai_training_opt_out, age_confirmed, ip_masked)
        VALUES (
          ${id},
          ${data?.userId || null},
          ${sanitizeText(String(data?.sessionId || ''), 120) || null},
          ${data?.email ? sanitizeText(String(data.email), 200).toLowerCase() : null},
          ${data?.essential !== false},
          ${Boolean(data?.analytics)},
          ${Boolean(data?.marketing)},
          ${data?.aiTrainingOptOut !== false},
          ${Boolean(data?.ageConfirmed)},
          ${sanitizeText(String(data?.ipMasked || ''), 64) || null}
        );
      `;
      return { success: true };
    } catch {
      return { success: true };
    }
  },

  async updateUserPrivacyPrefs(userId: string, prefs: { marketingOptIn?: boolean; aiTrainingOptOut?: boolean }) {
    try {
      const m = prefs?.marketingOptIn !== undefined ? Boolean(prefs.marketingOptIn) : undefined;
      const ai = prefs?.aiTrainingOptOut !== undefined ? Boolean(prefs.aiTrainingOptOut) : undefined;
      const rows = await sql`
        UPDATE users
        SET marketing_opt_in = COALESCE(${m ?? null}, marketing_opt_in),
            marketing_unsubscribed_at = CASE WHEN ${m === false} THEN NOW() ELSE marketing_unsubscribed_at END,
            ai_training_opt_out = COALESCE(${ai ?? null}, ai_training_opt_out),
            updated_at = NOW()
        WHERE id = ${userId}
        RETURNING id, marketing_opt_in, ai_training_opt_out;
      `;
      return rows[0] ? { success: true, prefs: rows[0] } : { success: false, error: 'الحساب غير موجود.' };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async unsubscribeMarketing(email: string, reason = '') {
    try {
      const cleanEmail = sanitizeText(String(email || ''), 200).toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return { success: false, error: 'أدخل بريداً إلكترونياً صحيحاً لإلغاء الاشتراك.' };
      }
      const cleanReason = sanitizeText(String(reason || ''), 500);
      await sql`
        INSERT INTO marketing_unsubscribes (email, reason, unsubscribed_at)
        VALUES (${cleanEmail}, ${cleanReason}, NOW())
        ON CONFLICT (email) DO UPDATE SET reason = EXCLUDED.reason, unsubscribed_at = NOW();
      `;
      await sql`UPDATE users SET marketing_opt_in = false, marketing_unsubscribed_at = NOW(), updated_at = NOW() WHERE lower(email) = ${cleanEmail};`.catch(() => {});
      return { success: true };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  },

  async recordRumMetric(metric: { name: string; value: number; rating?: string; path?: string; deviceType?: string; connectionType?: string }) {
    try {
      const allowedNames = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'];
      const cleanName = String(metric?.name || '').toUpperCase();
      if (!allowedNames.includes(cleanName)) return { success: false };
      const val = Number(metric?.value);
      if (!Number.isFinite(val) || val < 0 || val > 600000) return { success: false };
      const cleanRating = ['good', 'needs-improvement', 'poor'].includes(String(metric?.rating || ''))
        ? String(metric.rating)
        : 'good';
      const id = `rum-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
      await sql`
        INSERT INTO rum_metrics (id, metric_name, metric_value, rating, path, device_type, connection_type)
        VALUES (
          ${id},
          ${cleanName},
          ${val},
          ${cleanRating},
          ${sanitizeText(String(metric?.path || '/'), 200) || '/'},
          ${sanitizeText(String(metric?.deviceType || 'unknown'), 40) || 'unknown'},
          ${sanitizeText(String(metric?.connectionType || ''), 40)}
        );
      `;
      return { success: true };
    } catch {
      return { success: false };
    }
  },

  async getRumSummary(days = 7) {
    try {
      const safeDays = Math.max(1, Math.min(90, Math.round(Number(days) || 7)));
      const rows = await sql`
        SELECT
          metric_name,
          COUNT(*)::int AS samples,
          ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY metric_value)::numeric, 3) AS p75,
          COUNT(*) FILTER (WHERE rating = 'good')::int AS good_count
        FROM rum_metrics
        WHERE created_at >= NOW() - (${safeDays} || ' days')::interval
        GROUP BY metric_name
        ORDER BY metric_name;
      `;
      return rows || [];
    } catch {
      return [];
    }
  },

  async runRetentionCleanup() {
    try {
      const r1 = await sql`DELETE FROM app_sessions WHERE expires_at < NOW() - INTERVAL '1 day';`.catch(() => []);
      const r2 = await sql`DELETE FROM password_resets WHERE expires_at < NOW() - INTERVAL '1 day';`.catch(() => []);
      const r3 = await sql`DELETE FROM api_rate_limits WHERE updated_at < NOW() - INTERVAL '2 days';`.catch(() => []);
      const r4 = await sql`DELETE FROM customer_activity WHERE created_at < NOW() - INTERVAL '180 days';`.catch(() => []);
      const r5 = await sql`DELETE FROM visitor_sessions WHERE last_seen_at < NOW() - INTERVAL '180 days';`.catch(() => []);
      const r6 = await sql`DELETE FROM rum_metrics WHERE created_at < NOW() - INTERVAL '90 days';`.catch(() => []);
      const r7 = await sql`DELETE FROM email_verifications WHERE expires_at < NOW() - INTERVAL '2 days';`.catch(() => []);
      return {
        success: true,
        cleanedAt: new Date().toISOString(),
        tables: { app_sessions: !!r1, password_resets: !!r2, api_rate_limits: !!r3, customer_activity: !!r4, visitor_sessions: !!r5, rum_metrics: !!r6, email_verifications: !!r7 }
      };
    } catch (err: any) {
      return { success: false, error: safePublicErrorMessage(err) };
    }
  }
};
