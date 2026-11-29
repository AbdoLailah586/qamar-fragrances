import React from 'react';

interface BlockProps {
  className?: string;
}

export const SkeletonBlock: React.FC<BlockProps> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`qamar-skeleton-shimmer rounded-xl ${className}`}
  />
);

export const ProductCardSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="flex flex-col bg-white rounded-[20px] border border-gray-100 p-2.5 sm:p-3.5 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.03)]"
  >
    <SkeletonBlock className="aspect-square w-full rounded-[16px]" />
    <div className="pt-3 px-1 flex flex-col gap-2.5">
      <SkeletonBlock className="h-4 w-4/5" />
      <SkeletonBlock className="h-3.5 w-1/2" />
      <div className="mt-1 flex items-center justify-between gap-2">
        <SkeletonBlock className="h-5 w-20" />
        <SkeletonBlock className="h-8 w-8 rounded-full" />
      </div>
    </div>
  </div>
);

export const ProductGridSkeleton: React.FC<{ count?: number }> = ({ count = 8 }) => (
  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
    {Array.from({ length: count }).map((_, idx) => (
      <ProductCardSkeleton key={idx} />
    ))}
  </div>
);

export const CollectionStripSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 sm:gap-4">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} aria-hidden="true" className="bg-white rounded-2xl border border-gray-100 p-2.5">
        <SkeletonBlock className="aspect-[4/3] w-full rounded-xl" />
        <SkeletonBlock className="h-4 w-3/4 mx-auto mt-2.5" />
      </div>
    ))}
  </div>
);

export const PageRouteSkeleton: React.FC = () => (
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6" dir="rtl" aria-busy="true" aria-label="جاري تحميل الصفحة">
    <div className="flex items-center justify-between gap-4">
      <SkeletonBlock className="h-8 w-48" />
      <SkeletonBlock className="h-8 w-28 rounded-full" />
    </div>
    <ProductGridSkeleton count={8} />
  </div>
);

export const ProductDetailSkeleton: React.FC = () => (
  <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-2 gap-8" dir="rtl" aria-busy="true">
    <SkeletonBlock className="aspect-square w-full rounded-3xl" />
    <div className="space-y-4 py-2">
      <SkeletonBlock className="h-5 w-24 rounded-full" />
      <SkeletonBlock className="h-9 w-3/4" />
      <SkeletonBlock className="h-7 w-32" />
      <div className="flex gap-2 pt-2">
        <SkeletonBlock className="h-11 w-24 rounded-xl" />
        <SkeletonBlock className="h-11 w-24 rounded-xl" />
        <SkeletonBlock className="h-11 w-24 rounded-xl" />
      </div>
      <SkeletonBlock className="h-24 w-full rounded-2xl" />
      <SkeletonBlock className="h-12 w-full rounded-full" />
    </div>
  </div>
);

export const AdminTableSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3" dir="rtl" aria-busy="true">
    <div className="flex items-center justify-between gap-3 pb-2 border-b border-gray-100">
      <SkeletonBlock className="h-6 w-40" />
      <SkeletonBlock className="h-9 w-52 rounded-xl" />
    </div>
    {Array.from({ length: rows }).map((_, idx) => (
      <div key={idx} className="grid grid-cols-4 gap-3 items-center py-2">
        <SkeletonBlock className="h-4 w-full" />
        <SkeletonBlock className="h-4 w-5/6" />
        <SkeletonBlock className="h-4 w-2/3" />
        <SkeletonBlock className="h-7 w-20 rounded-full justify-self-end" />
      </div>
    ))}
  </div>
);
