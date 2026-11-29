import React, { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Printer, X, FileText, ShieldCheck } from 'lucide-react';
import type { Order, StoreSettings } from '../types';
import { formatEGP } from '../utils/arabicNumbers';

interface Props {
  order: Order;
  settings: Partial<StoreSettings>;
  onClose: () => void;
}

export const EInvoiceModal: React.FC<Props> = ({ order, settings, onClose }) => {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://qamar-fragrances.com';
  const invoiceNumber = order.invoice_number || `INV-${String(order.order_number || order.id).replace(/^QMR-/, '')}`;
  const vatRate = Number(order.vat_rate ?? settings.vat_rate ?? 0) || 0;
  const vatAmount =
    Number(order.vat_amount) > 0
      ? Number(order.vat_amount)
      : vatRate > 0
        ? Math.round(Number(order.subtotal || 0) * (vatRate / 100) * 100) / 100
        : 0;
  const issuedDate = order.invoice_issued_at || order.created_at;

  const qrSvg = useMemo(() => {
    const verifyUrl = `${origin}/ar/orders/${encodeURIComponent(order.order_number)}`;
    const qrPayload = [
      `SELLER:${settings.legal_entity_name || settings.store_name_ar || 'قمر للعطور'}`,
      settings.tax_id ? `TAX:${settings.tax_id}` : '',
      settings.commercial_register ? `CR:${settings.commercial_register}` : '',
      `INV:${invoiceNumber}`,
      `TOTAL:${Number(order.total || 0).toFixed(2)} EGP`,
      vatAmount > 0 ? `VAT:${vatAmount.toFixed(2)}` : '',
      `DATE:${new Date(issuedDate).toISOString().slice(0, 10)}`,
      verifyUrl
    ]
      .filter(Boolean)
      .join(' | ');

    try {
      const qr = qrcode(0, 'M');
      qr.addData(qrPayload);
      qr.make();
      const count = qr.getModuleCount();
      const cells: string[] = [];
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            cells.push(`M${c},${r}h1v1h-1z`);
          }
        }
      }
      return { viewBox: `0 0 ${count} ${count}`, path: cells.join('') };
    } catch {
      return null;
    }
  }, [origin, order.order_number, order.total, invoiceNumber, issuedDate, vatAmount, settings]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="الفاتورة الإلكترونية"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        dir="rtl"
        className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-gray-200 overflow-hidden my-6 print:shadow-none print:border-none print:rounded-none"
      >
        <div className="px-6 py-4 bg-gray-50 border-b flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2 font-extrabold text-sm text-[#252a31]">
            <FileText className="w-5 h-5 text-[#b45309]" />
            <span>الفاتورة الإلكترونية #{invoiceNumber}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-1.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] font-extrabold text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة / حفظ PDF</span>
            </button>
            <button
              type="button"
              aria-label="إغلاق الفاتورة"
              onClick={onClose}
              className="w-8 h-8 rounded-full border border-gray-200 bg-white flex items-center justify-center text-gray-600 hover:text-black"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-6 text-xs text-[#252a31]">
          {/* Header: Seller & QR */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <img
                  src={settings.logo_url || '/qamar-images/626c06f2fe557fd9.webp'}
                  alt={settings.store_name_ar || 'قمر للعطور'}
                  className="h-10 w-auto object-contain"
                />
                <div>
                  <h2 className="text-base font-extrabold text-[#252a31]">
                    {settings.legal_entity_name || settings.store_name_ar || 'قمر للعطور — Qamar Fragrances'}
                  </h2>
                  <p className="text-[11px] text-gray-500">{settings.address_ar || 'المنصورة، مصر'}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] text-gray-600 pt-1">
                <span>الهاتف: <strong dir="ltr">{settings.phone || '+20 10 03732029'}</strong></span>
                {settings.commercial_register && (
                  <span>سجل تجاري: <strong>{settings.commercial_register}</strong></span>
                )}
                {settings.tax_id && (
                  <span>رقم التسجيل الضريبي: <strong dir="ltr">{settings.tax_id}</strong></span>
                )}
              </div>
            </div>

            {qrSvg && (
              <div className="flex flex-col items-center gap-1 bg-white border border-gray-200 rounded-2xl p-2.5 shrink-0">
                <svg
                  viewBox={qrSvg.viewBox}
                  className="w-24 h-24"
                  role="img"
                  aria-label="رمز الاستجابة السريع للتحقق من الفاتورة الإلكترونية"
                >
                  <rect width="100%" height="100%" fill="#ffffff" />
                  <path d={qrSvg.path} fill="#181b20" />
                </svg>
                <span className="text-[10px] font-bold text-gray-500 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-700" />
                  <span>QR فاتورة موثقة</span>
                </span>
              </div>
            )}
          </div>

          {/* Invoice & Buyer Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50 rounded-2xl p-4">
            <div className="space-y-1">
              <p className="font-extrabold text-[#252a31] mb-1">بيانات الفاتورة</p>
              <p>رقم الفاتورة: <strong dir="ltr">{invoiceNumber}</strong></p>
              <p>رقم الطلب: <strong dir="ltr">{order.order_number}</strong></p>
              <p>تاريخ الإصدار: <strong>{new Date(issuedDate).toLocaleString('ar-EG')}</strong></p>
              <p>حالة الدفع: <strong>{order.payment_status === 'paid' || order.payment_status === 'verified' ? 'مدفوعة' : 'عند الاستلام / قيد التحصيل'}</strong></p>
            </div>
            <div className="space-y-1">
              <p className="font-extrabold text-[#252a31] mb-1">بيانات العميل</p>
              <p>الاسم: <strong>{order.customer_name}</strong></p>
              <p>الهاتف: <strong dir="ltr">{order.customer_phone}</strong></p>
              <p>العنوان: <strong>{[order.governorate, order.city, order.address_details].filter(Boolean).join(' - ')}</strong></p>
            </div>
          </div>

          {/* Items Table */}
          <div className="border rounded-2xl overflow-hidden">
            <table className="w-full text-right text-xs">
              <thead className="bg-gray-100 text-gray-700 font-bold">
                <tr>
                  <th className="p-2.5">المنتج</th>
                  <th className="p-2.5">الحجم</th>
                  <th className="p-2.5">الكمية</th>
                  <th className="p-2.5">سعر الوحدة</th>
                  <th className="p-2.5 text-left">الإجمالي</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {order.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="p-2.5 font-bold">{item.product?.name_ar || 'عطر'}</td>
                    <td className="p-2.5 text-gray-600">{item.selectedSize || '-'}</td>
                    <td className="p-2.5">{item.quantity}</td>
                    <td className="p-2.5">{formatEGP(item.unitPrice)}</td>
                    <td className="p-2.5 text-left font-bold">{formatEGP(item.unitPrice * item.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-full sm:w-72 space-y-1.5 bg-gray-50 rounded-2xl p-4 border">
              <div className="flex justify-between">
                <span className="text-gray-600">المجموع الفرعي:</span>
                <span className="font-bold">{formatEGP(order.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">رسوم الشحن:</span>
                <span className="font-bold">{order.shipping_fee === 0 ? 'مجاني' : formatEGP(order.shipping_fee)}</span>
              </div>
              {vatRate > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-600">ضريبة القيمة المضافة ({vatRate}%):</span>
                  <span className="font-bold">{formatEGP(vatAmount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t text-sm font-extrabold text-[#252a31]">
                <span>الإجمالي المستحق:</span>
                <span className="text-[#b45309]">{formatEGP(order.total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
