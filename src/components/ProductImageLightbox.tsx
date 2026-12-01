import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import { WatermarkOverlay } from './WatermarkOverlay';
import { handleProductImageError } from '../utils/imageFallback';
import { toArabicDigits } from '../utils/arabicNumbers';

interface ProductImageLightboxProps {
  isOpen: boolean;
  images: string[];
  activeIndex: number;
  productName: string;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
}

export const ProductImageLightbox: React.FC<ProductImageLightboxProps> = ({
  isOpen,
  images,
  activeIndex,
  productName,
  onChangeIndex,
  onClose
}) => {
  const [zoomed, setZoomed] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setZoomed(false);
  }, [isOpen, activeIndex]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined' || typeof window === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (images.length > 1 && e.key === 'ArrowRight') {
        onChangeIndex((activeIndex - 1 + images.length) % images.length);
      } else if (images.length > 1 && e.key === 'ArrowLeft') {
        onChangeIndex((activeIndex + 1) % images.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, activeIndex, images.length, onChangeIndex, onClose]);

  if (!isOpen || images.length === 0) return null;

  const safeIndex = ((activeIndex % images.length) + images.length) % images.length;
  const currentSrc = images[safeIndex];

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChangeIndex((safeIndex - 1 + images.length) % images.length);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChangeIndex((safeIndex + 1) % images.length);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`عرض صور ${productName}`}
      data-testid="product-image-lightbox"
      className="fixed inset-0 z-[70] bg-black/88 backdrop-blur-sm flex flex-col justify-between p-3 sm:p-6 qamar-fade-in"
      onClick={onClose}
    >
      {/* Top Toolbar */}
      <div
        className="flex items-center justify-between gap-3 text-white z-20 shrink-0"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="lightbox-close-btn"
            onClick={onClose}
            aria-label="إغلاق عرض الصورة"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold truncate">{productName}</p>
            {images.length > 1 && (
              <p className="text-[11px] text-white/75">
                صورة {toArabicDigits(safeIndex + 1)} من {toArabicDigits(images.length)}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          data-testid="lightbox-zoom-btn"
          onClick={() => setZoomed(z => !z)}
          className="px-3.5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0"
        >
          {zoomed ? <ZoomOut className="w-4 h-4 text-[#fe9931]" /> : <ZoomIn className="w-4 h-4 text-[#fe9931]" />}
          <span>{zoomed ? 'عرض كامل' : 'تكبير التفاصيل'}</span>
        </button>
      </div>

      {/* Main Image Stage */}
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center my-3"
        onTouchStart={e => {
          if (!zoomed && e.touches.length === 1) {
            touchStartX.current = e.touches[0].clientX;
          }
        }}
        onTouchEnd={e => {
          if (zoomed || touchStartX.current === null || images.length <= 1) return;
          const dx = e.changedTouches[0].clientX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(dx) > 45) {
            // RTL swipe
            if (dx > 0) onChangeIndex((safeIndex + 1) % images.length);
            else onChangeIndex((safeIndex - 1 + images.length) % images.length);
          }
        }}
      >
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="الصورة السابقة"
              className="absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/90 hover:bg-white text-[#252a31] hover:text-[#fe9931] shadow-lg flex items-center justify-center transition"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="الصورة التالية"
              className="absolute left-1 sm:left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/90 hover:bg-white text-[#252a31] hover:text-[#fe9931] shadow-lg flex items-center justify-center transition"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          </>
        )}

        {zoomed ? (
          <div
            onClick={e => e.stopPropagation()}
            className="max-h-[78vh] max-w-[94vw] overflow-auto rounded-2xl bg-white p-2 shadow-2xl"
          >
            <div
              onClick={() => setZoomed(false)}
              className="relative inline-block cursor-zoom-out"
            >
              <img
                src={currentSrc}
                alt={`${productName} — عرض مكبّر`}
                draggable={false}
                onDragStart={e => e.preventDefault()}
                onContextMenu={e => e.preventDefault()}
                onError={handleProductImageError}
                className="w-[680px] sm:w-[940px] max-w-none h-auto block select-none"
              />
              <WatermarkOverlay />
            </div>
          </div>
        ) : (
          <div
            onClick={e => {
              e.stopPropagation();
              setZoomed(true);
            }}
            className="relative inline-flex items-center justify-center bg-white rounded-2xl overflow-hidden shadow-2xl p-1.5 sm:p-2 cursor-zoom-in max-h-[78vh] max-w-[92vw]"
          >
            <img
              src={currentSrc}
              alt={`${productName} — صورة كاملة ${safeIndex + 1}`}
              draggable={false}
              onDragStart={e => e.preventDefault()}
              onContextMenu={e => e.preventDefault()}
              onError={handleProductImageError}
              className="max-h-[74vh] max-w-[88vw] w-auto h-auto object-contain block select-none"
            />
            <WatermarkOverlay />
          </div>
        )}
      </div>

      {/* Bottom Thumbnails */}
      <div
        className="flex flex-col items-center gap-2 z-20 shrink-0"
        onClick={e => e.stopPropagation()}
      >
        {images.length > 1 && (
          <div className="flex items-center justify-center gap-2 overflow-x-auto max-w-full py-1 px-2">
            {images.map((src, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onChangeIndex(idx)}
                aria-label={`عرض الصورة ${idx + 1}`}
                className={`w-14 h-14 rounded-xl overflow-hidden border-2 bg-white shrink-0 transition ${
                  safeIndex === idx ? 'border-[#fe9931] scale-105' : 'border-white/30 opacity-70 hover:opacity-100'
                }`}
              >
                <img
                  src={src}
                  alt=""
                  draggable={false}
                  onError={handleProductImageError}
                  className="w-full h-full object-contain"
                />
              </button>
            ))}
          </div>
        )}
        <p className="text-[11px] text-white/70">
          {zoomed ? 'مرّر لقراءة التفاصيل أو اضغط للتصغير' : 'اضغط على الصورة للتكبير أو اسحب للتنقل'}
        </p>
      </div>
    </div>
  );
};
