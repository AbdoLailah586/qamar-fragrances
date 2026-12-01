export interface GovernorateRate {
  name_ar: string;
  name_en: string;
  shipping_fee: number;
  eta_days: string;
  is_custom?: boolean;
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

export type ShippingCityMatchType = 'manual' | 'equals' | 'not_equals';

export interface ShippingConditionRuleEntry {
  id: string;
  governorate: string;
  match_type: ShippingCityMatchType;
  zone_name?: string;
  city_keywords: string;
  shipping_fee: number;
  eta_days?: string;
  label?: string;
  is_active: boolean;
}

export interface ResolvedShippingDetails {
  shippingFee: number;
  etaDays: string;
  matchedRule: ShippingConditionRuleEntry | null;
  availableZones: ShippingConditionRuleEntry[];
  hasCityRulesForGovernorate: boolean;
  cityMissingForRules: boolean;
  isFreeShippingByThreshold: boolean;
}

/**
 * Normalizes Arabic/English governorate or city text for reliable case- and spelling-tolerant comparisons
 * (alef variants, teh marbuta / heh, alef maksura / yeh, diacritics, and whitespace).
 */
export function normalizeLocationMatchText(text: unknown): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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
 * Normalizes admin-added custom governorates/delivery zones, preventing duplicates with built-in rows.
 */
export function normalizeCustomGovernorates(raw: unknown): GovernorateRate[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(egyptianGovernorates.map(g => normalizeLocationMatchText(g.name_ar)));
  const out: GovernorateRate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const nameAr = String(obj.name_ar || '').trim().slice(0, 80);
    if (!nameAr) continue;
    const norm = normalizeLocationMatchText(nameAr);
    if (!norm || seen.has(norm)) continue;
    const fee = Number(obj.shipping_fee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 100000) continue;
    seen.add(norm);
    out.push({
      name_ar: nameAr,
      name_en: String(obj.name_en || '').trim().slice(0, 80) || nameAr,
      shipping_fee: Math.round(fee * 100) / 100,
      eta_days: String(obj.eta_days || '').trim().slice(0, 40) || '2-4 أيام',
      is_custom: true,
    });
    if (out.length >= 100) break;
  }
  return out;
}

/**
 * Normalizes manual zone options or city shipping rules attached to governorates.
 */
export function normalizeShippingConditionRules(raw: unknown): ShippingConditionRuleEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ShippingConditionRuleEntry[] = [];
  const usedIds = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const governorate = String(obj.governorate || '').trim().slice(0, 80);
    const zoneName = typeof obj.zone_name === 'string' ? obj.zone_name.trim().slice(0, 100) : '';
    const cityKeywords = String(obj.city_keywords || zoneName || '').trim().slice(0, 160);
    const rawType = obj.match_type;
    const matchType: ShippingCityMatchType =
      rawType === 'not_equals' ? 'not_equals' : rawType === 'equals' ? 'equals' : 'manual';
    const fee = Number(obj.shipping_fee);
    if (!governorate || (!cityKeywords && !zoneName) || !Number.isFinite(fee) || fee < 0 || fee > 100000) continue;
    let id = String(obj.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (!id || usedIds.has(id)) id = `rule_${i + 1}`;
    usedIds.add(id);
    const etaDays = typeof obj.eta_days === 'string' ? obj.eta_days.trim().slice(0, 40) : '';
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 100) : '';
    out.push({
      id,
      governorate,
      match_type: matchType,
      ...(zoneName ? { zone_name: zoneName } : {}),
      city_keywords: cityKeywords || zoneName,
      shipping_fee: Math.round(fee * 100) / 100,
      ...(etaDays ? { eta_days: etaDays } : {}),
      ...(label ? { label } : {}),
      is_active: obj.is_active !== false,
    });
    if (out.length >= 200) break;
  }
  return out;
}

/**
 * Returns the 27 canonical Egyptian governorates plus any custom governorates added by admin,
 * merged with live per-governorate shipping fee & ETA overrides.
 */
