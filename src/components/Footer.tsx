import React from 'react';
import { useStore } from '../context/StoreContext';
import { InstallAppButton } from './PwaControls';
import { SocialIconLinks } from './SocialIcons';
import { formatPhoneDisplay, toTelHref } from '../utils/arabicNumbers';

export const Footer: React.FC = () => {
  const { settings, navigate } = useStore();

  return (
    <footer className="bg-white border-t border-[#eaeaea] mt-12 md:mt-16 pt-10 pb-24 md:py-12 px-4">
      <div className="max-w-[1320px] mx-auto flex flex-col items-center justify-center gap-6 text-center">
        <button type="button" onClick={() => navigate('home')} className="focus:outline-none">
          <img
            src={settings.logo_url || '/qamar-images/626c06f2fe557fd9.webp'}
            alt="Qamar Fragrances"
            className="h-20 w-auto object-contain mx-auto"
          />
        </button>

        <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-8 text-sm font-semibold text-[#252a31]">
          <a href="/ar" onClick={e => { e.preventDefault(); navigate('home'); }} className="hover:text-[#fe9931] transition">
            الرئيسية
          </a>
          <a href="/ar/shop" onClick={e => { e.preventDefault(); navigate('shop', { category: 'all', search: '' }); }} className="hover:text-[#fe9931] transition">
            تسوّق
          </a>
          <a href="/ar/categories" onClick={e => { e.preventDefault(); navigate('categories'); }} className="hover:text-[#fe9931] transition">
            الأقسام
          </a>
          <a href="/ar/contact-us" onClick={e => { e.preventDefault(); navigate('contact'); }} className="hover:text-[#fe9931] transition">
            تواصل معنا
          </a>
          <a href="/ar/track-order" onClick={e => { e.preventDefault(); navigate('track-order'); }} className="hover:text-[#fe9931] transition">
            تتبع طلبك
          </a>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-semibold text-gray-600">
          <a href="/ar/terms" onClick={e => { e.preventDefault(); navigate('terms'); }} className="hover:text-[#b45309] transition">
            شروط الاستخدام
          </a>
          <a href="/ar/privacy" onClick={e => { e.preventDefault(); navigate('privacy'); }} className="hover:text-[#b45309] transition">
            سياسة الخصوصية
          </a>
          <a href="/ar/refund" onClick={e => { e.preventDefault(); navigate('refund'); }} className="hover:text-[#b45309] transition">
            الاستبدال والاسترجاع
          </a>
          <a href="/ar/shipping" onClick={e => { e.preventDefault(); navigate('shipping'); }} className="hover:text-[#b45309] transition">
            الشحن والتوصيل
          </a>
          <a href="/ar/report-breach" onClick={e => { e.preventDefault(); navigate('report-breach'); }} className="hover:text-red-700 transition">
            الإبلاغ عن حادث أمني
          </a>
          <a href="/ar/unsubscribe" onClick={e => { e.preventDefault(); navigate('unsubscribe'); }} className="hover:text-[#b45309] transition">
            إلغاء الاشتراك التسويقي
          </a>
        </div>

        <SocialIconLinks variant="footer" />

        <InstallAppButton />

        <div className="space-y-1.5 text-xs text-gray-500">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <span>{settings.address_ar}</span>
            {settings.phone && (
              <>
                <span aria-hidden="true">•</span>
                <a
                  href={toTelHref(settings.phone)}
                  dir="ltr"
                  style={{ unicodeBidi: 'isolate' }}
                  data-testid="footer-phone-link"
                  className="inline-block font-bold text-[#252a31] hover:text-[#fe9931] tracking-wide transition"
                >
                  {formatPhoneDisplay(settings.phone)}
                </a>
              </>
            )}
            {settings.email && (
              <>
                <span aria-hidden="true">•</span>
                <a
                  href={`mailto:${settings.email}`}
                  dir="ltr"
                  className="inline-block font-semibold text-[#252a31] hover:text-[#fe9931] transition"
                >
                  {settings.email}
                </a>
              </>
            )}
          </div>
          {(settings.legal_entity_name || settings.commercial_register || settings.tax_id) && (
            <p className="text-[11px] text-gray-500 font-semibold">
              {settings.legal_entity_name ? `${settings.legal_entity_name} • ` : ''}
              {settings.commercial_register ? `سجل تجاري: ${settings.commercial_register}` : ''}
              {settings.commercial_register && settings.tax_id ? ' • ' : ''}
              {settings.tax_id ? `بطاقة ضريبية: ${settings.tax_id}` : ''}
            </p>
          )}
        </div>
      </div>
    </footer>
  );
};
