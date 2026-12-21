import React from 'react';
import { CheckCircle2, Minus, Plus, ShoppingCart, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatEGP, toArabicDigits } from '../utils/arabicNumbers';
import { handleProductImageError } from '../utils/imageFallback';

export const MiniCartBar: React.FC = () => {
  const {
    cart,
    cartCount,
    cartSubtotal,
    cartDiscount = 0,
    cartNetSubtotal = cartSubtotal,
    offerEvaluation,
    isMiniCartOpen,
    setIsMiniCartOpen,
    isProductStickyBarVisible,
    currentTab,
    updateCartQuantity,
    removeFromCart,
    navigate
  } = useStore();

  if (!isMiniCartOpen || cart.length === 0 || currentTab === 'admin') return null;

  const bottomClass = isProductStickyBarVisible ? 'bottom-[166px] md:bottom-24' : 'bottom-[92px] md:bottom-5';

  return (
    <aside
      aria-label="ملخص السلة السريع"
      data-testid="mini-cart-bar"
      className={`fixed inset-x-3 md:inset-x-auto md:right-6 md:w-[440px] ${bottomClass} z-[45] bg-white border border-gray-200 rounded-2xl shadow-[0_14px_38px_rgba(24,27,32,0.18)] overflow-hidden qamar-fade-in`}
    >
      <div className="px-3.5 py-2.5 bg-[#fffaf3] border-b border-gray-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="text-xs font-extrabold text-[#252a31] truncate">
            تمت الإضافة إلى السلة ({toArabicDigits(cartCount)})
          </span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {cartDiscount > 0 ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-gray-400 line-through">{formatEGP(cartSubtotal)}</span>
              <span className="text-xs font-extrabold text-emerald-700">{formatEGP(cartNetSubtotal)}</span>
            </div>
          ) : (
            <span className="text-xs font-extrabold text-[#b45309]">{formatEGP(cartSubtotal)}</span>
          )}
          <button
            type="button"
            onClick={() => setIsMiniCartOpen(false)}
            aria-label="إغلاق إشعار السلة"
            className="p-1 rounded-full text-gray-400 hover:text-[#252a31] hover:bg-gray-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {offerEvaluation?.progress?.[0] && (
        <div
          className={`px-3.5 py-1.5 text-[11px] font-bold border-b ${
            offerEvaluation.progress[0].missingUnits === 0 || cartDiscount > 0
              ? 'bg-emerald-50 text-emerald-800 border-emerald-100'
              : 'bg-amber-50 text-[#92400e] border-amber-100'
          }`}
        >
          {cartDiscount > 0
            ? `🎁 تم تطبيق العرض — وفّرت ${formatEGP(cartDiscount)}!`
            : `🎁 أضف ${toArabicDigits(offerEvaluation.progress[0].missingUnits)} قطعة أخرى${
                offerEvaluation.progress[0].offer.size_scope === 'specific' && offerEvaluation.progress[0].offer.size_labels.length > 0
                  ? ` (${offerEvaluation.progress[0].offer.size_labels.join(' / ')})`
                  : ''
              } للحصول على الأقل سعراً مجاناً!`}
        </div>
      )}

      <div className="max-h-[138px] overflow-y-auto divide-y divide-gray-100 px-3.5">
        {cart.map(item => (
          <div
            key={`${item.product.id}-${item.selectedSize || ''}`}
            className="py-2 flex items-center gap-2.5"
          >
            <img
              src={item.product.images?.[0] || '/qamar-images/626c06f2fe557fd9.webp'}
              alt={item.product.name_ar}
              onError={handleProductImageError}
              className="w-10 h-10 rounded-lg object-cover border border-gray-100 shrink-0 bg-gray-50"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-[#252a31] truncate">{item.product.name_ar}</p>
              <p className="text-[11px] text-gray-500">
                {item.selectedSize ? `${item.selectedSize} · ` : ''}
                <span className="font-bold text-[#252a31]">{formatEGP(item.unitPrice)}</span>
              </p>
            </div>

            <div className="inline-flex items-center border border-gray-200 rounded-full h-7 shrink-0">
              <button
                type="button"
                onClick={() => updateCartQuantity(item.product.id, item.quantity - 1, item.selectedSize)}
                aria-label="تقليل الكمية"
                className="px-1.5 h-full text-gray-600 hover:text-[#fe9931]"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="px-1.5 text-[11px] font-bold text-[#252a31]">
                {toArabicDigits(item.quantity)}
              </span>
              <button
                type="button"
                onClick={() => updateCartQuantity(item.product.id, item.quantity + 1, item.selectedSize)}
                aria-label="زيادة الكمية"
                className="px-1.5 h-full text-gray-600 hover:text-[#fe9931]"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => removeFromCart(item.product.id, item.selectedSize)}
              aria-label="حذف المنتج"
              className="p-1 text-gray-400 hover:text-red-500 transition shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      <div className="p-2.5 bg-white border-t border-gray-100 grid grid-cols-3 gap-2">
        <button
          type="button"
          data-testid="mini-cart-continue-btn"
          onClick={() => setIsMiniCartOpen(false)}
          className="py-2 px-2 rounded-full border border-gray-200 hover:border-gray-300 text-[#252a31] font-bold text-[11px] transition"
        >
          استمرار
        </button>
        <button
          type="button"
          data-testid="mini-cart-view-btn"
          onClick={() => {
            setIsMiniCartOpen(false);
            navigate('cart');
          }}
          className="py-2 px-2 rounded-full border border-[#fe9931] text-[#b45309] hover:bg-[#fe9931]/10 font-bold text-[11px] inline-flex items-center justify-center gap-1 transition"
        >
          <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
          <span>معاينة السلة</span>
        </button>
        <button
          type="button"
          data-testid="mini-cart-checkout-btn"
          onClick={() => {
            setIsMiniCartOpen(false);
            navigate('checkout');
          }}
          className="py-2 px-2 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] font-extrabold text-[11px] transition"
        >
          إتمام الطلب
        </button>
      </div>
    </aside>
  );
};
