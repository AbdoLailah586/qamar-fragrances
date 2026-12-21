import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ChevronRight, ChevronLeft, Plus, Minus, ShoppingCart, Star, Heart, Share2, Check, Maximize2, Gift } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';
import { neonDb } from '../services/neonDb';
import { formatEGP, toArabicDigits } from '../utils/arabicNumbers';
import {
  calcDiscountPercentage,
  getLargerSizesValueNote,
  parseHighlightVolumeMl
} from '../utils/pricing';
import {
  getActiveBundleOffers,
  getMatchingOffersForVariant,
  getOfferRuleExplanation,
  getOfferShopLinkOptions
} from '../utils/bundleOffers';
import { applyPageSeo, buildProductJsonLd } from '../utils/seo';
import { buildArabicTransliterationHint, buildRichProductSeoDescription } from '../utils/seoText.js';
import { buildProductAdUrl } from '../utils/adLinks';
import { ProductCard } from '../components/ProductCard';
import { WatermarkOverlay } from '../components/WatermarkOverlay';
import { ProductImageLightbox } from '../components/ProductImageLightbox';
import { handleProductImageError } from '../utils/imageFallback';
import type { FragranceNotesEntry } from '../types';

export const ProductDetails: React.FC = () => {
  const {
    products,
    selectedProduct,
    settings,
    addToCart,
    buyNow,
    navigate,
    goBackToShop,
    isInWishlist,
    toggleWishlist,
    setIsProductStickyBarVisible,
    sessionId
  } = useStore();
  const { user } = useAuth();

  const product = selectedProduct || products[0] || null;

  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState('50% 50%');
  const [isZooming, setIsZooming] = useState(false);
  const galleryTouchStartX = useRef<number | null>(null);
  const gallerySwipedRef = useRef(false);
  const [selectedVariantIdx, setSelectedVariantIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [activeTab, setActiveTab] = useState<'desc' | 'reviews'>('desc');
  const [showSticky, setShowSticky] = useState(false);
  const [reviews, setReviews] = useState<any[]>([]);
  const [notesEntry, setNotesEntry] = useState<FragranceNotesEntry | null>(null);
  const [revName, setRevName] = useState('');
  const [revComment, setRevComment] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revMsg, setRevMsg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setActiveImgIdx(0);
    setIsLightboxOpen(false);
    let initialVariantIdx = 0;
    if (product && typeof window !== 'undefined') {
      const urlSize = new URLSearchParams(window.location.search).get('size')?.trim().toLowerCase();
      if (urlSize && Array.isArray(product.variants)) {
        const matchedIdx = product.variants.findIndex(v => String(v?.label || '').trim().toLowerCase() === urlSize);
        if (matchedIdx >= 0) initialVariantIdx = matchedIdx;
      }
    }
    setSelectedVariantIdx(initialVariantIdx);
    setQty(1);
    setRevMsg('');
    if (!product) return;
    neonDb.getProductReviews(product.id, sessionId).then(setReviews).catch(() => setReviews([]));
    neonDb.getFragranceNotes().then(all => {
      setNotesEntry(all.find(n => n.product_id === product.id) || null);
    }).catch(() => {});
  }, [product?.id]);

  useEffect(() => {
    const onScroll = () => setShowSticky(window.scrollY > 420);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setIsProductStickyBarVisible(showSticky);
    return () => setIsProductStickyBarVisible(false);
  }, [showSticky, setIsProductStickyBarVisible]);

  useEffect(() => {
    if (!product || typeof window === 'undefined') return;
    const origin = window.location.origin;
    const urlSize = new URLSearchParams(window.location.search).get('size')?.trim();
    const matchedVariant =
      urlSize && Array.isArray(product.variants)
        ? product.variants[selectedVariantIdx] || null
        : null;
    const storeName = settings.store_name_ar || 'قمر للعطور';
    const desc = buildRichProductSeoDescription(
      product,
      notesEntry,
      storeName
    );
    const titleHint = buildArabicTransliterationHint(product);
    const hasArabicName = /[\u0600-\u06FF]/.test(String(product.name_ar || ''));
    applyPageSeo({
      title: `${product.name_ar}${!hasArabicName && titleHint ? ` (${titleHint})` : ''} | ${storeName}`,
      description: desc.slice(0, 160),
      path: `/ar/product/all/${encodeURIComponent(product.handle)}`,
      image: product.images?.[0],
      type: 'product',
      productMeta: {
        id: product.id,
        brand: product.brand || 'Qamar Fragrances',
        availability: product.in_stock === false ? 'out of stock' : 'in stock',
        priceAmount: Number(matchedVariant?.price ?? product.price ?? 0),
        priceCurrency: 'EGP'
      },
      jsonLd: buildProductJsonLd(origin, product, settings, reviews, matchedVariant, notesEntry)
    });
  }, [product, settings, reviews, selectedVariantIdx, notesEntry]);

  const related = useMemo(() => {
    if (!product) return [];
    return products
      .filter(p => p.id !== product.id && p.is_active !== false && p.category === product.category)
      .slice(0, 4);
  }, [products, product]);

  if (!product) {
    return (
      <div className="max-w-[1320px] mx-auto px-4 py-20 text-center text-gray-500">
        جاري تحميل تفاصيل المنتج...
      </div>
    );
  }

  const variants = product.variants || [];
  const isNonPerfume =
    variants.length === 0 ||
    product.specs?.product_kind === 'single' ||
    product.gender === 'home';
  const activeVariant = variants[selectedVariantIdx] || variants[0] || null;
  const activePrice = Number(activeVariant?.price ?? product.price);
  const rawCompareAt = activeVariant
    ? (activeVariant.compareAtPrice != null
        ? Number(activeVariant.compareAtPrice)
        : variants.length === 1 && product.original_price
          ? Number(product.original_price)
          : null)
    : product.original_price != null
      ? Number(product.original_price)
      : null;
  const activeCompareAtPrice =
    rawCompareAt != null && Number.isFinite(rawCompareAt) && rawCompareAt > activePrice
      ? rawCompareAt
      : null;
  const activeDiscountPct = calcDiscountPercentage(activeCompareAtPrice, activePrice);
  const largerSizesNote = getLargerSizesValueNote(variants);
  const has100MlOption = variants.some(v => parseHighlightVolumeMl(v.label) === 100);
  const activeBundleOffers = getActiveBundleOffers(settings?.bundle_offers);
  const activeVariantOffers = getMatchingOffersForVariant(
    product.id,
    activeVariant?.label || product.size_options?.[0] || '',
    activeBundleOffers
  );
  const arabicHint = buildArabicTransliterationHint(product);
  const richDescription = buildRichProductSeoDescription(product, notesEntry, settings.store_name_ar || 'قمر للعطور');
  const images = product.images?.length ? product.images : ['/qamar-images/626c06f2fe557fd9.webp'];
  const fav = isInWishlist(product.id);

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await neonDb.submitProductReview({
      product_id: product.id,
      product_name_ar: product.name_ar,
      author_name: revName || user?.name || 'عميل قمر',
      comment: revComment,
      rating: revRating,
      session_id: sessionId
    });
    if (res.success) {
      setRevMsg('تم إرسال تقييمك للمراجعة بنجاح!');
      setRevComment('');
      if (res.review) setReviews(prev => [res.review, ...prev]);
    } else {
      setRevMsg(res.error || 'تعذر إرسال التقييم.');
    }
  };

  return (
    <main className="max-w-[1320px] mx-auto px-4 md:px-8 py-5 md:py-6 pb-36 md:pb-24">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-sm text-gray-500 mb-6">
        <button type="button" onClick={goBackToShop} className="hover:text-[#fe9931] flex items-center gap-1">
          <ChevronRight className="w-4 h-4" />
          <span>متجر</span>
        </button>
      </div>

      {/* Main 2-column Product Showcase */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 md:gap-12 items-start">
        {/* Image Gallery with silky cross-fade, uncropped view & click-to-enlarge lightbox */}
        <div className="lg:col-span-5 space-y-3">
          <div
            onMouseEnter={() => setIsZooming(true)}
            onMouseLeave={() => { setIsZooming(false); setZoomOrigin('50% 50%'); }}
            onMouseMove={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = ((e.clientX - rect.left) / rect.width) * 100;
              const y = ((e.clientY - rect.top) / rect.height) * 100;
              setZoomOrigin(`${x.toFixed(1)}% ${y.toFixed(1)}%`);
            }}
            onTouchStart={e => {
              gallerySwipedRef.current = false;
              if (e.touches.length === 1) {
                galleryTouchStartX.current = e.touches[0].clientX;
              }
            }}
            onTouchEnd={e => {
              if (galleryTouchStartX.current === null || images.length <= 1) return;
              const dx = e.changedTouches[0].clientX - galleryTouchStartX.current;
              galleryTouchStartX.current = null;
              if (Math.abs(dx) > 45) {
                gallerySwipedRef.current = true;
                if (dx > 0) setActiveImgIdx(i => (i + 1) % images.length);
                else setActiveImgIdx(i => (i - 1 + images.length) % images.length);
              }
            }}
            className="relative aspect-square rounded-2xl overflow-hidden bg-[#f8f9fa] border border-gray-100 cursor-zoom-in group"
          >
            {images.map((img, idx) => (
              <div
                key={`${product.id}-slide-${idx}`}
                onClick={() => {
                  if (gallerySwipedRef.current) {
                    gallerySwipedRef.current = false;
                    return;
                  }
                  setIsLightboxOpen(true);
                }}
                className={`qamar-gallery-slide absolute inset-0 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  activeImgIdx === idx
                    ? 'opacity-100 scale-100 translate-x-0 z-[1]'
                    : idx < activeImgIdx
                      ? 'opacity-0 scale-[0.96] -translate-x-5 pointer-events-none z-0'
                      : 'opacity-0 scale-[0.96] translate-x-5 pointer-events-none z-0'
                }`}
              >
                <img
                  src={img}
                  alt={
                    activeImgIdx === idx
                      ? `${product.name_ar}${product.name_en && product.name_en !== product.name_ar ? ` — ${product.name_en}` : ''}${product.brand ? ` — ${product.brand}` : ''} | قمر للعطور Qamar Fragrances`
                      : `${product.name_ar}${product.name_en && product.name_en !== product.name_ar ? ` ${product.name_en}` : ''} — صورة ${idx + 1} | قمر للعطور Qamar Fragrances`
                  }
                  loading={idx === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  onError={handleProductImageError}
                  style={{
                    transformOrigin: zoomOrigin,
                    transform: activeImgIdx === idx && isZooming ? 'scale(1.42)' : 'scale(1)'
                  }}
                  className="w-full h-full object-contain will-change-transform transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                />
              </div>
            ))}
            <WatermarkOverlay />
            <button
              type="button"
              data-testid="open-image-lightbox-btn"
              onClick={e => { e.stopPropagation(); setIsLightboxOpen(true); }}
              className="absolute bottom-3 left-3 px-3 py-1.5 rounded-full bg-white/90 hover:bg-white backdrop-blur-sm text-[11px] font-bold text-[#4f4335] shadow-sm z-10 inline-flex items-center gap-1.5 transition"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[#fe9931]" />
              <span>اضغط لعرض الصورة كاملة</span>
            </button>
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); setActiveImgIdx(i => (i - 1 + images.length) % images.length); }}
                  aria-label="الصورة السابقة"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 shadow flex items-center justify-center text-[#252a31] hover:text-[#fe9931] hover:scale-110 active:scale-95 md:opacity-0 md:group-hover:opacity-100 transition-all duration-300 z-10"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); setActiveImgIdx(i => (i + 1) % images.length); }}
                  aria-label="الصورة التالية"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 shadow flex items-center justify-center text-[#252a31] hover:text-[#fe9931] hover:scale-110 active:scale-95 md:opacity-0 md:group-hover:opacity-100 transition-all duration-300 z-10"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {images.length > 1 && (
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
              {images.map((src, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveImgIdx(idx)}
                  onMouseEnter={() => setActiveImgIdx(idx)}
                  className={`w-16 h-16 rounded-xl overflow-hidden border-2 bg-[#f8f9fa] shrink-0 transition-all duration-300 ${
                    activeImgIdx === idx ? 'border-[#fe9931] scale-105 shadow-xs' : 'border-gray-200 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={src} alt="" onError={handleProductImageError} className="w-full h-full object-contain" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Purchase Controls (Left in RTL) */}
        <div className="lg:col-span-7 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="text-xs font-bold text-[#fe9931] uppercase tracking-wide">{product.brand}</span>
              <h1 className="text-2xl md:text-3xl font-bold text-[#252a31] mt-1 leading-snug">
                {product.name_ar}
              </h1>
              {arabicHint && (
                <p className="text-xs text-gray-500 mt-1">
                  عطر {arabicHint}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="btn-copy-product-link"
                onClick={async () => {
                  const link = buildProductAdUrl({ handle: product.handle });
                  try { await navigator.clipboard.writeText(link); } catch {}
                  setCopiedLink(true);
                  window.setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="p-2.5 rounded-full border border-gray-200 text-gray-500 hover:border-[#fe9931] hover:text-[#fe9931] transition shrink-0 flex items-center gap-1"
                title="نسخ رابط المنتج المشفّر للمشاركة أو الإعلانات"
                aria-label="نسخ رابط المنتج"
              >
                {copiedLink ? <Check className="w-5 h-5 text-green-600" /> : <Share2 className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={() => toggleWishlist(product.id)}
                className={`p-2.5 rounded-full border transition shrink-0 ${
                  fav ? 'border-[#fe9931] text-[#fe9931] bg-[#fe9931]/10' : 'border-gray-200 text-gray-500 hover:border-[#fe9931]'
                }`}
                aria-label="إضافة للمفضلة"
              >
                <Heart className={`w-5 h-5 ${fav ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          {/* Size Variant Pills ("الحجم") */}
          {variants.length > 1 && (
            <div>
              <p className="text-sm font-bold text-[#252a31] mb-2.5">الحجم</p>
              <div className="flex flex-wrap gap-2.5">
                {variants.map((v, idx) => {
                  const selected = idx === selectedVariantIdx;
                  const vDisc = calcDiscountPercentage(v.compareAtPrice, v.price);
                  const volMl = parseHighlightVolumeMl(v.label);
                  const varOffers = getMatchingOffersForVariant(product.id, v.label, activeBundleOffers);
                  const valueTag =
                    !vDisc && volMl === 100
                      ? 'توفير أقصى'
                      : !vDisc && volMl === 50
                        ? (has100MlOption ? 'توفير' : 'توفير أقصى')
                        : null;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantIdx(idx)}
                      className={`px-4 py-2 rounded-full text-sm font-semibold border transition inline-flex items-center gap-1.5 ${
                        selected
                          ? 'border-[#fe9931] text-[#fe9931] bg-[#fe9931]/5'
                          : 'border-gray-300 text-[#252a31] hover:border-gray-400'
                      }`}
                    >
                      <span>{v.label}</span>
                      {varOffers.length > 0 && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          {varOffers[0].buy_quantity}+{varOffers[0].free_quantity} هدية
                        </span>
                      )}
                      {vDisc ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-50 text-[#b45309]">
                          -{toArabicDigits(vDisc)}٪
                        </span>
                      ) : valueTag ? (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-50/90 text-[#92400e]">
                          {valueTag}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {largerSizesNote && (
                <p
                  data-testid="larger-sizes-value-note"
                  className="mt-2.5 text-xs text-[#6b5d4d] flex items-center gap-1.5"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#fe9931] shrink-0" />
                  <span>{largerSizesNote}</span>
                </p>
              )}
            </div>
          )}

          {/* Price */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-2xl md:text-[28px] font-extrabold text-[#252a31]">
              {formatEGP(activePrice)}
            </span>
            {activeCompareAtPrice && (
              <>
                <span className="text-base md:text-lg text-gray-400 line-through font-medium">
                  {formatEGP(activeCompareAtPrice)}
                </span>
                {activeDiscountPct && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-[#fe9931]/30 text-[#b45309] text-xs font-bold">
                    خصم {toArabicDigits(activeDiscountPct)}٪ · توفير {formatEGP(activeCompareAtPrice - activePrice)}
                  </span>
                )}
              </>
            )}
          </div>

          {activeVariantOffers.length > 0 && (
            <div data-testid="product-offer-callout" className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
              {activeVariantOffers.map(offer => (
                <div key={offer.id} className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
                      <Gift className="w-4 h-4" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs sm:text-sm font-extrabold text-emerald-900">{offer.title}</p>
                      <p className="text-[11px] sm:text-xs text-emerald-800">
                        {offer.description || getOfferRuleExplanation(offer)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('shop', getOfferShopLinkOptions(offer))}
                    className="px-3.5 py-1.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold shrink-0 transition"
                  >
                    تصفح أصناف العرض
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Stepper + Add to Cart + Buy Now */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div className="inline-flex items-center border border-gray-300 rounded-full h-12 px-2">
              <button
                type="button"
                onClick={() => setQty(q => Math.max(1, q - 1))}
                className="w-8 h-8 flex items-center justify-center text-gray-600 hover:text-[#fe9931]"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-10 text-center font-bold text-sm text-[#252a31]">{qty}</span>
              <button
                type="button"
                onClick={() => setQty(q => q + 1)}
                className="w-8 h-8 flex items-center justify-center text-gray-600 hover:text-[#fe9931]"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={!product.in_stock}
              onClick={() => addToCart(product, qty, activeVariant)}
              className="flex-1 min-w-[180px] h-12 px-6 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>أضف إلى السلَّة</span>
            </button>

            <button
              type="button"
              disabled={!product.in_stock}
              onClick={() => buyNow(product, qty, activeVariant)}
              className="flex-1 min-w-[160px] h-12 px-6 rounded-full border border-[#fe9931] text-[#fe9931] hover:bg-[#fe9931]/5 font-bold text-sm transition disabled:opacity-50"
            >
              اشتري الآن
            </button>
          </div>
        </div>
      </div>

      {/* Description & Reviews Card ("وصف المنتج") */}
      <section className="mt-10 border border-gray-200 rounded-2xl bg-white overflow-hidden">
        <div className="border-b border-gray-200 px-6 flex items-center gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('desc')}
            className={`py-4 text-sm font-bold border-b-2 transition ${
              activeTab === 'desc' ? 'border-[#fe9931] text-[#fe9931]' : 'border-transparent text-gray-500'
            }`}
          >
            وصف المنتج
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reviews')}
            className={`py-4 text-sm font-bold border-b-2 transition ${
              activeTab === 'reviews' ? 'border-[#fe9931] text-[#fe9931]' : 'border-transparent text-gray-500'
            }`}
          >
            تقييمات العملاء ({reviews.length})
          </button>
        </div>

        <div className="p-6 text-sm text-[#4f4335] leading-relaxed space-y-4">
          {activeTab === 'desc' ? (
            <>
              <h3 className="font-bold text-base text-[#252a31]">{product.name_ar}</h3>
              <p>{richDescription}</p>
              {variants.length > 0 && (
                <div>
                  <p className="font-bold text-[#252a31] mb-1">الأحجام المتاحة:</p>
                  <div className="flex flex-wrap gap-2">
                    {variants.map(v => (
                      <span key={v.id} className="px-3 py-1 rounded-full bg-gray-100 text-xs font-medium inline-flex items-center gap-1.5">
                        <span>{v.label} — {formatEGP(v.price)}</span>
                        {v.compareAtPrice && v.compareAtPrice > v.price && (
                          <span className="text-[11px] text-gray-400 line-through">{formatEGP(v.compareAtPrice)}</span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {notesEntry && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-gray-100">
                  <div className="p-3 rounded-xl bg-amber-50/60">
                    <span className="text-xs font-bold text-[#fe9931]">افتتاحية العطر</span>
                    <p className="mt-1 font-medium">{notesEntry.top_notes}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/60">
                    <span className="text-xs font-bold text-[#fe9931]">قلب العطر</span>
                    <p className="mt-1 font-medium">{notesEntry.heart_notes}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/60">
                    <span className="text-xs font-bold text-[#fe9931]">قاعدة العطر</span>
                    <p className="mt-1 font-medium">{notesEntry.base_notes}</p>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-6">
              <form onSubmit={submitReview} className="space-y-3 bg-gray-50 p-4 rounded-xl">
                <p className="font-bold text-[#252a31]">أضف تقييمك</p>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map(s => (
                    <button key={s} type="button" onClick={() => setRevRating(s)}>
                      <Star className={`w-5 h-5 ${s <= revRating ? 'text-[#fe9931] fill-[#fe9931]' : 'text-gray-300'}`} />
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={revName}
                    onChange={e => setRevName(e.target.value)}
                    placeholder="الاسم"
                    className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={revComment}
                    onChange={e => setRevComment(e.target.value)}
                    placeholder={isNonPerfume ? 'اكتب رأيك وتجربتك مع المنتج...' : 'اكتب رأيك في الثبات والفوحان...'}
                    className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-sm"
                  />
                </div>
                <button type="submit" className="px-5 py-2 rounded-full bg-[#fe9931] text-white font-bold text-xs">
                  إرسال التقييم
                </button>
                {revMsg && <p className="text-xs text-[#fe9931] font-bold">{revMsg}</p>}
              </form>

              {reviews.length === 0 ? (
                <p className="text-gray-400">
                  {isNonPerfume ? 'لا توجد تقييمات منشورة لهذا المنتج حتى الآن.' : 'لا توجد تقييمات منشورة لهذا العطر حتى الآن.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {reviews.map(r => (
                    <div key={r.id} className="p-4 rounded-xl border border-gray-100">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#252a31]">{r.author_name}</span>
                        <span className="text-xs text-[#fe9931]">{'★'.repeat(r.rating)}</span>
                      </div>
                      <p className="text-sm text-gray-600 mt-1">{r.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Related Products ("منتجات مشابهة") */}
      {related.length > 0 && (
        <section className="mt-14">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-bold text-[#252a31]">منتجات مشابهة</h2>
            <button
              type="button"
              onClick={() => navigate('shop', { category: product.category, search: '' })}
              className="text-sm font-bold text-[#fe9931] hover:underline"
            >
              شاهد جميع المنتجات
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-5 md:gap-7">
            {related.map(p => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {/* Sticky Bottom Quick-Bar (Right: product photo, name & price; Left: quantity stepper, Add to Cart & Buy Now) */}
      {showSticky && (
        <div
          data-testid="product-sticky-quick-bar"
          className="fixed bottom-[86px] md:bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-[0_-8px_28px_rgba(24,27,32,0.08)] py-2.5 px-3 sm:px-4"
        >
          <div className="max-w-[1320px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <img src={images[0]} alt={product.name_ar} className="w-11 h-11 rounded-lg object-cover border border-gray-100 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#252a31] truncate">{product.name_ar}</p>
                <p className="text-[11px] sm:text-xs text-gray-500">
                  {activeVariant?.label ? `${activeVariant.label} · ` : ''}
                  <span className="font-extrabold text-[#252a31]">{formatEGP(activePrice)}</span>
                  {activeCompareAtPrice && (
                    <span className="text-gray-400 line-through mr-1.5">{formatEGP(activeCompareAtPrice)}</span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 justify-between sm:justify-end">
              <div className="inline-flex items-center border border-gray-300 rounded-full h-9 px-1 bg-white">
                <button
                  type="button"
                  onClick={() => setQty(q => Math.max(1, q - 1))}
                  aria-label="تقليل الكمية"
                  className="w-7 h-7 flex items-center justify-center text-gray-600 hover:text-[#fe9931]"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-7 text-center font-bold text-xs text-[#252a31]">{toArabicDigits(qty)}</span>
                <button
                  type="button"
                  onClick={() => setQty(q => q + 1)}
                  aria-label="زيادة الكمية"
                  className="w-7 h-7 flex items-center justify-center text-gray-600 hover:text-[#fe9931]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={!product.in_stock}
                data-testid="sticky-add-to-cart-btn"
                onClick={() => addToCart(product, qty, activeVariant)}
                className="flex-1 sm:flex-none px-4 sm:px-5 h-9 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 shrink-0"
              >
                <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                <span>أضف إلى السلَّة</span>
              </button>

              <button
                type="button"
                disabled={!product.in_stock}
                data-testid="sticky-buy-now-btn"
                onClick={() => buyNow(product, qty, activeVariant)}
                className="px-4 sm:px-5 h-9 rounded-full border border-[#252a31] bg-[#252a31] hover:bg-black text-white text-xs font-bold transition disabled:opacity-50 shrink-0"
              >
                اشتري الآن
              </button>
            </div>
          </div>
        </div>
      )}
      <ProductImageLightbox
        isOpen={isLightboxOpen}
        images={images}
        activeIndex={activeImgIdx}
        productName={product.name_ar}
        onChangeIndex={setActiveImgIdx}
        onClose={() => setIsLightboxOpen(false)}
      />
    </main>
  );
};
