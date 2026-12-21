import type {
  AppliedBundleOffer,
  AppliedBundleOfferFreeItem,
  BundleOffer,
  BundleProductScope,
  BundleSizeScope,
  CartItem,
  Product
} from '../types';

export interface BundleOfferProgress {
  offer: BundleOffer;
  eligibleUnits: number;
  groupSize: number;
  applications: number;
  missingUnits: number;
  discountApplied: number;
}

export interface BundleOfferEvaluation {
  activeOffers: BundleOffer[];
  appliedOffers: AppliedBundleOffer[];
  totalDiscount: number;
  progress: BundleOfferProgress[];
  /** Number of free units keyed by `${productId}::${selectedSize || ''}` */
  freeUnitCountByLine: Record<string, number>;
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function toEnglishDigits(input: string): string {
  return input.replace(/[٠-٩]/g, d => {
    const idx = ARABIC_DIGITS.indexOf(d);
    return idx >= 0 ? String(idx) : d;
  });
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Normalizes perfume/product size labels so "100ml", "100 ml", "100 مل", "100 مللي", "١٠٠مل"
 * all match accurately as "100ml".
 */
export function normalizeSizeToken(raw?: string | null): string {
  const cleaned = toEnglishDigits(String(raw || ''))
    .trim()
    .toLowerCase()
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const mlMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:ml|ملي|مللي|مل|م\.?ل\.?)$/);
  if (mlMatch) return `${mlMatch[1]}ml`;
  const gramMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:g|gm|gram|grams|جرام|جم)$/);
  if (gramMatch) return `${gramMatch[1]}g`;
  return cleaned;
}

export function buildCartLineKey(productId: string, selectedSize?: string | null): string {
  return `${String(productId || '').trim()}::${String(selectedSize || '').trim()}`;
}

export function getDefaultOfferTitle(buyQty: number, freeQty: number, sizeLabels?: string[]): string {
  const cleanSizes = Array.isArray(sizeLabels) ? sizeLabels.filter(Boolean) : [];
  const sizeSuffix = cleanSizes.length > 0 ? ` (${cleanSizes.join('، ')})` : '';
  return `عرض اشترِ ${buyQty} واحصل على ${freeQty} هدية${sizeSuffix}`;
}

