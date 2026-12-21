import React from 'react';
import { Trash2, Plus, Minus, ShoppingBag, Gift } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatEGP, toArabicDigits } from '../utils/arabicNumbers';
import { getCartItemCompareAtPrice } from '../utils/pricing';
import { buildCartLineKey } from '../utils/bundleOffers';

export const CartPage: React.FC = () => {
  const {
    cart,
    updateCartQuantity,
    removeFromCart,
    cartSubtotal,
    cartDiscount = 0,
    cartNetSubtotal = cartSubtotal,
    appliedOffers = [],
    offerEvaluation,
    navigate
  } = useStore();

  return (
    <main className="max-w-[1100px] mx-auto px-4 md:px-8 py-10 min-h-[60vh]">
      <h1 className="text-2xl font-bold text-[#252a31] mb-6">محتويات السلَّة</h1>

      {cart.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center">
          <ShoppingBag className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 mb-5">سلتك فارغة حالياً.</p>
          <button
            type="button"
            onClick={() => navigate('shop', { category: 'all', search: '' })}
            className="px-7 py-2.5 rounded-full bg-[#fe9931] text-white font-bold text-sm"
          >
            العودة للمتجر
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-4">
            {offerEvaluation?.progress?.length > 0 && (
              <div className="space-y-2">
                {offerEvaluation.progress.map(p => (
                  <div
                    key={p.offer.id}
                    className={`p-4 rounded-2xl border text-xs md:text-sm font-bold flex items-start gap-2.5 ${
                      p.missingUnits === 0
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-amber-50 border-[#fe9931]/40 text-[#92400e]'
                    }`}
                  >
                    <Gift className="w-5 h-5 shrink-0 mt-0.5 text-[#fe9931]" />
                    <div className="space-y-0.5">
                      <p>{p.offer.title}</p>
                      {p.discountApplied > 0 && (
                        <p className="text-xs text-emerald-700">
                          ✓ تم تطبيق العرض ووفّرت {formatEGP(p.discountApplied)}!
                        </p>
                      )}
                      {p.missingUnits > 0 && (
                        <p className="text-xs">
                          أضف {toArabicDigits(p.missingUnits)} قطعة أخرى
                          {p.offer.size_scope === 'specific' && p.offer.size_labels.length > 0
                            ? ` (${p.offer.size_labels.join(' / ')})`
                            : ''}
                          {' '}واحصل على الأقل سعراً مجاناً!
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="bg-white border border-gray-200 rounded-2xl divide-y divide-gray-100">
              {cart.map(item => {
                const freeQty = offerEvaluation?.freeUnitCountByLine?.[buildCartLineKey(item.product.id, item.selectedSize)] || 0;
                return (
                <div key={`${item.product.id}-${item.selectedSize || ''}`} className="p-5 flex items-center gap-4">
                  <img
                    src={item.product.images?.[0]}
                    alt={item.product.name_ar}
                    className="w-20 h-20 rounded-xl object-cover border border-gray-100 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-[#252a31]">{item.product.name_ar}</p>
                    {item.selectedSize && <p className="text-xs text-gray-500 mt-0.5">الحجم: {item.selectedSize}</p>}
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <p className="text-sm font-bold text-[#fe9931]">{formatEGP(item.unitPrice)}</p>
                      {(() => {
                        const cmp = getCartItemCompareAtPrice(item);
                        return cmp ? (
                          <span className="text-xs text-gray-400 line-through">{formatEGP(cmp)}</span>
                        ) : null;
                      })()}
                      {freeQty > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                          منها {toArabicDigits(freeQty)} مجاناً 🎁
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="inline-flex items-center border border-gray-200 rounded-full">
                    <button type="button" onClick={() => updateCartQuantity(item.product.id, item.quantity - 1, item.selectedSize)} className="p-2 text-gray-600"><Minus className="w-3.5 h-3.5" /></button>
                    <span className="px-3 text-sm font-bold">{item.quantity}</span>
                    <button type="button" onClick={() => updateCartQuantity(item.product.id, item.quantity + 1, item.selectedSize)} className="p-2 text-gray-600"><Plus className="w-3.5 h-3.5" /></button>
                  </div>

                  <p className="font-bold text-[#252a31] w-24 text-left hidden sm:block">
                    {formatEGP(item.unitPrice * item.quantity)}
                  </p>

                  <button type="button" onClick={() => removeFromCart(item.product.id, item.selectedSize)} className="text-gray-400 hover:text-red-500 p-1.5">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-bold text-lg text-[#252a31]">ملخص الطلب</h2>
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">المجموع الفرعي</span>
              <span className="font-bold text-[#252a31]">{formatEGP(cartSubtotal)}</span>
            </div>
            {cartDiscount > 0 && (
              <>
                {appliedOffers.map(ao => (
                  <div key={ao.offer_id} className="space-y-1 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                    <div className="flex items-center justify-between font-bold gap-2">
                      <span>🎁 {ao.title}</span>
                      <span className="shrink-0">-{formatEGP(ao.discount_amount)}</span>
                    </div>
                    {ao.free_items.length > 0 && (
                      <p className="text-[11px] text-emerald-800">
                        الهدية: {ao.free_items.map(fi => `${fi.name_ar}${fi.selected_size ? ` (${fi.selected_size})` : ''} × ${fi.quantity}`).join('، ')}
                      </p>
                    )}
                  </div>
                ))}
                <div className="flex items-center justify-between text-base pt-2 border-t border-gray-100">
                  <span className="font-bold text-[#252a31]">الصافي قبل الشحن</span>
                  <span className="font-extrabold text-[#fe9931]">{formatEGP(cartNetSubtotal)}</span>
                </div>
              </>
            )}
            <button
              type="button"
              onClick={() => navigate('checkout')}
              className="w-full py-3 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white font-bold text-sm transition"
            >
              تأكيد الأوردر
            </button>
          </div>
        </div>
      )}
    </main>
  );
};
