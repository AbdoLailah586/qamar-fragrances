import qrcode from 'qrcode-generator';

export interface QrSvgData {
  moduleCount: number;
  viewBox: string;
  path: string;
}

/**
 * Generates an SVG path representation of a QR code for the given text payload.
 */
export function buildQrSvgData(
  payload: string,
  errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H' = 'M',
  quietZoneModules = 0
): QrSvgData | null {
  try {
    const qr = qrcode(0, errorCorrectionLevel);
    qr.addData(payload);
    qr.make();
    const count = qr.getModuleCount();
    const total = count + quietZoneModules * 2;
    const cells: string[] = [];
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.isDark(r, c)) {
          cells.push(`M${c + quietZoneModules},${r + quietZoneModules}h1v1h-1z`);
        }
      }
    }
    return {
      moduleCount: count,
      viewBox: `0 0 ${total} ${total}`,
      path: cells.join('')
    };
  } catch {
    return null;
  }
}

/**
 * Builds a complete standalone SVG string for a crisp black-on-white QR code.
 */
export function buildQrSvgMarkup(
  payload: string,
  sizePx = 1000,
  errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H' = 'H',
  quietZoneModules = 4
): string | null {
  const data = buildQrSvgData(payload, errorCorrectionLevel, quietZoneModules);
  if (!data) return null;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${data.viewBox}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<path d="${data.path}" fill="#111111"/>`,
    `</svg>`
  ].join('');
}