/** Strict sanitizer for admin-submitted and database-loaded bundle offers. */
export function normalizeBundleOffers(raw: unknown): BundleOffer[] {
  if (!Array.isArray(raw)) return [];
  const out: BundleOffer[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < raw.length && out.length < 50; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;

    const rawBuy = Number(obj.buy_quantity);
    const rawFree = Number(obj.free_quantity);
    const buyQty = Number.isFinite(rawBuy) ? Math.max(1, Math.min(50, Math.floor(rawBuy))) : 2;
    const freeQty = Number.isFinite(rawFree) ? Math.max(1, Math.min(50, Math.floor(rawFree))) : 1;

    const productScope: BundleProductScope = obj.product_scope === 'specific' ? 'specific' : 'all';
    const sizeScope: BundleSizeScope = obj.size_scope === 'specific' ? 'specific' : 'all';

    const seenProducts = new Set<string>();
    const productIds: string[] = [];
    if (Array.isArray(obj.product_ids)) {
      for (const pid of obj.product_ids) {
        const clean = String(pid || '').trim().slice(0, 120);
        if (!clean || seenProducts.has(clean)) continue;
        seenProducts.add(clean);
        productIds.push(clean);
        if (productIds.length >= 500) break;
      }
    }

    const seenSizeTokens = new Set<string>();
    const sizeLabels: string[] = [];
    if (Array.isArray(obj.size_labels)) {
      for (const sl of obj.size_labels) {
        const clean = String(sl || '').trim().slice(0, 60);
        const token = normalizeSizeToken(clean);
        if (!clean || !token || seenSizeTokens.has(token)) continue;
        seenSizeTokens.add(token);
        sizeLabels.push(clean);
        if (sizeLabels.length >= 50) break;
      }
    }

    let id = String(obj.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    if (!id || id.length < 2 || usedIds.has(id)) {
      id = `offer_${i + 1}`;
      let suffix = 2;
      while (usedIds.has(id)) {
        id = `offer_${i + 1}_${suffix}`;
        suffix += 1;
      }
    }
    usedIds.add(id);

    const rawTitle = String(obj.title || '').trim().slice(0, 160);
    const title = rawTitle || getDefaultOfferTitle(buyQty, freeQty, sizeScope === 'specific' ? sizeLabels : undefined);
    const description = String(obj.description || '').trim().slice(0, 400);

    const rawMaxApps = obj.max_applications;
    const parsedMax = rawMaxApps !== null && rawMaxApps !== undefined && rawMaxApps !== '' ? Number(rawMaxApps) : NaN;
    const maxApplications = Number.isFinite(parsedMax) && parsedMax >= 1 ? Math.min(100, Math.floor(parsedMax)) : null;

    const createdAt = typeof obj.created_at === 'string' && obj.created_at.trim() ? obj.created_at.trim().slice(0, 40) : undefined;
    const updatedAt = typeof obj.updated_at === 'string' && obj.updated_at.trim() ? obj.updated_at.trim().slice(0, 40) : undefined;

    out.push({
      id,
      title,
      ...(description ? { description } : {}),
      enabled: Boolean(obj.enabled),
      buy_quantity: buyQty,
      free_quantity: freeQty,
      product_scope: productScope,
      product_ids: productScope === 'specific' ? productIds : [],
      size_scope: sizeScope,
      size_labels: sizeScope === 'specific' ? sizeLabels : [],
      max_applications: maxApplications,
      show_banner: obj.show_banner !== false,
      ...(createdAt ? { created_at: createdAt } : {}),
      ...(updatedAt ? { updated_at: updatedAt } : {})
    });
  }

  return out;
}

/** True only when an offer is turned on AND has a non-empty valid scope. */
export function isOfferEffectivelyActive(offer: BundleOffer): boolean {
  if (!offer || !offer.enabled) return false;
  if (!Number.isInteger(offer.buy_quantity) || offer.buy_quantity < 1) return false;
  if (!Number.isInteger(offer.free_quantity) || offer.free_quantity < 1) return false;
  if (offer.product_scope === 'specific' && offer.product_ids.length === 0) return false;
  if (offer.size_scope === 'specific' && offer.size_labels.length === 0) return false;
  return true;
}

export function getActiveBundleOffers(rawOffers: unknown): BundleOffer[] {
  return normalizeBundleOffers(rawOffers).filter(isOfferEffectivelyActive);
}

export function doesSizeMatchOffer(sizeLabel: string | undefined | null, offer: BundleOffer): boolean {
  if (offer.size_scope === 'all') return true;
  const target = normalizeSizeToken(sizeLabel);
  if (!target) return false;
  return offer.size_labels.some(lbl => normalizeSizeToken(lbl) === target);
}

export function doesProductIdMatchOffer(productId: string | undefined | null, offer: BundleOffer): boolean {
  if (offer.product_scope === 'all') return true;
  const cleanId = String(productId || '').trim();
  if (!cleanId) return false;
  return offer.product_ids.includes(cleanId);
}

export function doesItemMatchOffer(
  item: { product?: { id?: string } | null; selectedSize?: string | null },
  offer: BundleOffer
): boolean {
  return doesProductIdMatchOffer(item?.product?.id, offer) && doesSizeMatchOffer(item?.selectedSize, offer);
}

/** Returns all active offers applicable to a given product (checking its variants/sizes too). */
export function getMatchingOffersForProduct(
  product: Pick<Product, 'id' | 'variants' | 'size_options'> | null | undefined,
  activeOffers: BundleOffer[]
): BundleOffer[] {
  if (!product?.id || !activeOffers.length) return [];
  const sizes: string[] = [];
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    for (const v of product.variants) {
      if (v?.label) sizes.push(String(v.label));
    }
  } else if (Array.isArray(product.size_options) && product.size_options.length > 0) {
    for (const s of product.size_options) {
      if (s) sizes.push(String(s));
    }
  }
  return activeOffers.filter(offer => {
    if (!doesProductIdMatchOffer(product.id, offer)) return false;
    if (offer.size_scope === 'all') return true;
    return sizes.some(sz => doesSizeMatchOffer(sz, offer));
  });
}

/** Returns all active offers applicable to one specific product + size/variant selection. */
export function getMatchingOffersForVariant(
  productId: string | undefined | null,
  variantLabel: string | undefined | null,
  activeOffers: BundleOffer[]
): BundleOffer[] {
  if (!productId || !activeOffers.length) return [];
  return activeOffers.filter(
    offer => doesProductIdMatchOffer(productId, offer) && doesSizeMatchOffer(variantLabel, offer)
  );
}