export function getEffectiveGovernorates(
  settings?: {
    governorate_shipping_rates?: Record<string, { shipping_fee?: number; eta_days?: string }>;
    custom_governorates?: Array<{ name_ar?: string; name_en?: string; shipping_fee?: number; eta_days?: string }>;
  } | null
): GovernorateRate[] {
  const overrides = normalizeGovernorateShippingRates(settings?.governorate_shipping_rates);
  const customRows = normalizeCustomGovernorates(settings?.custom_governorates);
  return [...egyptianGovernorates, ...customRows].map(gov => {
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
 * Returns suggested distinct city labels configured via shipping rules for a governorate.
 */
export function getGovernorateCitySuggestions(
  governorateName: string,
  settings?: { governorate_shipping_rules?: ShippingConditionRuleEntry[] } | null
): string[] {
  const normGov = normalizeLocationMatchText(governorateName);
  const rules = normalizeShippingConditionRules(settings?.governorate_shipping_rules).filter(
    r => r.is_active && normalizeLocationMatchText(r.governorate) === normGov
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rules) {
    for (const part of String(r.city_keywords || '').split(/[,،/|]+/)) {
      const clean = part.trim();
      const norm = normalizeLocationMatchText(clean);
      if (clean && norm && !seen.has(norm)) {
        seen.add(norm);
        out.push(clean);
      }
    }
  }
  return out;
}

/**
 * Returns active manually selectable sub-zones configured for a given governorate.
 */
export function getManualZonesForGovernorate(
  governorateName: string,
  settings?: { governorate_shipping_rules?: ShippingConditionRuleEntry[] } | null
): ShippingConditionRuleEntry[] {
  const normGov = normalizeLocationMatchText(governorateName);
  return normalizeShippingConditionRules(settings?.governorate_shipping_rules).filter(
    r => r.is_active && normalizeLocationMatchText(r.governorate) === normGov
  );
}

/**
 * Resolves shipping price manually from the customer's explicit governorate and explicit sub-zone selection.
 * Never overrides pricing via GPS text or implicit free-text negative rules.
 */
export function resolveShippingDetails(
  governorateName: string,
  subtotal: number,
  settings?: {
    shipping_fee?: number;
    free_shipping_threshold?: number;
    governorate_shipping_rates?: Record<string, { shipping_fee?: number; eta_days?: string }>;
    custom_governorates?: Array<{ name_ar?: string; name_en?: string; shipping_fee?: number; eta_days?: string }>;
    governorate_shipping_rules?: ShippingConditionRuleEntry[];
  } | null,
  selectedZoneIdOrName = ''
): ResolvedShippingDetails {
  const effective = getEffectiveGovernorates(settings);
  const normalizedName = String(governorateName || '').trim();
  if (!normalizedName) {
    return {
      shippingFee: 0,
      etaDays: '',
      matchedRule: null,
      availableZones: [],
      hasCityRulesForGovernorate: false,
      cityMissingForRules: false,
      isFreeShippingByThreshold: false,
    };
  }
  const normGov = normalizeLocationMatchText(normalizedName);
  const selNorm = normalizeLocationMatchText(selectedZoneIdOrName);

  const overrides = normalizeGovernorateShippingRates(settings?.governorate_shipping_rates);
  const matchedGov =
    effective.find(g => g.name_ar === normalizedName) ||
    effective.find(g => normalizeLocationMatchText(g.name_ar) === normGov) ||
    effective[0];

  const fallback = Number(settings?.shipping_fee);
  const baseFee = Object.prototype.hasOwnProperty.call(overrides, normalizedName)
    ? overrides[normalizedName].shipping_fee
    : matchedGov && Number.isFinite(matchedGov.shipping_fee)
      ? matchedGov.shipping_fee
      : Number.isFinite(fallback) && fallback >= 0
        ? fallback
        : 60;
  const baseEta = matchedGov?.eta_days || '2-4 أيام';

  const availableZones = getManualZonesForGovernorate(normalizedName, settings);
  const hasCityRulesForGovernorate = availableZones.length > 0;

  let matchedRule: ShippingConditionRuleEntry | null = null;
  if (selectedZoneIdOrName && availableZones.length > 0) {
    matchedRule =
      availableZones.find(z => z.id === selectedZoneIdOrName) ||
      availableZones.find(
        z =>
          normalizeLocationMatchText(z.zone_name || z.label || z.city_keywords) === selNorm
      ) ||
      null;
  }

  const cityMissingForRules = hasCityRulesForGovernorate && !matchedRule;

  const rawThreshold = Number(settings?.free_shipping_threshold);
  const freeThreshold = Number.isFinite(rawThreshold) && rawThreshold > 0 ? rawThreshold : 1500;
  const isFreeShippingByThreshold = Number.isFinite(subtotal) && subtotal >= freeThreshold;

  const feeBeforeThreshold = matchedRule ? matchedRule.shipping_fee : baseFee;
  const etaDays = (matchedRule?.eta_days && matchedRule.eta_days.trim()) || baseEta;

  return {
    shippingFee: isFreeShippingByThreshold ? 0 : feeBeforeThreshold,
    etaDays,
    matchedRule,
    availableZones,
    hasCityRulesForGovernorate,
    cityMissingForRules,
    isFreeShippingByThreshold,
  };
}

/**
 * Resolves exact customer shipping fee for a selected governorate, optional city, and cart subtotal.
 */
export function resolveShippingFeeForGovernorate(
  governorateName: string,
  subtotal: number,
  settings?: {
    shipping_fee?: number;
    free_shipping_threshold?: number;
    governorate_shipping_rates?: Record<string, { shipping_fee?: number; eta_days?: string }>;
    custom_governorates?: Array<{ name_ar?: string; name_en?: string; shipping_fee?: number; eta_days?: string }>;
    governorate_shipping_rules?: ShippingConditionRuleEntry[];
  } | null,
  cityName = ''
): number {
  return resolveShippingDetails(governorateName, subtotal, settings, cityName).shippingFee;
}
