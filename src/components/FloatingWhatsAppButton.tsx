import React from 'react';
import { useStore } from '../context/StoreContext';
import { whatsappUrl } from '../utils/whatsappService';

export const FloatingWhatsAppButton: React.FC = () => {
  const { settings, currentTab, isProductStickyBarVisible, isMiniCartOpen } = useStore();

  if (currentTab === 'admin') return null;

  const bottomPositionClass =
    isMiniCartOpen && isProductStickyBarVisible
      ? 'bottom-[340px] md:bottom-24'
      : isMiniCartOpen
        ? 'bottom-[310px] md:bottom-6'
        : isProductStickyBarVisible
          ? 'bottom-[178px] md:bottom-24'
          : 'bottom-24 md:bottom-6';

  return (
    <a
      href={whatsappUrl(
        settings.whatsapp_number || settings.phone,
        'مرحباً قمر للعطور، أحتاج مساعدة أو استفسار بخصوص العطور'
      )}
      target="_blank"
      rel="noreferrer"
      data-testid="floating-whatsapp-btn"
      aria-label="تواصل معنا عبر واتساب"
      title="تواصل معنا عبر واتساب"
      className={`fixed left-4 md:left-6 ${bottomPositionClass} z-40 w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#25D366] hover:bg-[#1ebe57] text-white shadow-[0_8px_24px_rgba(37,211,102,0.4)] border-2 border-white flex items-center justify-center transition-all duration-300 hover:scale-105 active:scale-95`}
    >
      <svg viewBox="0 0 24 24" className="w-6 h-6 sm:w-7 sm:h-7" fill="currentColor" aria-hidden="true">
        <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.48-1.76-1.66-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.38-.02-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.69.62.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35Zm-5.42 7.4h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37A9.86 9.86 0 0 1 2.2 11.9c0-5.45 4.44-9.88 9.9-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.9 7c0 5.45-4.44 9.88-9.9 9.88Zm8.42-18.3A11.82 11.82 0 0 0 12.1 0C5.5 0 .14 5.36.14 11.95c0 2.1.55 4.16 1.6 5.97L0 24l6.23-1.63a11.93 11.93 0 0 0 5.87 1.5h.01c6.59 0 11.95-5.36 11.95-11.95 0-3.19-1.24-6.19-3.6-8.44Z" />
      </svg>
    </a>
  );
};
