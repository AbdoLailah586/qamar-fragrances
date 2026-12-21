import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Truck, CreditCard, ShieldCheck, CheckCircle2, Gift } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';
import {
  getEffectiveGovernorates,
  normalizeLocationMatchText,
  normalizeShippingConditionRules,
  resolveShippingDetails
} from '../data/governorates';
import { formatEGP } from '../utils/arabicNumbers';
import { normalizePhone } from '../utils/deliveryAddress';
import { neonDb } from '../services/neonDb';
import { buildCartLineKey } from '../utils/bundleOffers';
import type { PaymentMethod } from '../types';

export const Checkout: React.FC = () => {
  const {
    cart,
    cartSubtotal,
    cartDiscount = 0,
    cartNetSubtotal = cartSubtotal,
    appliedOffers = [],
    offerEvaluation,
    settings,
    createOrder,
    navigate,
    sessionId,
    visitorAttribution
  } = useStore();
  const { user } = useAuth();

  const [customerName, setCustomerName] = useState(user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(user?.phone || '');
  const [governorate, setGovernorate] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState('');
  const [addressDetails, setAddressDetails] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [paymentReference, setPaymentReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Early capture of guest name/phone into active_carts & visitor_sessions for CRM abandoned-cart follow-up
  useEffect(() => {
    if (user || cart.length === 0) return;
    const trimmedName = customerName.trim();
    const normalizedPhone = normalizePhone(customerPhone);
    if (!trimmedName && normalizedPhone.length < 10) return;
    const timer = window.setTimeout(() => {
      neonDb
        .syncActiveCart({
          sessionId,
          customerName: trimmedName || undefined,
          customerPhone: normalizedPhone.length >= 10 ? normalizedPhone : undefined,
          items: cart,
          subtotal: cartSubtotal,
          attribution: visitorAttribution
        })
        .catch(() => {});
    }, 650);
    return () => window.clearTimeout(timer);
  }, [user, cart, cartSubtotal, customerName, customerPhone, sessionId, visitorAttribution]);

  const effectiveGovernorates = useMemo(() => getEffectiveGovernorates(settings), [settings]);
  const selectedGov = governorate
    ? effectiveGovernorates.find(g => g.name_ar === governorate) || null
    : null;
  const activeShippingRules = useMemo(
    () => normalizeShippingConditionRules(settings.governorate_shipping_rules).filter(r => r.is_active),
    [settings.governorate_shipping_rules]
  );
  const shippingDetails = useMemo(
    () => resolveShippingDetails(governorate, cartNetSubtotal, settings, selectedZoneId),
    [governorate, cartNetSubtotal, settings, selectedZoneId]
  );
  const shippingFee = selectedGov ? shippingDetails.shippingFee : 0;
  const vatRate = Math.max(0, Number(settings.vat_rate || 0) || 0);
  const vatAmount = vatRate > 0 ? Math.round(cartNetSubtotal * (vatRate / 100) * 100) / 100 : 0;
  const total = Math.round((cartNetSubtotal + shippingFee + vatAmount) * 100) / 100;
  const cartFingerprint = `${cart.map(c => `${c.product.id}:${c.selectedSize}:${c.quantity}`).join('|')}|${cartDiscount}|${governorate}|${selectedZoneId}|${paymentMethod}`;
  const idemRef = React.useRef<{ fp: string; key: string }>({ fp: '', key: '' });
  if (idemRef.current.fp !== cartFingerprint) {
    idemRef.current = {
      fp: cartFingerprint,
      key: `qmr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
    };
  }

  if (cart.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <p className="text-gray-600 mb-4">سلتك فارغة. أضف عطور أولاً لإتمام الطلب.</p>
        <button type="button" onClick={() => navigate('shop', { category: 'all', search: '' })}
          className="px-6 py-2.5 rounded-full bg-[#fe9931] text-white font-bold text-sm">
          تصفح العطور
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const phone = normalizePhone(customerPhone);
    if (!customerName.trim() || !addressDetails.trim()) {
      setError('الاسم والعنوان بالتفصيل مطلوبان.');
      return;
    }
    if (phone.length !== 11) {
      setError('أدخل رقم هاتف مصري صحيح مكون من 11 رقم.');
      return;
    }
    if (!governorate.trim()) {
      setError('يرجى اختيار منطقة التوصيل.');
      return;
    }
    if (shippingDetails.cityMissingForRules) {
      setError(`يرجى اختيار نطاق أو مدينة التوصيل يدوياً لمحافظة ${governorate}.`);
      return;
    }
    if (paymentMethod === 'instapay') {
      setError('الدفع عبر إنستاباي (InstaPay) خارج الخدمة حالياً مؤقتاً لحين التفعيل مع البوابة. يرجى اختيار وسيلة دفع أخرى.');
      return;
    }
    const zoneLabel = shippingDetails.matchedRule
      ? shippingDetails.matchedRule.zone_name || shippingDetails.matchedRule.label || shippingDetails.matchedRule.city_keywords
      : '';
    setSubmitting(true);
    try {
      const created = await createOrder({
        idempotency_key: idemRef.current.key,
        customer_name: customerName.trim(),
        customer_phone: phone,
        customer_email: user?.email,
        governorate,
        selected_zone_id: selectedZoneId || undefined,
        city: zoneLabel,
        address_details: addressDetails.trim(),
        notes: notes.trim(),
        items: cart,
        subtotal: cartSubtotal,
        shipping_fee: shippingFee,
        vat_rate: vatRate,
        vat_amount: vatAmount,
        discount: cartDiscount,
        applied_offers: appliedOffers,
        total,
        payment_method: paymentMethod,
        payment_reference: paymentReference.trim() || undefined
      });
      if (created.checkout_url && typeof window !== 'undefined') {
        window.location.assign(created.checkout_url);
        return;
      }
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.7 } });
      navigate('order-success');
    } catch (err: any) {
      setError(err?.message || 'تعذر إرسال الطلب. حاول مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-[1150px] mx-auto px-4 md:px-8 py-10">
      <h1 className="text-2xl font-extrabold text-[#252a31] mb-6">إتمام الطلب والدفع</h1>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
              {error}
            </div>
          )}

          <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-bold text-base text-[#252a31] flex items-center gap-2">
              <Truck className="w-5 h-5 text-[#fe9931]" />
              <span>بيانات التوصيل</span>
            </h2>

            {user?.addresses && user.addresses.length > 0 && (
              <div className="bg-gray-50 border border-gray-100 rounded-xl p-3 space-y-2">
                <p className="text-[11px] font-bold text-gray-500">اختر من عناوينك المحفوظة:</p>
                <div className="flex flex-wrap gap-2">
                  {user.addresses.map(addr => (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => {
                        setGovernorate(addr.governorate || '');
                        setSelectedZoneId('');
                        setAddressDetails([addr.city, addr.address_details || addr.details].filter(Boolean).join(' - '));
                      }}
                      className="px-3 py-1.5 rounded-full bg-white border border-gray-200 hover:border-[#fe9931] text-xs font-bold text-[#252a31] transition-colors"
                    >
                      {addr.title || addr.governorate}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">الاسم الكامل <span className="text-[#fe9931]">*</span></label>
                <input type="text" required value={customerName} onChange={e => setCustomerName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">رقم الهاتف <span className="text-[#fe9931]">*</span></label>
                <input type="tel" required value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="01xxxxxxxxx"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">منطقة التوصيل <span className="text-[#fe9931]">*</span></label>
              <select
                required
                data-testid="select-governorate"
                value={governorate}
                onChange={e => {
                  setGovernorate(e.target.value);
                  setSelectedZoneId('');
                }}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:border-[#fe9931]"
              >
                <option value="">اختر منطقة التوصيل...</option>
                {effectiveGovernorates.map(g => {
                  const hasZones = activeShippingRules.some(
                    r => normalizeLocationMatchText(r.governorate) === normalizeLocationMatchText(g.name_ar)
                  );
                  const feeLabel = `${g.shipping_fee} ج.م`;
                  return (
                    <option key={g.name_ar} value={g.name_ar}>
                      {g.name_ar} ({hasZones ? `اختر النطاق يدوياً · ${feeLabel}` : `${feeLabel} — ${g.eta_days}`})
                    </option>
                  );
                })}
              </select>
            </div>

            {shippingDetails.availableZones.length > 0 && (
              <div
                data-testid="manual-zone-selector"
                className={`rounded-2xl border p-4 space-y-2.5 ${
                  shippingDetails.cityMissingForRules
                    ? 'border-amber-300 bg-amber-50/40'
                    : 'border-emerald-200 bg-emerald-50/30'
                }`}
              >
                <p className="text-xs font-extrabold text-[#252a31]">
                  اختر نطاق / مدينة التوصيل يدوياً لمحافظة {governorate} <span className="text-[#fe9931]">*</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {shippingDetails.availableZones.map(zone => {
                    const title = zone.zone_name || zone.label || zone.city_keywords;
                    const active = selectedZoneId === zone.id;
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        data-testid={`zone-option-${zone.id}`}
                        onClick={() => setSelectedZoneId(zone.id)}
                        className={`text-right px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition ${
                          active
                            ? 'bg-[#fe9931] text-white border-[#fe9931] font-extrabold shadow-sm'
                            : 'bg-white text-[#252a31] border-gray-200 hover:border-[#fe9931] font-bold'
                        }`}
                      >
                        <span>{title}</span>
                        <span>
                          {`${zone.shipping_fee} ج.م`}
                          {zone.eta_days ? ` (${zone.eta_days})` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">العنوان بالتفصيل <span className="text-[#fe9931]">*</span></label>
              <input type="text" required value={addressDetails} onChange={e => setAddressDetails(e.target.value)}
                placeholder="المدينة / الحي، اسم الشارع، رقم العمارة، الدور، علامة مميزة"
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]" />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">ملاحظات للمندوب (اختياري)</label>
              <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="اكتب أي ملاحظات لمندوب التوصيل (اختياري)"
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]" />
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-base text-[#252a31] flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-[#fe9931]" />
                <span>طريقة الدفع</span>
              </h2>
              {settings.payment_gateway_public?.configured && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">
                  دفع إلكتروني مؤمّن عبر {settings.payment_gateway_public.provider === 'paymob' ? 'Paymob' : 'Kashier'}
                </span>
              )}
            </div>

            {(() => {
              const gwMethods = settings.payment_gateway_public?.methods || { card: false, wallet: false, instapay: false };
              const gwName = settings.payment_gateway_public?.provider === 'paymob' ? 'Paymob' : 'Kashier';
              const options: Array<{
                id: PaymentMethod;
                title: string;
                sub?: string;
                badge?: string;
                disabled?: boolean;
              }> = [
                { id: 'cod', title: 'الدفع عند الاستلام' },
                {
                  id: 'card',
                  title: 'بطاقة بنكية (Visa / Mastercard / ميزة)',
                  sub: gwMethods.card
                    ? `دفع إلكتروني آمن مباشرة عبر ${gwName}`
                    : 'قريباً — جاهز للتفعيل فور ربط بوابة الدفع',
                  badge: gwMethods.card ? 'فوري أونلاين' : 'قريباً',
                  disabled: !gwMethods.card
                },
                {
                  id: 'vodafone_cash',
                  title: 'فودافون كاش / محافظ إلكترونية',
                  sub: gwMethods.wallet
                    ? `تحصيل فوري أونلاين عبر ${gwName}`
                    : `تحويل يدوي على ${settings.whatsapp_number || '01003732029'}`,
                  badge: gwMethods.wallet ? 'تأكيد تلقائي' : undefined
                },
                {
                  id: 'instapay',
                  title: 'إنستاباي (InstaPay)',
                  sub: 'غير متاح مؤقتاً — جاري التفعيل مع بوابة الدفع قريباً',
                  badge: 'خارج الخدمة حالياً',
                  disabled: true
                }
              ];

              const showManualRef = paymentMethod === 'vodafone_cash' && !gwMethods.wallet;
              const redirectOnline =
                (paymentMethod === 'card' && gwMethods.card) ||
                (paymentMethod === 'vodafone_cash' && gwMethods.wallet);

              return (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {options.map(m => (
                      <button
                        key={m.id}
                        type="button"
                        disabled={m.disabled}
                        onClick={() => !m.disabled && setPaymentMethod(m.id)}
                        className={`p-3.5 rounded-xl border text-right transition ${
                          m.disabled
                            ? 'border-gray-200 bg-gray-50 opacity-65 cursor-not-allowed'
                            : paymentMethod === m.id
                              ? 'border-[#fe9931] bg-[#fe9931]/5 shadow-sm'
                              : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <p className="font-bold text-sm text-[#252a31] flex items-center justify-between gap-2">
                          <span>{m.title}</span>
                          {m.badge ? (
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                                m.disabled ? 'bg-gray-200 text-gray-600' : 'bg-[#fe9931]/15 text-[#fe9931]'
                              }`}
                            >
                              {m.badge}
                            </span>
                          ) : (
                            paymentMethod === m.id && <CheckCircle2 className="w-4 h-4 text-[#fe9931] shrink-0" />
                          )}
                        </p>
                        {m.sub && <p className="text-xs text-gray-500 mt-1">{m.sub}</p>}
                      </button>
                    ))}
                  </div>

                  {redirectOnline && (
                    <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800 font-semibold">
                      سيتم تحويلك إلى صفحة الدفع المؤمّنة الخاصة بـ {gwName} لإدخال بيانات البطاقة أو إتمام الدفع وتأكيد طلبك تلقائياً.
                    </div>
                  )}

                  {showManualRef && (
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">رقم المرجع / الرقم المحول منه</label>
                      <input
                        type="text"
                        value={paymentReference}
                        onChange={e => setPaymentReference(e.target.value)}
                        placeholder="أدخل رقم العملية أو الرقم المحول منه"
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]"
                      />
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>

        {/* Summary */}
        <div className="lg:col-span-5 bg-white border border-gray-200 rounded-2xl p-6 space-y-4 sticky top-24">
          <h2 className="font-bold text-lg text-[#252a31]">ملخص طلبك</h2>
          <div className="max-h-64 overflow-y-auto divide-y divide-gray-100">
            {cart.map(item => {
              const freeQty = offerEvaluation?.freeUnitCountByLine?.[buildCartLineKey(item.product.id, item.selectedSize)] || 0;
              return (
              <div key={`${item.product.id}-${item.selectedSize || ''}`} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-[#252a31] truncate">{item.product.name_ar}</p>
                  <p className="text-xs text-gray-500">
                    {item.selectedSize ? `${item.selectedSize} × ` : 'الكمية: '}{item.quantity}
                    {freeQty > 0 && (
                      <span className="mr-2 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        منها {freeQty} مجاناً
                      </span>
                    )}
                  </p>
                </div>
                <span className="font-bold text-[#252a31] shrink-0">{formatEGP(item.unitPrice * item.quantity)}</span>
              </div>
              );
            })}
          </div>

          {offerEvaluation?.progress?.some(p => p.missingUnits > 0) && (
            <div className="p-3 rounded-xl bg-amber-50 border border-[#fe9931]/35 text-xs font-bold text-[#92400e] flex items-start gap-2">
              <Gift className="w-4 h-4 text-[#fe9931] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {offerEvaluation.progress.filter(p => p.missingUnits > 0).map(p => (
                  <p key={p.offer.id}>
                    أضف {p.missingUnits} قطعة أخرى
                    {p.offer.size_scope === 'specific' && p.offer.size_labels.length > 0 ? ` (${p.offer.size_labels.join(' / ')})` : ''}
                    {' '}للاستفادة من "{p.offer.title}"!
                  </p>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-gray-100 pt-3 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">المجموع الفرعي</span>
              <span className="font-bold">{formatEGP(cartSubtotal)}</span>
            </div>
            {cartDiscount > 0 && (
              <div className="space-y-1.5 rounded-xl bg-emerald-50 border border-emerald-200 p-2.5">
                {appliedOffers.map(ao => (
                  <div key={ao.offer_id} className="text-xs text-emerald-800">
                    <div className="flex justify-between font-bold gap-2">
                      <span>🎁 {ao.title}</span>
                      <span className="shrink-0">-{formatEGP(ao.discount_amount)}</span>
                    </div>
                    {ao.free_items.length > 0 && (
                      <p className="text-[11px] text-emerald-700 mt-0.5">
                        الهدية: {ao.free_items.map(fi => `${fi.name_ar}${fi.selected_size ? ` (${fi.selected_size})` : ''} × ${fi.quantity}`).join('، ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-gray-500">
                {selectedGov ? (
                  <>
                    مصاريف الشحن ({selectedGov.name_ar}
                    {shippingDetails.matchedRule
                      ? ` — ${shippingDetails.matchedRule.zone_name || shippingDetails.matchedRule.label || shippingDetails.matchedRule.city_keywords}`
                      : ''}
                    )
                  </>
                ) : (
                  'مصاريف الشحن'
                )}
              </span>
              <span className="font-bold">
                {!selectedGov ? 'اختر منطقة التوصيل' : formatEGP(shippingFee)}
              </span>
            </div>
            {vatRate > 0 && (
              <div className="flex justify-between">
                <span className="text-gray-500">ضريبة القيمة المضافة ({vatRate}%)</span>
                <span className="font-bold">{formatEGP(vatAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-[#252a31] pt-2 border-t border-gray-100">
              <span>الإجمالي</span>
              <span className="text-[#fe9931]">{formatEGP(total)}</span>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white font-bold text-sm transition disabled:opacity-60"
          >
            {submitting ? 'جاري تأكيد الطلب...' : 'تأكيد وإرسال الطلب'}
          </button>

          <p className="text-[11px] text-gray-400 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#fe9931]" />
            <span>يتم التحقق من الأسعار وتوافر المخزون تلقائياً لحظة التأكيد</span>
          </p>
        </div>
      </form>
    </main>
  );
};
