import React from 'react';
import { ChevronLeft, LayoutGrid, ShoppingBag } from 'lucide-react';
import { buildShopPath, useStore } from '../context/StoreContext';
import { CollectionStripSkeleton } from '../components/Skeletons';
import { toArabicDigits } from '../utils/arabicNumbers';

export const Categories: React.FC = () => {
  const { collections, isCatalogLoading, navigate } = useStore();

  return (
    <main className="max-w-[1320px] mx-auto px-4 md:px-8 py-7 md:py-10 min-h-[70vh]">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-7 pb-5 border-b border-gray-100">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#b45309] bg-amber-50 px-3 py-1 rounded-full mb-2">
            <LayoutGrid className="w-3.5 h-3.5 text-[#fe9931]" />
            <span>{toArabicDigits(collections.length)} قسم متاح</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#252a31]">أقسام قمر للعطور</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            اختر القسم المناسب لذوقك وتصفح كافة العطور والمنتجات المتوفرة بداخله.
          </p>
        </div>

        <a
          href="/ar/shop"
          onClick={e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            navigate('shop', { category: 'all', search: '' });
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95"
        >
          <ShoppingBag className="w-4 h-4" />
          <span>عرض جميع المنتجات</span>
        </a>
      </div>

      {isCatalogLoading && collections.length === 0 ? (
        <CollectionStripSkeleton count={8} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-6">
          {collections.map((col, idx) => {
            const count = Number(col.products_count ?? 0);
            const colHref = buildShopPath({ category: col.handle });
            return (
              <a
                key={col.id}
                href={colHref}
                style={{ animationDelay: `${Math.min(idx, 10) * 45}ms` }}
                onClick={e => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  navigate('shop', { category: col.handle, search: '' });
                }}
                className="qamar-card-reveal group relative rounded-2xl overflow-hidden bg-white border border-gray-100 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] text-right flex flex-col focus:outline-none"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-gray-100">
                  <img
                    src={col.image || '/qamar-images/626c06f2fe557fd9.webp'}
                    alt={`${col.title} | قمر للعطور Qamar Fragrances`}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover will-change-transform group-hover:scale-[1.07] transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
                  <span
                    className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold shadow-xs backdrop-blur-sm ${
                      count > 0
                        ? 'bg-white/95 text-[#252a31]'
                        : 'bg-[#252a31]/85 text-[#fe9931]'
                    }`}
                  >
                    {count > 0 ? `${toArabicDigits(count)} منتج` : 'قريباً'}
                  </span>
                </div>

                <div className="p-4 flex items-center justify-between gap-3 flex-1 bg-white">
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-extrabold text-[#252a31] group-hover:text-[#b45309] transition-colors line-clamp-2">
                      {col.title}
                    </h2>
                    {col.short_description && (
                      <p className="text-xs text-gray-500 mt-1 line-clamp-2 leading-relaxed">
                        {col.short_description}
                      </p>
                    )}
                  </div>
                  <span className="w-8 h-8 rounded-full bg-amber-50 text-[#fe9931] flex items-center justify-center shrink-0 group-hover:bg-[#fe9931] group-hover:text-white transition-colors">
                    <ChevronLeft className="w-4 h-4" />
                  </span>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </main>
  );
};
