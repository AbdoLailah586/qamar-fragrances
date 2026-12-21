import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Clock, ExternalLink, Gift, MapPin, Trash2 } from 'lucide-react';
import { buildShopPath, useStore } from '../context/StoreContext';
import { ProductCard } from '../components/ProductCard';
import { CollectionStripSkeleton, ProductGridSkeleton } from '../components/Skeletons';
import { whatsappUrl } from '../utils/whatsappService';
import { resolveStoreMapsUrl } from '../utils/storeLocation.js';
import { getActiveBundleOffers, getOfferRuleExplanation, getOfferShopLinkOptions } from '../utils/bundleOffers';

const AUTO_SLIDE_INTERVAL_MS = 3200;

export const Home: React.FC = () => {
  const { products, collections, settings, isCatalogLoading, recentlyViewedIds, clearRecentlyViewed, navigate } = useStore();
  const [slideOffset, setSlideOffset] = useState(0);
  const [desktopPaused, setDesktopPaused] = useState(false);

  const [mobileActiveIdx, setMobileActiveIdx] = useState(0);
  const [mobilePaused, setMobilePaused] = useState(false);
  const mobileTrackRef = useRef<HTMLDivElement>(null);
  const mobileCardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const isTouchingMobileRef = useRef(false);
  const isProgrammaticMobileScrollRef = useRef(false);
  const mobileResumeTimerRef = useRef<number | null>(null);
  const mobileProgClearTimerRef = useRef<number | null>(null);
  const desktopTouchStartXRef = useRef<number | null>(null);

  const visibleCollections = collections;
  const perView = 4;
  const maxOffset = Math.max(0, visibleCollections.length - perView);
  const maxMobileIdx = Math.max(0, visibleCollections.length - 2);

  useEffect(() => {
    setSlideOffset(prev => Math.min(prev, maxOffset));
    setMobileActiveIdx(prev => Math.min(prev, maxMobileIdx));
  }, [maxOffset, maxMobileIdx]);

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scrollMobileToIndex = useCallback((targetIdx: number) => {
    const container = mobileTrackRef.current;
    const card = mobileCardRefs.current[targetIdx];
    if (!container || !card) return;
    const containerRect = container.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    if (containerRect.width === 0) return;
    const delta = cardRect.right - containerRect.right;
    isProgrammaticMobileScrollRef.current = true;
    if (mobileProgClearTimerRef.current) window.clearTimeout(mobileProgClearTimerRef.current);
    container.scrollBy({ left: delta, behavior: 'smooth' });
    setMobileActiveIdx(targetIdx);
    mobileProgClearTimerRef.current = window.setTimeout(() => {
      isProgrammaticMobileScrollRef.current = false;
    }, 550);
  }, []);

  const syncNearestMobileIndex = useCallback(() => {
    const container = mobileTrackRef.current;
    if (!container) return;
    const containerRight = container.getBoundingClientRect().right;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i <= maxMobileIdx; i += 1) {
      const card = mobileCardRefs.current[i];
      if (!card) continue;
      const dist = Math.abs(card.getBoundingClientRect().right - containerRight);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setMobileActiveIdx(bestIdx);
  }, [maxMobileIdx]);

  const scheduleMobileResume = useCallback(() => {
    if (mobileResumeTimerRef.current) window.clearTimeout(mobileResumeTimerRef.current);
    mobileResumeTimerRef.current = window.setTimeout(() => {
      if (!isTouchingMobileRef.current) {
        syncNearestMobileIndex();
        setMobilePaused(false);
      }
    }, 900);
  }, [syncNearestMobileIndex]);

  useEffect(() => {
    return () => {
      if (mobileResumeTimerRef.current) window.clearTimeout(mobileResumeTimerRef.current);
      if (mobileProgClearTimerRef.current) window.clearTimeout(mobileProgClearTimerRef.current);
    };
  }, []);

  // Desktop auto-play (pauses on hover, focus, or touch interaction)
  useEffect(() => {
    if (desktopPaused || maxOffset <= 0 || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setSlideOffset(prev => (prev >= maxOffset ? 0 : prev + 1));
    }, AUTO_SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [desktopPaused, maxOffset, slideOffset]);

  // Mobile auto-play (cancels immediately on touch/swipe and resumes after finger lifts)
  useEffect(() => {
    if (mobilePaused || maxMobileIdx <= 0 || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (isTouchingMobileRef.current) return;
      const track = mobileTrackRef.current;
      if (!track || track.offsetParent === null) return;
      const nextIdx = mobileActiveIdx >= maxMobileIdx ? 0 : mobileActiveIdx + 1;
      scrollMobileToIndex(nextIdx);
    }, AUTO_SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [mobilePaused, maxMobileIdx, mobileActiveIdx, scrollMobileToIndex]);

  // Exact 12 featured products in their exact homepage order
  const featuredProducts = [...products]
    .filter(p => p.is_active !== false && p.is_featured)
    .sort((a, b) => (a.featured_order ?? 999) - (b.featured_order ?? 999))
    .slice(0, 12);

  const fallbackFeatured = featuredProducts.length > 0
    ? featuredProducts
    : products.filter(p => p.is_active !== false).slice(0, 12);

  const recentlyViewedProducts = useMemo(() => {
    if (!recentlyViewedIds.length || !products.length) return [];
    const byId = new Map(products.map(p => [p.id, p]));
    return recentlyViewedIds
      .map(id => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.is_active !== false))
      .slice(0, 8);
  }, [recentlyViewedIds, products]);

  const storeMapsUrl = resolveStoreMapsUrl(settings);
  const bannerOffers = useMemo(
    () => getActiveBundleOffers(settings.bundle_offers).filter(o => o.show_banner !== false),
    [settings.bundle_offers]
  );

  return (
    <main className="w-full bg-white pb-6 md:pb-0">
      {/* 0. Store Location & Visit Invitation Banner */}
      <section data-testid="home-store-visit-banner" className="max-w-[1320px] mx-auto px-3.5 sm:px-4 md:px-8 pt-3 md:pt-4 pb-3">
        <div className="rounded-2xl border border-[#fe9931]/25 bg-gradient-to-l from-[#fffaf3] via-white to-[#fcf8f2] px-4 py-3 md:px-6 md:py-3.5 shadow-[0_2px_14px_rgba(79,67,53,0.05)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 md:w-10 md:h-10 rounded-full bg-[#fe9931]/15 text-[#b45309] flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 md:w-5 md:h-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs sm:text-sm font-extrabold text-[#252a31] leading-snug">
                تنورونا في فرع قمر للعطور — يسعدنا تشريفكم وتجربة العطور براحتكم داخل المحل
              </p>
              <p className="text-[11px] sm:text-xs font-semibold text-[#585757]">
                {settings.address_ar} • مفتوح يومياً 24 ساعة
              </p>
            </div>
          </div>

          <a
            href={storeMapsUrl}
            target="_blank"
            rel="noreferrer"
            data-testid="home-store-maps-btn"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#252a31] hover:bg-[#fe9931] text-white hover:text-[#181b20] text-xs font-bold transition-colors duration-200 shrink-0 shadow-xs"
          >
            <MapPin className="w-3.5 h-3.5 text-[#fe9931] group-hover:text-[#181b20]" />
            <span>موقع المحل على الخريطة</span>
            <ExternalLink className="w-3 h-3 opacity-80" />
          </a>
        </div>
      </section>

      {/* 0b. Active Bundle Offers Banner */}
      {bannerOffers.length > 0 && (
        <section data-testid="home-bundle-offers-banner" className="max-w-[1320px] mx-auto px-3.5 sm:px-4 md:px-8 pb-3 space-y-2">
          {bannerOffers.slice(0, 2).map(offer => (
            <div
              key={offer.id}
              className="rounded-2xl border border-emerald-200 bg-gradient-to-l from-[#1f2937] via-[#252a31] to-[#3b2f21] text-white px-4 py-3.5 md:px-6 md:py-4 shadow-[0_6px_22px_rgba(24,27,32,0.12)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#fe9931]/20 text-[#fe9931] border border-[#fe9931]/40 flex items-center justify-center shrink-0">
                  <Gift className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm md:text-base font-extrabold text-white leading-snug">
                    {offer.title}
                  </p>
                  <p className="text-[11px] md:text-xs text-gray-200">
                    {offer.description || getOfferRuleExplanation(offer)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('shop', getOfferShopLinkOptions(offer))}
                className="px-5 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] text-xs font-extrabold shrink-0 transition"
              >
                تسوق العرض الآن
              </button>
            </div>
          ))}
        </section>
      )}

      {/* 1. Hero Banner (Subtle Ken Burns settle + staggered CTA reveal on initial page open) */}
      <section className="relative w-full min-h-[260px] md:min-h-[340px] md:aspect-[16/5] flex items-center justify-center overflow-hidden bg-[#8b8175] rounded-b-3xl md:rounded-none shadow-sm md:shadow-none group">
        <img
          src={settings.hero_image || '/qamar-images/a182f7810c27ec59.webp'}
          alt={settings.hero_heading}
          fetchPriority="high"
          decoding="async"
          className="hidden md:block absolute inset-0 w-full h-full object-cover qamar-hero-kenburns transition-transform duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
        />
        <img
          src={settings.hero_mobile_image || settings.hero_image || '/qamar-images/66b77b422345ca7e.webp'}
          alt={settings.hero_heading}
          fetchPriority="high"
          decoding="async"
          className="md:hidden absolute inset-0 w-full h-full object-cover qamar-hero-kenburns"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/30 to-black/15 md:bg-gradient-to-b md:from-black/20 md:via-black/25 md:to-black/40" />
        <div className="pointer-events-none absolute -top-24 left-1/4 w-72 h-72 rounded-full bg-[#fe9931]/20 blur-3xl qamar-float-soft" />

        <div className="relative z-10 max-w-4xl mx-auto px-5 text-center text-white py-9 md:py-12">
          <h1 className="text-2xl sm:text-4xl md:text-[42px] font-extrabold leading-tight drop-shadow-sm qamar-hero-up qamar-delay-100">
            {settings.hero_heading}
          </h1>
          <p className="mt-2.5 md:mt-4 text-xs sm:text-sm md:text-[15px] text-white/95 max-w-2xl mx-auto leading-relaxed drop-shadow-sm line-clamp-3 md:line-clamp-none qamar-hero-up qamar-delay-200">
            {settings.hero_subheading}
          </p>

          <div className="mt-5 md:mt-6 flex flex-wrap items-center justify-center gap-2.5 md:gap-3 qamar-hero-up qamar-delay-300">
            <a
              href="/ar/shop"
              onClick={e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                navigate('shop', { category: 'all', search: '' });
              }}
              className="qamar-cta-shimmer px-6 md:px-7 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] font-extrabold text-xs sm:text-sm shadow-lg shadow-black/15 hover:-translate-y-0.5 active:scale-95 transition-all duration-300"
            >
              تسوق الأن
            </a>
            <a
              href={whatsappUrl(settings.whatsapp_number)}
              target="_blank"
              rel="noreferrer"
              className="px-6 md:px-7 py-2.5 rounded-full bg-white/95 hover:bg-white text-[#252a31] font-bold text-xs sm:text-sm shadow-md hover:-translate-y-0.5 active:scale-95 transition-all duration-300"
            >
              تواصل معنا
            </a>
          </div>
        </div>
      </section>

      {/* 2. Collections Carousel: Auto-play + Swipeable on Mobile & Desktop */}
      <section className="max-w-[1320px] mx-auto px-4 md:px-8 pt-8 md:pt-12 pb-4 md:pb-6">
        <div className="flex items-center justify-between gap-3 mb-4 md:mb-6">
          <h2 className="text-lg md:text-2xl font-bold text-[#252a31]">
            {settings.collections_heading || 'مجوعاتنا المميزة لك'}
          </h2>
          <a
            href="/ar/categories"
            onClick={e => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              navigate('categories');
            }}
            className="text-xs md:text-sm font-bold text-[#b45309] hover:underline shrink-0"
          >
            عرض كل الأقسام ←
          </a>
        </div>

        {/* Mobile App Horizontal Snap Carousel (auto-plays, cancels on finger touch/swipe, resumes on release) */}
        <div
          ref={mobileTrackRef}
          data-testid="home-collections-mobile-track"
          onTouchStart={() => {
            isTouchingMobileRef.current = true;
            if (mobileResumeTimerRef.current) window.clearTimeout(mobileResumeTimerRef.current);
            setMobilePaused(true);
          }}
          onTouchEnd={() => {
            isTouchingMobileRef.current = false;
            syncNearestMobileIndex();
            scheduleMobileResume();
          }}
          onTouchCancel={() => {
            isTouchingMobileRef.current = false;
            syncNearestMobileIndex();
            scheduleMobileResume();
          }}
          onScroll={() => {
            if (isProgrammaticMobileScrollRef.current) return;
            syncNearestMobileIndex();
            if (!isTouchingMobileRef.current) {
              setMobilePaused(true);
              scheduleMobileResume();
            }
          }}
          className="md:hidden flex gap-3 overflow-x-auto snap-x snap-mandatory touch-pan-x pb-2 no-scrollbar"
        >
          {visibleCollections.map((col, idx) => (
            <a
              key={col.id}
              ref={el => {
                mobileCardRefs.current[idx] = el;
              }}
              href={buildShopPath({ category: col.handle })}
              onClick={e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                navigate('shop', { category: col.handle, search: '' });
              }}
              className="snap-start shrink-0 w-[45%] min-w-[152px] group relative rounded-2xl overflow-hidden bg-gray-100 aspect-[4/3] text-right shadow-sm border border-gray-100 block"
            >
              <img
                src={col.image}
                alt={`${col.title} | قمر للعطور Qamar Fragrances`}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-2 bottom-2 bg-white/95 backdrop-blur-sm rounded-xl px-2.5 py-2 flex items-center justify-between shadow-sm">
                <span className="text-[11px] font-bold text-[#252a31] truncate">
                  {col.title}
                </span>
                <ChevronLeft className="w-3.5 h-3.5 text-[#fe9931] shrink-0" />
              </div>
            </a>
          ))}
        </div>

        {maxMobileIdx > 0 && (
          <div className="md:hidden mt-2.5 flex items-center justify-center gap-1.5">
            {Array.from({ length: maxMobileIdx + 1 }).map((_, idx) => (
              <button
                key={`mob-dot-${idx}`}
                type="button"
                onClick={() => {
                  setMobilePaused(true);
                  scrollMobileToIndex(idx);
                  scheduleMobileResume();
                }}
                aria-label={`مجموعة ${idx + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  mobileActiveIdx === idx ? 'w-4 bg-[#fe9931]' : 'w-1.5 bg-gray-300'
                }`}
              />
            ))}
          </div>
        )}

        {/* Laptop Desktop 4-col Sliding Track Carousel (auto-plays + hover/touch pause + swipe support) */}
        <div
          data-testid="home-collections-desktop-track"
          onMouseEnter={() => setDesktopPaused(true)}
          onMouseLeave={() => setDesktopPaused(false)}
          onFocusCapture={() => setDesktopPaused(true)}
          onBlurCapture={() => setDesktopPaused(false)}
          onTouchStart={e => {
            desktopTouchStartXRef.current = e.touches[0]?.clientX ?? null;
            setDesktopPaused(true);
          }}
          onTouchEnd={e => {
            const startX = desktopTouchStartXRef.current;
            const endX = e.changedTouches[0]?.clientX ?? null;
            desktopTouchStartXRef.current = null;
            if (startX !== null && endX !== null) {
              const dx = endX - startX;
              if (Math.abs(dx) > 36) {
                // In RTL, swiping right advances to next slide; swiping left returns
                if (dx > 0) setSlideOffset(prev => (prev >= maxOffset ? 0 : prev + 1));
                else setSlideOffset(prev => (prev <= 0 ? maxOffset : prev - 1));
              }
            }
            setDesktopPaused(false);
          }}
          onTouchCancel={() => {
            desktopTouchStartXRef.current = null;
            setDesktopPaused(false);
          }}
          className="hidden md:block overflow-hidden"
        >
          <div
            className="flex transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
            style={{
              transform: `translate3d(${slideOffset * 25}%, 0, 0)`,
            }}
          >
            {isCatalogLoading && visibleCollections.length === 0 ? (
              <div className="w-full"><CollectionStripSkeleton count={4} /></div>
            ) : visibleCollections.map((col, idx) => (
              <div key={col.id} className="w-1/4 shrink-0 px-3">
                <a
                  href={buildShopPath({ category: col.handle })}
                  style={{ animationDelay: `${idx * 70}ms` }}
                  onClick={e => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    navigate('shop', { category: col.handle, search: '' });
                  }}
                  className="block w-full qamar-card-reveal group relative rounded-2xl overflow-hidden bg-gray-100 aspect-[4/3] text-right shadow-sm border border-gray-100 hover:-translate-y-1 hover:shadow-lg transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none"
                >
                  <img
                    src={col.image}
                    alt={`${col.title} | قمر للعطور Qamar Fragrances`}
                    className="w-full h-full object-cover will-change-transform group-hover:scale-[1.07] transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  />
                  <div className="absolute inset-x-3 bottom-3 bg-white/95 backdrop-blur-sm rounded-xl px-3.5 py-2.5 flex items-center justify-between shadow-sm">
                    <span className="text-sm font-bold text-[#252a31] truncate">
                      {col.title}
                    </span>
                    <ChevronLeft className="w-4 h-4 text-[#252a31] shrink-0 group-hover:-translate-x-1 transition-transform duration-300" />
                  </div>
                </a>
              </div>
            ))}
          </div>
        </div>

        {/* Desktop Carousel dots & arrows */}
        <div
          onMouseEnter={() => setDesktopPaused(true)}
          onMouseLeave={() => setDesktopPaused(false)}
          className="hidden md:flex mt-5 items-center justify-center gap-3"
        >
          <button
            type="button"
            onClick={() => setSlideOffset(prev => (prev <= 0 ? maxOffset : prev - 1))}
            className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-[#252a31] hover:border-[#fe9931] hover:text-[#fe9931] transition"
            aria-label="السابق"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5">
            {Array.from({ length: maxOffset + 1 }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setSlideOffset(idx)}
                aria-label={`شريحة ${idx + 1}`}
                className={`h-2 rounded-full transition-all ${
                  slideOffset === idx ? 'w-5 bg-[#fe9931]' : 'w-2 bg-gray-300 hover:bg-gray-400'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSlideOffset(prev => (prev >= maxOffset ? 0 : prev + 1))}
            className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-[#252a31] hover:border-[#fe9931] hover:text-[#fe9931] transition"
            aria-label="التالي"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* 3. Featured Products Grid ("عطورنا الفائقة") */}
      <section className="max-w-[1320px] mx-auto px-4 md:px-8 pt-10 pb-6">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl md:text-2xl font-bold text-[#252a31]">
            {settings.featured_heading || 'عطورنا الفائقة'}
          </h2>
          <a
            href="/ar/shop"
            onClick={e => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              navigate('shop', { category: 'all', search: '' });
            }}
            className="text-sm font-bold text-[#b45309] hover:underline"
          >
            عرض كل العطور
          </a>
        </div>

        {isCatalogLoading && fallbackFeatured.length === 0 ? (
          <ProductGridSkeleton count={8} />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 md:gap-7">
            {fallbackFeatured.map((p, idx) => (
              <ProductCard key={p.id} product={p} index={idx} />
            ))}
          </div>
        )}
      </section>

      {/* 4. Recently Viewed Perfumes Personalized Per User/Visitor */}
      {recentlyViewedProducts.length > 0 && (
        <section data-testid="home-recently-viewed" className="max-w-[1320px] mx-auto px-4 md:px-8 pt-6 pb-8">
          <div className="flex items-center justify-between gap-2 mb-5">
            <h2 className="text-lg md:text-2xl font-bold text-[#252a31] flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#fe9931]" />
              <span>عطور زرتها مؤخراً</span>
              <span className="text-xs font-bold text-gray-400">({recentlyViewedProducts.length})</span>
            </h2>
            <button
              type="button"
              onClick={clearRecentlyViewed}
              className="text-xs font-bold text-gray-400 hover:text-red-500 inline-flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>مسح السجل</span>
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 md:gap-7">
            {recentlyViewedProducts.map((p, idx) => (
              <ProductCard key={`recent-${p.id}`} product={p} index={idx} />
            ))}
          </div>
        </section>
      )}

      {/* 5. Local Brand & FAQ Section for Egyptian Search Relevance */}
      <section data-testid="home-egypt-seo-faq" className="max-w-[1320px] mx-auto px-4 md:px-8 pt-8 pb-6">
        <div className="rounded-3xl border border-gray-100 bg-[#fcfaf7] p-5 md:p-8 space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-lg md:text-xl font-extrabold text-[#252a31]">
              قمر للعطور مصر — أسئلة شائعة عن الفروع والعطور والشحن
            </h2>
            <p className="text-xs md:text-sm text-[#585757]">
              متجر قمر للعطور (Qamar Fragrances) في المنصورة يقدم عطور محاكاة بجودة مطابقة للأوريجينال بالجنيه المصري وتوصيل لجميع المحافظات.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-1">
              <h3 className="text-xs md:text-sm font-extrabold text-[#252a31]">ما هو متجر قمر للعطور في مصر؟</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                قمر للعطور (Qamar Fragrances) هو متجر متخصص في عطور المحاكاة الفاخرة وعطور النيش والزيوت العطرية والفواحات في مصر بأسعار بالجنيه المصري.
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-1">
              <h3 className="text-xs md:text-sm font-extrabold text-[#252a31]">أين يقع فرع قمر للعطور؟</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                {settings.address_ar} — مفتوح طوال أيام الأسبوع 24 ساعة ويسعدنا تشريفكم لتجربة العطور مباشرة.
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-1">
              <h3 className="text-xs md:text-sm font-extrabold text-[#252a31]">ما هي الأحجام المتوفرة في قمر للعطور؟</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                تتوفر العطور بتقسيمات وأحجام متعددة: 5ml و10ml و30ml و50ml و100ml بالإضافة إلى عطور في الباكينج الأوريجينال.
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-1">
              <h3 className="text-xs md:text-sm font-extrabold text-[#252a31]">ما هي طرق الدفع والشحن المتاحة في مصر؟</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                نوفر الشحن السريع لجميع محافظات مصر مع الدفع عند الاستلام أو عبر البطاقات البنكية (فيزا وماستركارد وميزة) والمحافظ الإلكترونية.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
};
