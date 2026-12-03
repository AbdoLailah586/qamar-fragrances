import type { CartItem, Product, ProductVariant } from '../types';

export type DiscountInputMode = 'pct' | 'amount';

export interface ProductDiscountSummary {
  startingPrice: number;
  startingOriginalPrice: number | null;
  startingDiscountPct: number | null;
  maxDiscountPct: number;
  hasPartialVariantDiscounts: boolean;
}

/** Compute whole-number discount percentage (1-99) when originalPrice > sellingPrice. */
export function calcDiscountPercentage(
  originalPrice?: number | null,
  sellingPrice?: number | null
): number | null {
  const orig = Number(originalPrice);
  const curr = Number(sellingPrice);
  if (!Number.isFinite(orig) || !Number.isFinite(curr) || orig <= curr || curr <= 0) {
    return null;
  }
  const pct = Math.round(((orig - curr) / orig) * 100);
  if (pct <= 0) return orig - curr >= 1 ? 1 : null;
  return Math.min(99, pct);
}

/** Derive selling price (rounded whole EGP, >= 1) from an original price and a % or EGP discount. */
export function calcPriceFromDiscount(
  originalPrice: number,
  mode: DiscountInputMode,
  discountValue: number
): number {
  const orig = Number(originalPrice);
  const val = Number(discountValue);
  if (!Number.isFinite(orig) || orig <= 0) return 0;
  if (!Number.isFinite(val) || val <= 0) return Math.round(orig);

  if (mode === 'pct') {
    const clampedPct = Math.max(0, Math.min(99, val));
    return Math.max(1, Math.round(orig * (1 - clampedPct / 100)));
  }

  return Math.max(1, Math.round(orig - Math.max(0, val)));
}

/** Derive numeric discount value (either % or EGP) from original vs selling price. */
export function calcDiscountValue(
  originalPrice: number,
  sellingPrice: number,
  mode: DiscountInputMode
): number {
  const orig = Number(originalPrice);
  const curr = Number(sellingPrice);
  if (!Number.isFinite(orig) || !Number.isFinite(curr) || orig <= curr || curr <= 0) {
    return 0;
  }
  if (mode === 'pct') {
    return calcDiscountPercentage(orig, curr) ?? 0;
  }
  return Math.max(0, Math.round(orig - curr));
}

/** Cleanly normalize a variant's compareAtPrice so stale/non-discounted values are cleared. */
export function sanitizeVariantCompareAt(variant: ProductVariant): ProductVariant {
  const price = Number(variant.price || 0);
  const rawCompare = variant.compareAtPrice != null ? Number(variant.compareAtPrice) : null;
  const compareAtPrice =
    rawCompare != null && Number.isFinite(rawCompare) && rawCompare > price && price > 0
      ? rawCompare
      : null;
  return {
    ...variant,
    price,
    compareAtPrice
  };
}

/** Compute consistent discount metrics for both single-price and multi-size products. */
export function getProductDiscountSummary(product: Product): ProductDiscountSummary {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    const positive = variants.filter(v => Number(v?.price) > 0);
    const ordered = (positive.length ? positive : variants).slice().sort(
      (a, b) => Number(a.price || 0) - Number(b.price || 0)
    );
    const minVariant = ordered[0];
    const startingPrice = Number(minVariant?.price ?? product.price ?? 0);
    const rawMinCompare =
      minVariant?.compareAtPrice != null
        ? Number(minVariant.compareAtPrice)
        : variants.length === 1 && product.original_price
          ? Number(product.original_price)
          : null;
    const startingOriginalPrice =
      rawMinCompare != null && Number.isFinite(rawMinCompare) && rawMinCompare > startingPrice
        ? rawMinCompare
        : null;
    const startingDiscountPct = calcDiscountPercentage(startingOriginalPrice, startingPrice);

    const variantDiscounts = variants
      .map(v => calcDiscountPercentage(v.compareAtPrice, v.price) ?? 0)
      .filter(n => n > 0);
    const maxDiscountPct = Math.max(startingDiscountPct ?? 0, ...variantDiscounts);

    return {
      startingPrice,
      startingOriginalPrice,
      startingDiscountPct,
      maxDiscountPct,
      hasPartialVariantDiscounts: !startingDiscountPct && maxDiscountPct > 0
    };
  }

  const startingPrice = Number(product.price || 0);
  const rawOriginal = product.original_price != null ? Number(product.original_price) : null;
  const startingOriginalPrice =
    rawOriginal != null && Number.isFinite(rawOriginal) && rawOriginal > startingPrice
      ? rawOriginal
      : null;
  const startingDiscountPct = calcDiscountPercentage(startingOriginalPrice, startingPrice);

  return {
    startingPrice,
    startingOriginalPrice,
    startingDiscountPct,
    maxDiscountPct: startingDiscountPct ?? 0,
    hasPartialVariantDiscounts: false
  };
}

