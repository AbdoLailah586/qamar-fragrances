import React, { useMemo } from 'react';
import { Heart, ShoppingBag, LayoutGrid } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/ProductCard';
import { ProductGridSkeleton } from '../components/Skeletons';
import { toArabicDigits } from '../utils/arabicNumbers';

export const WishlistPage: React.FC = () => {
  const { products, wishlist, isCatalogLoading, navigate } = useStore();

  const favoriteProducts = useMemo(() => {
    if (!wishlist.length || !products.length) return [];
    const byId = new Map(products.map(p => [p.id, p]));
    return wishlist
      .map(id => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.is_active !== false));
  }, [wishlist, products]);

  return (
    <main className="max-w-[1320px] mx-auto px-4 md:px-8 py-7 md:py-10 min-h-[70vh]">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-7 pb-5 border-b border-gray-100">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#252a31] flex items-center gap-2.5">
            <Heart className="w-6 h-6 text-[#fe9931] fill-[#fe9931]" />
            <span>المفضلة</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            {favoriteProducts.length > 0
              ? `لديك ${toArabicDigits(favoriteProducts.length)} عطر محفوظ في قائمة المفضلة`
              : 'احفظ العطور التي تعجبك للرجوع إليها بسهولة في أي وقت'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('shop', { category: 'all', search: '' })}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-gray-200 hover:border-[#fe9931] text-xs sm:text-sm font-bold text-[#252a31] transition"
        >
          <ShoppingBag className="w-4 h-4 text-[#fe9931]" />
          <span>تصفح المتجر</span>
        </button>
      </div>

      {isCatalogLoading && products.length === 0 ? (
        <ProductGridSkeleton count={8} />
      ) : favoriteProducts.length === 0 ? (
        <div className="py-16 px-4 text-center bg-gray-50/60 border border-gray-100 rounded-3xl max-w-xl mx-auto space-y-4">
          <div className="w-16 h-16 rounded-full bg-amber-50 text-[#fe9931] flex items-center justify-center mx-auto">
            <Heart className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-extrabold text-[#252a31]">قائمة المفضلة فارغة حالياً</h2>
          <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
            اضغط على علامة القلب على أي عطر لإضافته هنا ومقارنته أو طلبه لاحقاً بسرعة.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('categories')}
              className="px-6 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition"
            >
              <LayoutGrid className="w-4 h-4" />
              <span>تصفح الأقسام</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('shop', { category: 'all', search: '' })}
              className="px-6 py-2.5 rounded-full border border-gray-300 bg-white hover:border-[#fe9931] text-[#252a31] text-xs sm:text-sm font-bold transition"
            >
              كل المنتجات
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 md:gap-7">
          {favoriteProducts.map((p, idx) => (
            <ProductCard key={p.id} product={p} index={idx} />
          ))}
        </div>
      )}
    </main>
  );
};