function getArabicOrdinal(n: number): string {
  const map: Record<number, string> = {
    2: 'الثانية',
    3: 'الثالثة',
    4: 'الرابعة',
    5: 'الخامسة',
    6: 'السادسة',
    7: 'السابعة',
    8: 'الثامنة',
    9: 'التاسعة',
    10: 'العاشرة'
  };
  return map[n] || `رقم ${n}`;
}

export function getOfferBadgeText(offer: BundleOffer): string {
  if (offer.size_scope === 'specific' && offer.size_labels.length === 1) {
    return `عرض ${offer.buy_quantity}+${offer.free_quantity} (${offer.size_labels[0]})`;
  }
  return `عرض ${offer.buy_quantity}+${offer.free_quantity}`;
}

export function getOfferRuleExplanation(offer: BundleOffer): string {
  const total = offer.buy_quantity + offer.free_quantity;
  const scopePart =
    offer.product_scope === 'specific'
      ? `من الأصناف المختارة (${offer.product_ids.length} صنف)`
      : 'من كل الأصناف';
  const sizePart =
    offer.size_scope === 'specific'
      ? `حجم ${offer.size_labels.join(' أو ')}`
      : 'أي حجم';
  if (offer.free_quantity === 1) {
    return `اشترِ ${offer.buy_quantity} ${scopePart} (${sizePart}) واحصل على ${getArabicOrdinal(total)} مجاناً.`;
  }
  return `اشترِ ${offer.buy_quantity} ${scopePart} (${sizePart}) واحصل على ${offer.free_quantity} مجاناً.`;
}

/**
 * Customer-facing cart nudge copy without mentioning "cheapest" / "lowest price".
 * Examples (2+1 on 100ml):
 *   - 2 in cart (missing 1): "أضف الثالثة (100ml) للحصول عليها مجاناً!"
 *   - 1 in cart (missing 2): "أضف واحدة كمان (100ml) للحصول على الثالثة مجاناً!"
 */
export function getOfferProgressMessage(progress: BundleOfferProgress): string {
  const { offer, missingUnits } = progress;
  if (!offer || missingUnits <= 0) return '';
  const sizePart =
    offer.size_scope === 'specific' && offer.size_labels.length > 0
      ? ` (${offer.size_labels.join(' / ')})`
      : '';
  const groupSize = offer.buy_quantity + offer.free_quantity;
  if (offer.free_quantity === 1) {
    const ordinal = getArabicOrdinal(groupSize);
    if (missingUnits === 1) {
      return `أضف ${ordinal}${sizePart} للحصول عليها مجاناً!`;
    }
    if (missingUnits === 2) {
      return `أضف واحدة كمان${sizePart} للحصول على ${ordinal} مجاناً!`;
    }
    const extraNeeded = missingUnits - 1;
    const extraText = extraNeeded === 2 ? 'زجاجتين كمان' : `${extraNeeded} قطع كمان`;
    return `أضف ${extraText}${sizePart} للحصول على ${ordinal} مجاناً!`;
  }
  if (missingUnits === 1) {
    return `أضف قطعة كمان${sizePart} للحصول على ${offer.free_quantity} مجاناً!`;
  }
  return `أضف ${missingUnits} قطع كمان${sizePart} للحصول على ${offer.free_quantity} مجاناً!`;
}

export function getOfferShopLinkOptions(offer: BundleOffer): {
  category: string;
  search: string;
  filters: { size: string };
} {
  return {
    category: 'all',
    search: '',
    filters: {
      size: offer.size_scope === 'specific' && offer.size_labels.length === 1 ? offer.size_labels[0] : ''
    }
  };
}

interface ExpandedUnit {
  lineKey: string;
  productId: string;
  nameAr: string;
  selectedSize: string;
  unitPrice: number;
  consumed: boolean;
}

/**
 * Authoritative shared engine used on BOTH storefront (preview) and server (`createOrder`).
 * For each enabled offer in priority order:
 *   - Groups eligible unconsumed units into sets of (buy_quantity + free_quantity).
 *   - Always discounts the globally cheapest `applications * free_quantity` units
 *     so every free bottle is guaranteed equal to or lower in price than every paid bottle.
 *   - Consumes both the free units and the matching most-expensive paid units so
 *     multiple concurrent offers never double-discount the same bottle.
 */
