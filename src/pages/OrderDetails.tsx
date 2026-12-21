import React, { useEffect, useState } from 'react';
import {
  Lock,
  ShieldAlert,
  Package,
  MapPin,
  CreditCard,
  RotateCcw,
  MessageCircle,
  Copy,
  Check,
  ArrowRight,
  Settings,
  CheckCircle2,
  FileText
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { neonDb } from '../services/neonDb';
import { formatEGP } from '../utils/arabicNumbers';
import { buildQamarOrderWhatsAppMessage, whatsappUrl } from '../utils/whatsappService';
import { EInvoiceModal } from '../components/EInvoiceModal';
import type { Order } from '../types';

const STATUS_STEPS: { key: string; label: string }[] = [
  { key: 'pending', label: 'قيد المراجعة' },
  { key: 'confirmed', label: 'تم التأكيد' },
  { key: 'processing', label: 'جاري التجهيز' },
  { key: 'shipped', label: 'تم الشحن' },
  { key: 'out_for_delivery', label: 'مع المندوب' },
  { key: 'delivered', label: 'تم التسليم' }
];

const PAYMENT_METHOD_AR: Record<string, string> = {
  cod: 'الدفع عند الاستلام',
  card: 'بطاقة بنكية (Visa / Mastercard / ميزة)',
  vodafone_cash: 'محفظة إلكترونية',
  instapay: 'إنستاباي InstaPay'
};

export const OrderDetails: React.FC = () => {
  const { user, sessionReady, canAccessAdmin, openAuthModal } = useAuth();
  const { selectedOrderNumber, settings, navigate } = useStore();

  const [order, setOrder] = useState<Order | null>(null);
  const [canAdminManage, setCanAdminManage] = useState(false);
  const [transaction, setTransaction] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [retrying, setRetrying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showInvoice, setShowInvoice] = useState(false);

  useEffect(() => {
    let active = true;
    if (!sessionReady) return;
    if (!selectedOrderNumber) {
      setLoading(false);
      setOrder(null);
      setStatusCode(404);
      setErrorMsg('لم يتم تحديد رقم الطلب.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    setStatusCode(null);
    neonDb
      .getOrderDetails(selectedOrderNumber)
      .then(res => {
        if (!active) return;
        setOrder(res.order);
        setCanAdminManage(Boolean(res.canAdminManage));
        setTransaction(res.transaction || null);
      })
      .catch((err: any) => {
        if (!active) return;
        setOrder(null);
        setStatusCode(err?.status || (!user ? 401 : 403));
        setErrorMsg(
          err?.message ||
            (!user
              ? 'يجب تسجيل الدخول بحساب صاحب الطلب أو فتح الرابط من المتصفح الذي أنشأ الطلب لعرض التفاصيل.'
              : 'غير مصرح لك بعرض تفاصيل هذا الطلب.')
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionReady, user?.id, selectedOrderNumber]);

  const currentUrlPath = typeof window !== 'undefined' ? window.location.pathname : '/ar/profile';

  if (loading || !sessionReady) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-16 text-center text-sm text-gray-500">
        جاري التحقق من صلاحية الوصول وعرض تفاصيل الطلب...
      </main>
    );
  }

  if (statusCode === 401 || !user) {
    return (
      <main className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-[#fe9931]/10 text-[#fe9931] flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8" />
        </div>
        <h1 className="text-xl font-extrabold text-[#252a31]">تفاصيل الطلب محمية</h1>
        <p className="text-sm text-gray-600 leading-relaxed">
          حفاظاً على خصوصية العملاء، يقتصر عرض تفاصيل الطلب <strong dir="ltr">{selectedOrderNumber}</strong> على <strong>صاحب حساب الطلب</strong> أو <strong>الإدارة</strong> فقط.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => openAuthModal('سجّل الدخول بحساب الطلب أو الإدارة لعرض التفاصيل', currentUrlPath)}
            className="px-6 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white text-sm font-bold"
          >
            تسجيل الدخول للمتابعة
          </button>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="px-6 py-2.5 rounded-full border border-gray-300 text-sm font-bold text-[#252a31]"
          >
            العودة للمتجر
          </button>
        </div>
      </main>
    );
  }

  if (errorMsg || !order) {
    return (
      <main className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h1 className="text-xl font-extrabold text-[#252a31]">غير مصرح بعرض هذا الطلب</h1>
        <p className="text-sm text-gray-600 leading-relaxed">{errorMsg || 'هذا الطلب غير متاح لهذا الحساب.'}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('profile')}
            className="px-6 py-2.5 rounded-full bg-[#252a31] text-white text-sm font-bold"
          >
            طلباتي
          </button>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="px-6 py-2.5 rounded-full border border-gray-300 text-sm font-bold text-[#252a31]"
          >
            العودة للرئيسية
          </button>
        </div>
      </main>
    );
  }

  const currentStepIdx = STATUS_STEPS.findIndex(s => s.key === order.order_status);
  const canRetryOnline =
    order.payment_method !== 'cod' &&
    order.payment_status !== 'paid' &&
    order.payment_status !== 'verified' &&
    order.order_status !== 'cancelled';

  const handleRetryPayment = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      const r = await neonDb.retryOrderPayment({
        orderNumber: order.order_number,
        phone: order.customer_phone
      });
      if (r?.checkoutUrl && typeof window !== 'undefined') {
        window.location.assign(r.checkoutUrl);
      }
    } finally {
      setRetrying(false);
    }
  };

  const copyOrderNum = async () => {
    try {
      await navigator.clipboard.writeText(order.order_number);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <main className="max-w-4xl mx-auto px-4 py-8 md:py-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate(canAccessAdmin ? 'admin' : 'profile', canAccessAdmin ? { adminSection: 'orders' } : undefined)}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-[#252a31]"
        >
          <ArrowRight className="w-4 h-4" />
          <span>{canAccessAdmin ? 'العودة لطلبات لوحة الإدارة' : 'العودة إلى حسابي'}</span>
        </button>

        {canAdminManage && (
          <button
            type="button"
            onClick={() => navigate('admin', { adminSection: 'orders', orderNumber: order.order_number })}
            className="px-4 py-2 rounded-full bg-[#252a31] text-[#fe9931] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>إدارة وتعديل الطلب بالداشبورد</span>
          </button>
        )}
      </div>

      {/* Header Card */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Package className="w-5 h-5 text-[#fe9931]" />
              <h1 className="text-xl md:text-2xl font-extrabold text-[#252a31]" dir="ltr">
                #{order.order_number}
              </h1>
              <button
                type="button"
                onClick={copyOrderNum}
                className="p-1.5 rounded-lg border border-gray-200 text-gray-500 hover:text-[#fe9931]"
                title="نسخ رقم الطلب"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="text-xs text-gray-500">
              تاريخ الطلب: {new Date(order.created_at).toLocaleString('ar-EG')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold ${
                order.order_status === 'cancelled'
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-[#fe9931]/10 text-[#fe9931] border border-[#fe9931]/30'
              }`}
            >
              {order.order_status === 'cancelled'
                ? 'طلب ملغي'
                : STATUS_STEPS[currentStepIdx]?.label || order.order_status}
            </span>
            <span
              className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold flex items-center gap-1 ${
                order.payment_status === 'paid' || order.payment_status === 'verified'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : order.payment_status === 'failed'
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-gray-100 text-gray-700'
              }`}
            >
              {(order.payment_status === 'paid' || order.payment_status === 'verified') && <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>
                {order.payment_status === 'paid' || order.payment_status === 'verified'
                  ? 'مدفوع ومؤكد'
                  : order.payment_status === 'failed'
                    ? 'فشل الدفع الإلكتروني'
                    : order.payment_method === 'cod'
                      ? 'الدفع عند الاستلام'
                      : 'بانتظار الدفع'}
              </span>
            </span>
          </div>
        </div>

        {/* Status Timeline */}
        {order.order_status !== 'cancelled' && (
          <div className="grid grid-cols-3 md:grid-cols-6 gap-2 pt-1">
            {STATUS_STEPS.map((st, idx) => {
              const reached = currentStepIdx >= idx;
              return (
                <div
                  key={st.key}
                  className={`p-2.5 rounded-xl border text-center text-[11px] font-bold transition ${
                    reached ? 'bg-[#fe9931]/10 border-[#fe9931]/40 text-[#252a31]' : 'bg-gray-50 border-gray-100 text-gray-400'
                  }`}
                >
                  <div className={`w-5 h-5 rounded-full mx-auto mb-1 flex items-center justify-center text-[10px] ${reached ? 'bg-[#fe9931] text-white' : 'bg-gray-200 text-gray-500'}`}>
                    {idx + 1}
                  </div>
                  {st.label}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Customer + Payment Info */}
      <div className="grid md:grid-cols-2 gap-5">
        <div className="bg-white border border-gray-200 rounded-3xl p-5 space-y-2.5 text-sm shadow-sm">
          <h2 className="font-extrabold text-[#252a31] flex items-center gap-2 text-base pb-2 border-b border-gray-100">
            <MapPin className="w-4 h-4 text-[#fe9931]" />
            <span>بيانات العميل والتوصيل</span>
          </h2>
          <p>العميل: <strong>{order.customer_name}</strong></p>
          <p>الهاتف: <strong dir="ltr">{order.customer_phone}</strong></p>
          {order.customer_whatsapp && (
            <p>واتساب: <strong dir="ltr">{order.customer_whatsapp}</strong></p>
          )}
          {order.customer_email && (
            <p>البريد الإلكتروني: <strong dir="ltr">{order.customer_email}</strong></p>
          )}
          <p className="text-gray-600">
            العنوان: {order.governorate}{order.city ? ` - ${order.city}` : ''} - {order.address_details}
          </p>
          {order.notes && <p className="text-xs bg-amber-50 p-2.5 rounded-xl text-amber-900">ملاحظات: {order.notes}</p>}
          {order.google_maps_url && (
            <a
              href={order.google_maps_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#fe9931] hover:underline pt-1"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>فتح موقع التوصيل على خرائط جوجل ↗</span>
            </a>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-3xl p-5 space-y-2.5 text-sm shadow-sm">
          <h2 className="font-extrabold text-[#252a31] flex items-center gap-2 text-base pb-2 border-b border-gray-100">
            <CreditCard className="w-4 h-4 text-[#fe9931]" />
            <span>ملخص الفاتورة والدفع</span>
          </h2>
          <p>طريقة الدفع: <strong>{PAYMENT_METHOD_AR[order.payment_method] || order.payment_method}</strong></p>
          {order.payment_reference && (
            <p className="text-xs text-gray-600">المرجع: <strong dir="ltr">{order.payment_reference}</strong></p>
          )}
          {canAdminManage && transaction && (
            <div className="p-3 rounded-xl bg-gray-50 border text-xs space-y-1">
              <div className="font-bold text-[#252a31]">تفاصيل بوابة الدفع (للإدارة):</div>
              <div>المزود: <strong>{String(transaction.provider || '').toUpperCase()}</strong> • الحالة: <strong>{transaction.status}</strong></div>
              {transaction.response_code && <div>كود الرد: <code dir="ltr">{transaction.response_code}</code></div>}
              {transaction.failure_reason && <div className="text-red-600 font-bold">سبب الفشل: {transaction.failure_reason}</div>}
            </div>
          )}
          <div className="pt-2 border-t border-gray-100 space-y-1 text-xs text-gray-600">
            <div className="flex justify-between"><span>المجموع الفرعي:</span><span>{formatEGP(order.subtotal)}</span></div>
            {Number(order.discount || 0) > 0 && (
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>
                  🎁 خصم العروض
                  {Array.isArray(order.applied_offers) && order.applied_offers.length > 0
                    ? ` (${order.applied_offers.map(o => o.title).join('، ')})`
                    : ''}
                  :
                </span>
                <span>-{formatEGP(Number(order.discount))}</span>
              </div>
            )}
            <div className="flex justify-between"><span>رسوم الشحن:</span><span>{formatEGP(order.shipping_fee)}</span></div>
            {Number(order.vat_rate || 0) > 0 && (
              <div className="flex justify-between">
                <span>ضريبة القيمة المضافة ({order.vat_rate}%):</span>
                <span>{formatEGP(Number(order.vat_amount || 0))}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-[#252a31] pt-1">
              <span>الإجمالي:</span>
              <span className="text-[#fe9931]">{formatEGP(order.total)}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowInvoice(true)}
              className="px-4 py-2 rounded-full bg-[#252a31] hover:bg-black text-white text-xs font-bold flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5 text-[#fe9931]" />
              <span>الفاتورة الإلكترونية QR</span>
            </button>
            {canRetryOnline && (
              <button
                type="button"
                disabled={retrying}
                onClick={handleRetryPayment}
                className="px-4 py-2 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white text-xs font-bold flex items-center gap-1.5"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                <span>{retrying ? 'جاري الفتح...' : 'إعادة محاولة الدفع الآن'}</span>
              </button>
            )}
            <a
              href={whatsappUrl(settings.whatsapp_number, buildQamarOrderWhatsAppMessage(order))}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 rounded-full bg-[#25D366] hover:bg-[#1ebd5a] text-white text-xs font-bold flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>تواصل بخصوص الطلب</span>
            </a>
          </div>
        </div>
      </div>

      {/* Items List */}
      <div className="bg-white border border-gray-200 rounded-3xl p-5 space-y-3 shadow-sm">
        <h2 className="font-extrabold text-[#252a31] text-base">المنتجات المطلوبة ({order.items?.length || 0})</h2>
        <div className="divide-y divide-gray-100">
          {(order.items || []).map((item, idx) => (
            <div key={idx} className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={item.product?.images?.[0] || '/qamar-images/626c06f2fe557fd9.webp'}
                  alt={item.product?.name_ar || ''}
                  className="w-14 h-14 rounded-xl object-cover bg-gray-100 border border-gray-100 shrink-0"
                />
                <div>
                  <p className="font-bold text-sm text-[#252a31]">{item.product?.name_ar || 'منتج'}</p>
                  <p className="text-xs text-gray-500">
                    {item.selectedSize ? `الحجم: ${item.selectedSize} • ` : ''}الكمية: {item.quantity}
                  </p>
                </div>
              </div>
              <div className="text-sm font-extrabold text-[#fe9931] whitespace-nowrap">
                {formatEGP(Number(item.unitPrice || 0) * Number(item.quantity || 1))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {showInvoice && (
        <EInvoiceModal order={order} settings={settings} onClose={() => setShowInvoice(false)} />
      )}
    </main>
  );
};
