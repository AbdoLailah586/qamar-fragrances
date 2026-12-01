import React, { useState, useMemo, useEffect } from 'react';
import { Megaphone, Copy, Check, Link2, ExternalLink, RefreshCw, ShieldCheck, QrCode, Download, Printer } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { neonDb } from '../../services/neonDb';
import { buildProductAdUrl, buildStoreAdUrl, type AdPlatformSource } from '../../utils/adLinks';
import { normalizeMetaPixelId } from '../../utils/metaPixel';
import { normalizeGa4Id } from '../../utils/analytics';
import { buildQrSvgData, buildQrSvgMarkup } from '../../utils/qrSvg';
import type { StoreSettings } from '../../types';

interface Props {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
}

export const MarketingAdToolsCard: React.FC<Props> = ({ formSettings, setFormSettings }) => {
  const { products, collections } = useStore();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://qamar-fragrances.com';

  const [copiedKey, setCopiedKey] = useState<string>('');
  const [feedToken, setFeedToken] = useState<string>('');
  const [rotatingToken, setRotatingToken] = useState(false);
  const [adSource, setAdSource] = useState<AdPlatformSource>('facebook');
  const [adCampaign, setAdCampaign] = useState('');
  const [targetType, setTargetType] = useState<'home' | 'shop' | 'collection' | 'product'>('product');
  const [selectedCollection, setSelectedCollection] = useState(collections[0]?.handle || '');
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductHandle, setSelectedProductHandle] = useState(products[0]?.handle || '');

  useEffect(() => {
    neonDb.getMetaFeedConfig().then(cfg => {
      if (cfg?.token) setFeedToken(cfg.token);
    }).catch(() => {});
  }, []);

  const handleRotateFeedToken = async () => {
    setRotatingToken(true);
    try {
      const res = await neonDb.rotateMetaFeedToken();
      if (res?.token) setFeedToken(res.token);
    } finally {
      setRotatingToken(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {}
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(''), 2000);
  };

  const matchingProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = q
      ? products.filter(p => p.is_active !== false && `${p.name_ar} ${p.brand} ${p.handle}`.toLowerCase().includes(q))
      : products.filter(p => p.is_active !== false);
    return list.slice(0, 60);
  }, [products, productSearch]);

  const activeHandle = selectedProductHandle || matchingProducts[0]?.handle || '';
  const generatedAdUrl = useMemo(() => {
    if (targetType === 'product' && activeHandle) {
      return buildProductAdUrl({ origin, handle: activeHandle, source: adSource, medium: 'cpc', campaign: adCampaign });
    }
    if (targetType === 'collection' && selectedCollection) {
      return buildStoreAdUrl({ origin, path: `/ar/product/${encodeURIComponent(selectedCollection)}`, source: adSource, medium: 'cpc', campaign: adCampaign });
    }
    if (targetType === 'shop') {
      return buildStoreAdUrl({ origin, path: '/ar/shop', source: adSource, medium: 'cpc', campaign: adCampaign });
    }
    return buildStoreAdUrl({ origin, path: '/ar', source: adSource, medium: 'cpc', campaign: adCampaign });
  }, [origin, targetType, activeHandle, selectedCollection, adSource, adCampaign]);

  const tokenQuery = feedToken ? `?token=${encodeURIComponent(feedToken)}` : '';
  const csvFeedUrl = `${origin}/meta-feed.csv${tokenQuery}`;
  const xmlFeedUrl = `${origin}/meta-feed.xml${tokenQuery}`;
  const googleFeedUrl = `${origin}/google-merchant-feed.xml${tokenQuery}`;
  const sitemapUrl = `${origin}/sitemap.xml`;
  const storeQrUrl = origin.startsWith('http') ? origin : 'https://qamar-fragrances.com';
  const storeQrSvgData = useMemo(() => buildQrSvgData(storeQrUrl, 'H', 4), [storeQrUrl]);
  const pixelRaw = String(formSettings.meta_pixel_id || '');
  const pixelValid = !pixelRaw.trim() || Boolean(normalizeMetaPixelId(pixelRaw));
  const ga4Raw = String(formSettings.ga4_measurement_id || '');
  const ga4Valid = !ga4Raw.trim() || Boolean(normalizeGa4Id(ga4Raw));

  return (
    <div className="space-y-5">
      {/* 1. Meta Pixel + Catalog Feed */}
      <div className="bg-white border rounded-2xl p-6 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div>
            <h2 className="font-extrabold text-sm text-[#252a31] flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#fe9931]" />
              <span>إعدادات إعلانات فيسبوك وإنستجرام وكتالوج المنتجات (بدون Access Token)</span>
            </h2>
            <p className="text-[11px] text-gray-500 mt-0.5">
              أضف رقم الـ Pixel فقط (15-16 رقم) لتفعيل تتبع المشتريات والسلة تلقائياً في Meta Ads Manager، واستخدم روابط الكتالوج لسحب الـ 351 عطر بالصور والأسعار تلقائياً.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <label className="space-y-1 font-bold">
            <span>رقم Meta Pixel ID (بدون أي Access Token)</span>
            <input
              type="text"
              dir="ltr"
              data-testid="input-meta-pixel-id"
              value={formSettings.meta_pixel_id || ''}
              onChange={e => setFormSettings({ ...formSettings, meta_pixel_id: e.target.value })}
              placeholder="مثال: 123456789012345"
              className={`w-full px-3 py-2 border rounded-xl font-mono ${!pixelValid ? 'border-red-400' : ''}`}
            />
            {!pixelValid && <span className="text-[11px] text-red-600 font-normal block">أدخل أرقام الـ Pixel ID الصحيحة (10 إلى 20 رقم).</span>}
          </label>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-gray-50 border cursor-pointer font-bold">
            <input
              type="checkbox"
              checked={formSettings.meta_pixel_enabled !== false}
              onChange={e => setFormSettings({ ...formSettings, meta_pixel_enabled: e.target.checked })}
              className="accent-[#fe9931] w-4 h-4"
            />
            <span>تفعيل أحداث Pixel التلقائية (PageView · ViewContent · AddToCart · InitiateCheckout · Purchase)</span>
          </label>
        </div>

        {/* Google Analytics 4 & Search Console */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t pt-4">
          <label className="space-y-1 font-bold">
            <span>معرّف Google Analytics 4 (GA4)</span>
            <input
              type="text"
              dir="ltr"
              value={formSettings.ga4_measurement_id || ''}
              onChange={e => setFormSettings({ ...formSettings, ga4_measurement_id: e.target.value.toUpperCase() })}
              placeholder="G-XXXXXXXXXX"
              className={`w-full px-3 py-2 border rounded-xl font-mono ${!ga4Valid ? 'border-red-400' : ''}`}
            />
            {!ga4Valid && <span className="text-[11px] text-red-600 font-normal block">الصيغة الصحيحة تبدأ بـ G- متبوعة بأحرف وأرقام.</span>}
          </label>
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-gray-50 border cursor-pointer font-bold">
            <input
              type="checkbox"
              checked={formSettings.ga4_enabled !== false}
              onChange={e => setFormSettings({ ...formSettings, ga4_enabled: e.target.checked })}
              className="accent-[#fe9931] w-4 h-4"
            />
            <span>تفعيل Google Analytics 4 (يعمل فقط بعد موافقة العميل)</span>
          </label>
          <label className="space-y-1 font-bold">
            <span>رمز تحقق Google Search Console</span>
            <input
              type="text"
              dir="ltr"
              value={formSettings.gsc_verification_token || ''}
              onChange={e => setFormSettings({ ...formSettings, gsc_verification_token: e.target.value })}
              placeholder="google-site-verification content"
              className="w-full px-3 py-2 border rounded-xl font-mono"
            />
          </label>
        </div>

        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-extrabold text-[#252a31] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>روابط كتالوج المنتجات المحمية بتوكن سري لإعلانات Meta وGoogle Shopping:</span>
            </p>
            <button
              type="button"
              disabled={rotatingToken}
              onClick={() => void handleRotateFeedToken()}
              className="px-3 py-1 rounded-full bg-white hover:bg-gray-100 border border-amber-300 text-[#252a31] font-bold text-[11px] flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${rotatingToken ? 'animate-spin' : ''}`} />
              <span>توليد مفتاح حماية جديد</span>
            </button>
          </div>
          <p className="text-[11px] text-amber-900">
            الروابط محمية الآن بمفتاح سري (`token`) لمنع سحب الكتالوج عبر الويب سكرابينج؛ انسخ الرابط كاملاً وضعه داخل Meta Commerce Manager فقط.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-white border rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-gray-500">رابط Meta Catalog (CSV Scheduled Feed)</p>
                <p dir="ltr" className="font-mono text-[11px] text-[#252a31] truncate">{csvFeedUrl}</p>
              </div>
              <button
                type="button"
                data-testid="btn-copy-meta-csv"
                onClick={() => void copyText('csv', csvFeedUrl)}
                className="px-3 py-1.5 rounded-lg bg-[#fe9931] text-white font-bold shrink-0 flex items-center gap-1"
              >
                {copiedKey === 'csv' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'csv' ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            <div className="bg-white border rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-gray-500">رابط Meta & Google Merchant (XML Feed)</p>
                <p dir="ltr" className="font-mono text-[11px] text-[#252a31] truncate">{xmlFeedUrl}</p>
              </div>
              <button
                type="button"
                data-testid="btn-copy-meta-xml"
                onClick={() => void copyText('xml', xmlFeedUrl)}
                className="px-3 py-1.5 rounded-lg bg-[#252a31] text-white font-bold shrink-0 flex items-center gap-1"
              >
                {copiedKey === 'xml' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'xml' ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            <div className="bg-white border rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-gray-500">رابط Google Merchant Center XML</p>
                <p dir="ltr" className="font-mono text-[11px] text-[#252a31] truncate">{googleFeedUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => void copyText('google', googleFeedUrl)}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold shrink-0 flex items-center gap-1"
              >
                {copiedKey === 'google' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'google' ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            <div className="bg-white border rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-gray-500">خريطة الموقع لمحركات البحث (Sitemap XML)</p>
                <p dir="ltr" className="font-mono text-[11px] text-[#252a31] truncate">{sitemapUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => void copyText('sitemap', sitemapUrl)}
                className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-[#252a31] font-bold shrink-0 flex items-center gap-1"
              >
                {copiedKey === 'sitemap' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'sitemap' ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Ad Link Builder (Carousel Safe Encoded URLs) */}
      <div className="bg-white border rounded-2xl p-6 space-y-4 text-xs">
        <div className="border-b pb-3">
          <h2 className="font-extrabold text-sm text-[#252a31] flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#fe9931]" />
            <span>مولد روابط إعلانات الكاروسيل والسوشيال (روابط مشفّرة بالكامل بالحروف العربية + UTM)</span>
          </h2>
          <p className="text-[11px] text-gray-500 mt-0.5">
            انسخ رابط كل عطر أو قسم من هنا لضمان عدم وجود مسافات أو حروف عربية غير مشفرة داخل إعلانات Facebook & Instagram Carousel، مع إظهار المصدر تلقائياً في لوحة تحليلات الزوار.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="space-y-1 font-bold">
            <span>منصة الإعلان</span>
            <select value={adSource} onChange={e => setAdSource(e.target.value as AdPlatformSource)} className="w-full px-3 py-2 border rounded-xl bg-white">
              <option value="facebook">إعلان فيسبوك (Facebook Ads)</option>
              <option value="instagram">إعلان إنستجرام (Instagram Ads)</option>
              <option value="tiktok">إعلان تيك توك (TikTok Ads)</option>
              <option value="google">إعلان جوجل (Google Ads)</option>
            </select>
          </label>

          <label className="space-y-1 font-bold">
            <span>الصفحة المستهدفة</span>
            <select value={targetType} onChange={e => setTargetType(e.target.value as any)} className="w-full px-3 py-2 border rounded-xl bg-white">
              <option value="product">عطر محدد (لبطاقات Carousel)</option>
              <option value="home">الصفحة الرئيسية للمتجر</option>
              <option value="shop">صفحة جميع العطور</option>
              <option value="collection">مجموعة / تصنيف معين</option>
            </select>
          </label>

          <label className="space-y-1 font-bold">
            <span>اسم الحملة الإعلانية (اختياري)</span>
            <input
              type="text"
              value={adCampaign}
              onChange={e => setAdCampaign(e.target.value)}
              placeholder="مثال: winter_carousel_1"
              className="w-full px-3 py-2 border rounded-xl"
            />
          </label>
        </div>

        {targetType === 'collection' && (
          <label className="block space-y-1 font-bold">
            <span>اختر المجموعة</span>
            <select value={selectedCollection} onChange={e => setSelectedCollection(e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-white">
              {collections.map(c => (
                <option key={c.id} value={c.handle}>{c.title}</option>
              ))}
            </select>
          </label>
        )}

        {targetType === 'product' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 font-bold">
              <span>بحث سريع عن العطر</span>
              <input
                type="text"
                value={productSearch}
                onChange={e => setProductSearch(e.target.value)}
                placeholder="اكتب اسم العطر..."
                className="w-full px-3 py-2 border rounded-xl"
              />
            </label>
            <label className="space-y-1 font-bold">
              <span>اختر العطر المطلوب للإعلان</span>
              <select
                value={activeHandle}
                onChange={e => setSelectedProductHandle(e.target.value)}
                className="w-full px-3 py-2 border rounded-xl bg-white"
              >
                {matchingProducts.map(p => (
                  <option key={p.id} value={p.handle}>{p.name_ar} — {p.price} ج.م</option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="bg-gray-50 border rounded-2xl p-3.5 space-y-2">
          <p className="text-[11px] font-bold text-gray-500">الرابط المشفّر الجاهز للإعلان:</p>
          <div className="flex flex-wrap items-center gap-2">
            <input type="text" readOnly dir="ltr" data-testid="generated-ad-url-input" value={generatedAdUrl} className="flex-1 min-w-[220px] px-3 py-2 border rounded-xl bg-white font-mono text-[11px]" />
            <button
              type="button"
              data-testid="btn-copy-generated-ad-url"
              onClick={() => void copyText('generated', generatedAdUrl)}
              className="px-4 py-2 rounded-xl bg-[#fe9931] hover:bg-[#e88520] text-white font-bold flex items-center gap-1.5"
            >
              {copiedKey === 'generated' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedKey === 'generated' ? 'تم النسخ ✓' : 'نسخ الرابط'}</span>
            </button>
            {targetType === 'product' && activeHandle && (
              <a
                href={`${origin}/api/og-product?id=${encodeURIComponent(activeHandle)}`}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 rounded-xl border border-gray-300 bg-white font-bold text-[#252a31] flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>معاينة صورة فيسبوك</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* 3. Printable Store Website QR Code */}
      <div className="bg-white border rounded-2xl p-6 space-y-4 text-xs">
        <div className="border-b pb-3">
          <h2 className="font-extrabold text-sm text-[#252a31] flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#fe9931]" />
            <span>رمز QR رابط المتجر (للطباعة في المحل)</span>
          </h2>
          <p className="text-[11px] text-gray-500 mt-0.5">
            رمز استجابة سريع مباشر لرابط الموقع فقط (<span dir="ltr" className="font-mono">{storeQrUrl}</span>) جاهز للتحميل أو الطباعة ولصقه داخل المحل.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-5">
          {storeQrSvgData && (
            <div className="p-3 bg-white border border-gray-200 rounded-2xl shadow-xs shrink-0">
              <svg
                viewBox={storeQrSvgData.viewBox}
                className="w-36 h-36"
                role="img"
                aria-label="رمز QR لزيارة موقع قمر للعطور"
                shapeRendering="crispEdges"
              >
                <rect width="100%" height="100%" fill="#ffffff" />
                <path d={storeQrSvgData.path} fill="#111111" />
              </svg>
            </div>
          )}

          <div className="flex-1 space-y-3 text-center sm:text-right">
            <div>
              <p className="font-extrabold text-sm text-[#252a31]">{formSettings.store_name_ar || 'قمر للعطور'}</p>
              <p dir="ltr" className="font-mono text-xs text-gray-500 mt-0.5">{storeQrUrl}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <button
                type="button"
                onClick={() => {
                  const svg = buildQrSvgMarkup(storeQrUrl, 1200, 'H', 4);
                  if (!svg) return;
                  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'qamar-store-qr.svg';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:border-[#fe9931] text-[#252a31] font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل SVG</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const svg = buildQrSvgMarkup(storeQrUrl, 1200, 'H', 4);
                  if (!svg) return;
                  const img = new Image();
                  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
                  const svgUrl = URL.createObjectURL(blob);
                  img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 1200;
                    canvas.height = 1200;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                      ctx.fillStyle = '#ffffff';
                      ctx.fillRect(0, 0, 1200, 1200);
                      ctx.drawImage(img, 0, 0, 1200, 1200);
                      const a = document.createElement('a');
                      a.href = canvas.toDataURL('image/png');
                      a.download = 'qamar-store-qr.png';
                      a.click();
                    }
                    URL.revokeObjectURL(svgUrl);
                  };
                  img.src = svgUrl;
                }}
                className="px-4 py-2 rounded-xl bg-[#fe9931] hover:bg-[#e88520] text-white font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل PNG للطباعة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const svg = buildQrSvgMarkup(storeQrUrl, 900, 'H', 4);
                  if (!svg) return;
                  const w = window.open('', '_blank', 'width=720,height=900');
                  if (!w) return;
                  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>QR متجر قمر للعطور</title><style>body{font-family:Cairo,Tahoma,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#fff;color:#181b20}.card{border:3px solid #181b20;border-radius:28px;padding:36px 40px;text-align:center;max-width:440px}h1{margin:0 0 8px;font-size:28px}p{margin:0 0 20px;font-size:16px;color:#4f4335}.qr svg{width:300px;height:300px;display:block;margin:0 auto}.url{margin-top:16px;font-family:monospace;font-size:15px;font-weight:700;color:#b45309}@media print{body{padding:0}}</style></head><body><div class="card"><h1>قمر للعطور</h1><p>امسح الكود لزيارة موقعنا الإلكتروني</p><div class="qr">${svg}</div><div class="url" dir="ltr">${storeQrUrl}</div></div><script>window.onload=function(){setTimeout(function(){window.print();},150);};</script></body></html>`);
                  w.document.close();
                }}
                className="px-4 py-2 rounded-xl bg-[#252a31] hover:bg-black text-white font-bold flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-[#fe9931]" />
                <span>طباعة ملصق المحل</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