export function evaluateBundleOffers(
  items: Array<Pick<CartItem, 'product' | 'quantity' | 'selectedSize' | 'unitPrice'>>,
  rawOffers: unknown
): BundleOfferEvaluation {
  const activeOffers = getActiveBundleOffers(rawOffers);
  if (!activeOffers.length || !Array.isArray(items) || items.length === 0) {
    return {
      activeOffers,
      appliedOffers: [],
      totalDiscount: 0,
      progress: [],
      freeUnitCountByLine: {}
    };
  }

  const units: ExpandedUnit[] = [];
  for (const item of items) {
    const productId = String(item?.product?.id || '').trim();
    const qty = Math.floor(Number(item?.quantity || 0));
    const unitPrice = roundMoney(Number(item?.unitPrice ?? item?.product?.price ?? 0));
    if (!productId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      continue;
    }
    const selectedSize = String(item?.selectedSize || '').trim();
    const lineKey = buildCartLineKey(productId, selectedSize);
    const nameAr = String(item?.product?.name_ar || 'منتج').trim();
    for (let k = 0; k < qty; k += 1) {
      units.push({
        lineKey,
        productId,
        nameAr,
        selectedSize,
        unitPrice,
        consumed: false
      });
    }
  }

  const appliedOffers: AppliedBundleOffer[] = [];
  const progress: BundleOfferProgress[] = [];
  const freeUnitCountByLine: Record<string, number> = {};
  let totalDiscount = 0;

  for (const offer of activeOffers) {
    const eligible = units.filter(
      u => !u.consumed && doesProductIdMatchOffer(u.productId, offer) && doesSizeMatchOffer(u.selectedSize, offer)
    );
    if (eligible.length === 0) continue;

    const groupSize = offer.buy_quantity + offer.free_quantity;
    const rawApplications = Math.floor(eligible.length / groupSize);
    const applications =
      offer.max_applications != null
        ? Math.min(rawApplications, offer.max_applications)
        : rawApplications;

    let offerDiscount = 0;

    if (applications > 0) {
      const sortedAsc = eligible.slice().sort((a, b) => a.unitPrice - b.unitPrice);
      const freeUnitsCount = applications * offer.free_quantity;
      const paidUnitsCount = applications * offer.buy_quantity;

      const freeUnits = sortedAsc.slice(0, freeUnitsCount);
      const paidUnits = sortedAsc.slice(sortedAsc.length - paidUnitsCount);

      const freeAgg = new Map<string, AppliedBundleOfferFreeItem>();
      for (const fu of freeUnits) {
        fu.consumed = true;
        offerDiscount += fu.unitPrice;
        freeUnitCountByLine[fu.lineKey] = (freeUnitCountByLine[fu.lineKey] || 0) + 1;
        const aggKey = `${fu.productId}::${fu.selectedSize}::${fu.unitPrice}`;
        const prev = freeAgg.get(aggKey);
        if (prev) {
          prev.quantity += 1;
        } else {
          freeAgg.set(aggKey, {
            product_id: fu.productId,
            name_ar: fu.nameAr,
            selected_size: fu.selectedSize,
            unit_price: fu.unitPrice,
            quantity: 1
          });
        }
      }
      for (const pu of paidUnits) {
        pu.consumed = true;
      }

      offerDiscount = roundMoney(offerDiscount);
      totalDiscount = roundMoney(totalDiscount + offerDiscount);

      appliedOffers.push({
        offer_id: offer.id,
        title: offer.title,
        buy_quantity: offer.buy_quantity,
        free_quantity: offer.free_quantity,
        group_size: groupSize,
        applications,
        free_units_count: freeUnitsCount,
        discount_amount: offerDiscount,
        free_items: Array.from(freeAgg.values())
      });
    }

    const canApplyAgain = offer.max_applications == null || applications < offer.max_applications;
    if (canApplyAgain) {
      const remainingEligible = eligible.filter(u => !u.consumed).length;
      const remainder = remainingEligible % groupSize;
      const missingUnits =
        applications === 0
          ? Math.max(0, groupSize - remainingEligible)
          : remainder > 0
            ? groupSize - remainder
            : 0;

      if (missingUnits > 0 || applications > 0) {
        progress.push({
          offer,
          eligibleUnits: eligible.length,
          groupSize,
          applications,
          missingUnits,
          discountApplied: offerDiscount
        });
      }
    } else if (applications > 0) {
      progress.push({
        offer,
        eligibleUnits: eligible.length,
        groupSize,
        applications,
        missingUnits: 0,
        discountApplied: offerDiscount
      });
    }
  }

  return {
    activeOffers,
    appliedOffers,
    totalDiscount,
    progress,
    freeUnitCountByLine
  };
}
