import React, { useMemo, useState } from 'react';
import { CheckCircle2, MessageCircle, Search, AlertTriangle, Clock, RotateCcw, FileText } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { neonDb } from '../services/neonDb';
import { formatEGP } from '../utils/arabicNumbers';
import { buildQamarOrderWhatsAppMessage, whatsappUrl } from '../utils/whatsappService';
import { EInvoiceModal } from '../components/EInvoiceModal';

export const OrderSuccess: React.FC = () => {
  const { currentOrder, orders, settings, navigate } = useStore();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState('');
  const [showInvoice, setShowInvoice] = useState(false);

  const urlPaymentState = useMemo(() => {
    if (typeof window === 'undefined') return { orderParam: '', paymentParam: '', reasonParam: '', retryToken: '' };
    const sp = new URLSearchParams(window.location.search);
    return {
      orderParam: (sp.get('order') || '').trim(),
      paymentParam: (sp.get('payment') || '').trim().toLowerCase(),
      reasonParam: (sp.get('reason') || '').trim(),
      retryToken: (sp.get('retry_token') || '').trim()
    };
  }, []);

  const displayOrder = useMemo(() => {
    if (urlPaymentState.orderParam) {
      const match = orders.find(
        o => o.order_number?.toUpperCase() === urlPaymentState.orderParam.toUpperCase()
      );
      if (match) return match;
    }
    return currentOrder;
  }, [currentOrder, orders, urlPaymentState.orderParam]);

  if (!displayOrder && !urlPaymentState.orderParam) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <p className="text-gray-500 mb-4">لم يتم العثور على طلب حالي.</p>
        <button type="button" onClick={() => navigate('home')} className="px-6 py-2.5 rounded-full bg-[#fe9931] text-white font-bold text-sm">
          العودة للرئيسية
        </button>
      </div>
    );
  }

  const orderNumber = displayOrder?.order_number || urlPaymentState.orderParam;
  const isGatewayPaid = urlPaymentState.paymentParam === 'paid' || displayOrder?.payment_status === 'paid' || displayOrder?.payment_status === 'verified';
  const isGatewayPending = urlPaymentState.paymentParam === 'pending';
  const isGatewayFailed = urlPaymentState.paymentParam === 'failed' || urlPaymentState.paymentParam === 'unverified';
  const canRetryOnline =
    Boolean(orderNumber) &&
    !isGatewayPaid &&
    displayOrder?.order_status !== 'cancelled' &&
    (isGatewayFailed || isGatewayPending || (displayOrder && displayOrder.payment_method !== 'cod'));

  const handleRetryPayment = async () => {
    if (!orderNumber || retrying) return;
    setRetrying(true);
    setRetryError('');
    try {
      const res = await neonDb.retryOrderPayment({
        orderNumber,
        token: urlPaymentState.retryToken || undefined,
        phone: displayOrder?.customer_phone || undefined
      });
      if (res?.checkoutUrl && typeof window !== 'undefined') {
        window.location.assign(res.checkoutUrl);
        return;
      }
      setRetryError('تعذر فتح صفحة الدفع حالياً. يمكنك التواصل معنا عبر واتساب.');
    } catch (err: any) {
      setRetryError(err?.message || 'تعذر إعادة محاولة الدفع. يمكنك المحاولة عبر تتبع الطلب أو واتساب.');
    } finally {
      setRetrying(false);
    }
  };

  const waLink = displayOrder
    ? whatsappUrl(settings.whatsapp_number, buildQamarOrderWhatsAppMessage(displayOrder))
    : whatsappUrl(settings.whatsapp_number, `مرحباً قمر للعطور، بخصوص الطلب رقم #${orderNumber}`);

  return (
    <main className="max-w-2xl mx-auto px-4 py-12">
      <div className="bg-white border border-gray-200 rounded-3xl p-8 text-center space-y-5">
        <div
          className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto ${
            isGatewayFailed
              ? 'bg-red-100 text-red-600'
              : isGatewayPending
                ? 'bg-amber-100 text-[#fe9931]'
                : 'bg-green-100 text-green-600'
          }`}
        >
          {isGatewayFailed ? (
            <AlertTriangle className="w-9 h-9" />
          ) : isGatewayPending ? (
            <Clock className="w-9 h-9" />
          ) : (
            <CheckCircle2 className="w-9 h-9" />
          )}
        </div>

        <h1 className="text-2xl font-extrabold text-[#252a31]">
          {isGatewayFailed
            ? 'لم يكتمل الدفع الإلكتروني بعد'
            : isGatewayPaid
              ? 'تم استلام طلبك والدفع الإلكتروني بنجاح!'
              : isGatewayPending
                ? 'طلبك مسجّل وجاري مراجعة عملية الدفع'
                : 'تم استلام طلبك بنجاح!'}
        </h1>
        <p className="text-sm text-gray-500">
          رقم طلبك هو <span data-allow-copy="true" className="font-bold text-[#fe9931] select-text" dir="ltr">{orderNumber}</span>
        </p>

        {isGatewayPaid ? (
          <p className="text-xs font-bold text-green-700 bg-green-50 border border-green-200 rounded-full px-4 py-1.5 inline-block">
            ✓ تم تأكيد الدفع الإلكتروني تلقائياً عبر بوابة الدفع وجاري تجهيز عطورك
          </p>
        ) : isGatewayFailed ? (
          <div className="space-y-2">
            {urlPaymentState.reasonParam && (
              <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-2 inline-block">
                سبب عدم إتمام الدفع: {urlPaymentState.reasonParam}
              </p>
            )}
            <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-2 inline-block">
              تم تسجيل طلبك ويمكنك تأكيد الدفع أو استكمال الطلب مباشرة عبر واتساب خدمة العملاء
            </p>
          </div>
        ) : (
          <p className="text-xs font-bold text-green-700 bg-green-50 border border-green-200 rounded-full px-4 py-1.5 inline-block">
            ✓ يتم إرسال رسالة تأكيد الطلب تلقائياً على رقم الواتساب المسجل
          </p>
        )}

        {displayOrder && (
          <div className="bg-gray-50 rounded-2xl p-4 text-right text-sm space-y-2">
            <div className="flex justify-between"><span className="text-gray-500">الاسم:</span><span className="font-bold">{displayOrder.customer_name}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">الهاتف:</span><span className="font-bold" dir="ltr">{displayOrder.customer_phone}</span></div>
            {Number(displayOrder.discount || 0) > 0 && (
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>🎁 خصم العروض:</span>
                <span>-{formatEGP(Number(displayOrder.discount))}</span>
              </div>
            )}
            <div className="flex justify-between"><span className="text-gray-500">الإجمالي:</span><span className="font-bold text-[#fe9931]">{formatEGP(displayOrder.total)}</span></div>
            {displayOrder.google_maps_url && (
              <div className="flex justify-between items-center pt-1">
                <span className="text-gray-500">موقع التوصيل:</span>
                <a href={displayOrder.google_maps_url} target="_blank" rel="noreferrer" className="text-xs font-bold text-[#fe9931] hover:underline">
                  عرض على خرائط جوجل ↗
                </a>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {canRetryOnline && (
            <button
              type="button"
              disabled={retrying}
              onClick={handleRetryPayment}
              className="px-6 py-3 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white font-bold text-sm flex items-center gap-2 shadow-sm disabled:opacity-60"
            >
              <RotateCcw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
              <span>{retrying ? 'جاري فتح بوابة الدفع...' : 'إعادة محاولة الدفع أونلاين الآن'}</span>
            </button>
          )}
          <a href={waLink} target="_blank" rel="noreferrer"
             className="px-6 py-3 rounded-full bg-[#25D366] hover:bg-[#1ebd5a] text-white font-bold text-sm flex items-center gap-2">
            <MessageCircle className="w-4 h-4" />
            <span>إرسال تفاصيل الطلب عبر واتساب</span>
          </a>
          {orderNumber && (
            <button type="button" onClick={() => navigate('order-details', { orderNumber })}
              className="px-6 py-3 rounded-full bg-[#252a31] text-[#fe9931] font-bold text-sm">
              عرض تفاصيل الطلب
            </button>
          )}
          {displayOrder && (
            <button
              type="button"
              onClick={() => setShowInvoice(true)}
              className="px-6 py-3 rounded-full border border-gray-300 bg-white hover:border-[#fe9931] text-[#252a31] font-bold text-sm flex items-center gap-2"
            >
              <FileText className="w-4 h-4 text-[#b45309]" />
              <span>الفاتورة الإلكترونية QR</span>
            </button>
          )}
          <button type="button" onClick={() => navigate('track-order')}
            className="px-6 py-3 rounded-full border border-gray-300 text-[#252a31] font-bold text-sm flex items-center gap-2">
            <Search className="w-4 h-4" />
            <span>تتبع الطلب</span>
          </button>
        </div>
        {retryError && (
          <p className="text-xs font-bold text-red-600">{retryError}</p>
        )}
      </div>
      {showInvoice && displayOrder && (
        <EInvoiceModal order={displayOrder} settings={settings} onClose={() => setShowInvoice(false)} />
      )}
    </main>
  );
};
