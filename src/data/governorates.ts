export interface GovernorateRate {
  name_ar: string;
  name_en: string;
  shipping_fee: number;
  eta_days: string;
}

export const egyptianGovernorates: GovernorateRate[] = [
  { name_ar: 'الدقهلية - المنصورة', name_en: 'Dakahlia - Mansoura', shipping_fee: 45, eta_days: '1-2 يوم' },
  { name_ar: 'القاهرة', name_en: 'Cairo', shipping_fee: 60, eta_days: '2-3 أيام' },
  { name_ar: 'الجيزة', name_en: 'Giza', shipping_fee: 60, eta_days: '2-3 أيام' },
  { name_ar: 'الإسكندرية', name_en: 'Alexandria', shipping_fee: 65, eta_days: '2-4 أيام' },
  { name_ar: 'الشرقية', name_en: 'Sharqia', shipping_fee: 60, eta_days: '2-3 أيام' },
  { name_ar: 'الغربية', name_en: 'Gharbia', shipping_fee: 60, eta_days: '2-3 أيام' },
  { name_ar: 'المنوفية', name_en: 'Monufia', shipping_fee: 60, eta_days: '2-3 أيام' },
  { name_ar: 'القليوبية', name_en: 'Qalyubia', shipping_fee: 60, eta_days: '2-3 أيام' },
  { name_ar: 'كفر الشيخ', name_en: 'Kafr El Sheikh', shipping_fee: 60, eta_days: '2-3 أيام' },
  { name_ar: 'دمياط', name_en: 'Damietta', shipping_fee: 55, eta_days: '1-3 أيام' },
  { name_ar: 'بورسعيد', name_en: 'Port Said', shipping_fee: 65, eta_days: '2-4 أيام' },
  { name_ar: 'الإسماعيلية', name_en: 'Ismailia', shipping_fee: 65, eta_days: '2-4 أيام' },
  { name_ar: 'السويس', name_en: 'Suez', shipping_fee: 65, eta_days: '2-4 أيام' },
  { name_ar: 'البحيرة', name_en: 'Beheira', shipping_fee: 65, eta_days: '2-4 أيام' },
  { name_ar: 'الفيوم', name_en: 'Faiyum', shipping_fee: 70, eta_days: '3-4 أيام' },
  { name_ar: 'بني سويف', name_en: 'Beni Suef', shipping_fee: 70, eta_days: '3-4 أيام' },
  { name_ar: 'المنيا', name_en: 'Minya', shipping_fee: 75, eta_days: '3-5 أيام' },
  { name_ar: 'أسيوط', name_en: 'Asyut', shipping_fee: 75, eta_days: '3-5 أيام' },
  { name_ar: 'سوهاج', name_en: 'Sohag', shipping_fee: 80, eta_days: '3-5 أيام' },
  { name_ar: 'قنا', name_en: 'Qena', shipping_fee: 85, eta_days: '4-5 أيام' },
  { name_ar: 'الأقصر', name_en: 'Luxor', shipping_fee: 85, eta_days: '4-5 أيام' },
  { name_ar: 'أسوان', name_en: 'Aswan', shipping_fee: 90, eta_days: '4-6 أيام' },
  { name_ar: 'البحر الأحمر', name_en: 'Red Sea', shipping_fee: 90, eta_days: '4-6 أيام' },
  { name_ar: 'مطروح', name_en: 'Matrouh', shipping_fee: 90, eta_days: '4-6 أيام' },
  { name_ar: 'جنوب سيناء', name_en: 'South Sinai', shipping_fee: 95, eta_days: '4-6 أيام' },
  { name_ar: 'شمال سيناء', name_en: 'North Sinai', shipping_fee: 95, eta_days: '4-6 أيام' },
  { name_ar: 'الوادي الجديد', name_en: 'New Valley', shipping_fee: 95, eta_days: '5-7 أيام' }
];

export interface GovernorateOverrideEntry {
  shipping_fee: number;
  eta_days?: string;
}

/**
 * Normalizes a persisted governorate_shipping_rates map from admin input or DB settings.
 * Preserves valid 0 EGP (free shipping) overrides while rejecting negative or non-finite values.
 */
export function normalizeGovernorateShippingRates(
  raw: unknown
): Record<string, GovernorateOverrideEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, GovernorateOverrideEntry> = {};
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(rawKey || '').trim().slice(0, 80);
    if (!key) continue;

    let rawFee: unknown;
    let rawEta: unknown;
    if (typeof rawVal === 'number' || typeof rawVal === 'string') {
      rawFee = rawVal;
    } else if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
      rawFee = (rawVal as Record<string, unknown>).shipping_fee;
      rawEta = (rawVal as Record<string, unknown>).eta_days;
    } else {
      continue;
    }

    const parsedFee = Number(rawFee);
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 100000) continue;
    const cleanFee = Math.round(parsedFee * 100) / 100;
    const cleanEta = typeof rawEta === 'string' ? rawEta.trim().slice(0, 40) : '';
    result[key] = cleanEta ? { shipping_fee: cleanFee, eta_days: cleanEta } : { shipping_fee: cleanFee };
  }
  return result;
}

/**
 * Returns the 27 canonical Egyptian governorates merged with live admin overrides.
 */
export function getEffectiveGovernorates(
  settings?: { governorate_shipping_rates?: Record<string, { shipping_fee?: number; eta_days?: string }> } | null
): GovernorateRate[] {
  const overrides = normalizeGovernorateShippingRates(settings?.governorate_shipping_rates);
  return egyptianGovernorates.map(gov => {
    const custom = overrides[gov.name_ar];
    if (!custom) return gov;
    return {
      ...gov,
      shipping_fee: custom.shipping_fee,
      eta_days: custom.eta_days || gov.eta_days,
    };
  });
}

/**
 * Resolves exact customer shipping fee for a selected governorate and cart subtotal,
 * honoring free shipping threshold first and custom governorate overrides second.
 */
export function resolveShippingFeeForGovernorate(
  governorateName: string,
  subtotal: number,
  settings?: {
    shipping_fee?: number;
    free_shipping_threshold?: number;
    governorate_shipping_rates?: Record<string, { shipping_fee?: number; eta_days?: string }>;
  } | null
): number {
  const rawThreshold = Number(settings?.free_shipping_threshold);
  const freeThreshold = Number.isFinite(rawThreshold) && rawThreshold > 0 ? rawThreshold : 1500;
  if (Number.isFinite(subtotal) && subtotal >= freeThreshold) {
    return 0;
  }

  const normalizedName = String(governorateName || '').trim();
  const overrides = normalizeGovernorateShippingRates(settings?.governorate_shipping_rates);
  if (normalizedName && Object.prototype.hasOwnProperty.call(overrides, normalizedName)) {
    return overrides[normalizedName].shipping_fee;
  }

  const effective = getEffectiveGovernorates(settings);
  const matched = effective.find(g => g.name_ar === normalizedName) || effective[0];
  if (matched && Number.isFinite(matched.shipping_fee)) {
    return matched.shipping_fee;
  }

  const fallback = Number(settings?.shipping_fee);
  return Number.isFinite(fallback) && fallback >= 0 ? fallback : 60;
}