/** Normalize product price, original_price, discount_percentage, and variants before saving or updating state. */
export function normalizeProductPricing(product: Product): Product {
  const variants = Array.isArray(product.variants)
    ? product.variants.map(sanitizeVariantCompareAt)
    : [];

  if (variants.length > 0) {
    const positive = variants.filter(v => v.price > 0);
    const sorted = (positive.length ? positive : variants).slice().sort((a, b) => a.price - b.price);
    const minVariant = sorted[0];
    const startingPrice = Number(minVariant?.price ?? product.price ?? 0);
    const originalPrice =
      minVariant?.compareAtPrice && minVariant.compareAtPrice > startingPrice
        ? minVariant.compareAtPrice
        : undefined;
    const discountPct = calcDiscountPercentage(originalPrice, startingPrice) ?? undefined;
    return {
      ...product,
      variants,
      price: startingPrice,
      original_price: originalPrice,
      discount_percentage: discountPct
    };
  }

  const price = Number(product.price || 0);
  const rawOrig = product.original_price != null ? Number(product.original_price) : undefined;
  const originalPrice = rawOrig && Number.isFinite(rawOrig) && rawOrig > price && price > 0 ? rawOrig : undefined;
  const discountPct = calcDiscountPercentage(originalPrice, price) ?? undefined;
  return {
    ...product,
    variants: [],
    price,
    original_price: originalPrice,
    discount_percentage: discountPct
  };
}

/** Resolve original compare-at price for a cart line item when discounted. */
export function getCartItemCompareAtPrice(item: CartItem): number | null {
  const variants = Array.isArray(item.product?.variants) ? item.product.variants : [];
  if (variants.length > 0) {
    const matched =
      (item.variantId && variants.find(v => String(v.id || '') === String(item.variantId))) ||
      (item.selectedSize && variants.find(v => String(v.label || '') === String(item.selectedSize))) ||
      (variants.length === 1 ? variants[0] : null);
    const cmp = matched?.compareAtPrice != null ? Number(matched.compareAtPrice) : null;
    return cmp && Number.isFinite(cmp) && cmp > Number(item.unitPrice || 0) ? cmp : null;
  }
  const orig = item.product?.original_price != null ? Number(item.product.original_price) : null;
  return orig && Number.isFinite(orig) && orig > Number(item.unitPrice || 0) ? orig : null;
}

/** Parse numeric ml size when label represents 50ml or 100ml (supports Arabic/English spacing). */
export function parseHighlightVolumeMl(label?: string | null): 50 | 100 | null {
  const raw = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (/^50\s*(ml|مل|مللي|ملي)?$/.test(raw)) return 50;
  if (/^100\s*(ml|مل|مللي|ملي)?$/.test(raw)) return 100;
  return null;
}

/** Calm helper text highlighting maximum value on 50ml / 100ml sizes when present. */
export function getLargerSizesValueNote(variants: ProductVariant[]): string | null {
  let has50 = false;
  let has100 = false;
  for (const v of variants) {
    const ml = parseHighlightVolumeMl(v?.label);
    if (ml === 50) has50 = true;
    if (ml === 100) has100 = true;
  }
  if (has50 && has100) {
    return 'الأحجام الأكبر (50ml و 100ml) تمنحك توفير أقصى وأفضل قيمة للملّي.';
  }
  if (has100) {
    return 'حجم 100ml يمنحك توفير أقصى وأفضل قيمة للملّي.';
  }
  if (has50) {
    return 'حجم 50ml يمنحك توفير أقصى وأفضل قيمة للملّي.';
  }
  return null;
}
