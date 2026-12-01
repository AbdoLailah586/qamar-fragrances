import React, { useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { readStorage, writeStorage } from '../utils/browserStorage';

export const COOKIE_CONSENT_STORAGE_KEY = 'qamar_cookie_consent_v1';

export type CookieConsentChoice = 'accepted' | 'essential' | 'custom';

export interface CookieConsentPreferences {
  choice: CookieConsentChoice | null;
  essential: true;
  analytics: boolean;
  marketing: boolean;
}

export function getCookieConsentPreferences(): CookieConsentPreferences {
  const raw = readStorage(COOKIE_CONSENT_STORAGE_KEY);
  if (!raw) return { choice: 'accepted', essential: true, analytics: true, marketing: true };
  try {
    const parsed = JSON.parse(raw);
    const choice: CookieConsentChoice =
      parsed?.choice === 'accepted' || parsed?.choice === 'essential' || parsed?.choice === 'custom'
        ? parsed.choice
        : 'accepted';
    if (choice === 'accepted') {
      return { choice: 'accepted', essential: true, analytics: true, marketing: true };
    }
    if (choice === 'custom') {
      return {
        choice: 'custom',
        essential: true,
        analytics: Boolean(parsed?.analytics),
        marketing: Boolean(parsed?.marketing)
      };
    }
    return { choice: 'essential', essential: true, analytics: false, marketing: false };
  } catch {
    return { choice: 'accepted', essential: true, analytics: true, marketing: true };
  }
}

export function hasAnalyticsConsent(): boolean {
  return getCookieConsentPreferences().analytics;
}

export function hasMarketingConsent(): boolean {
  return getCookieConsentPreferences().marketing;
}

export function hasCookieConsent(): boolean {
  return Boolean(readStorage(COOKIE_CONSENT_STORAGE_KEY));
}

export function saveCookieConsent(
  choice: CookieConsentChoice,
  granular?: { analytics?: boolean; marketing?: boolean }
): boolean {
  const analytics = choice === 'accepted' ? true : choice === 'custom' ? Boolean(granular?.analytics) : false;
  const marketing = choice === 'accepted' ? true : choice === 'custom' ? Boolean(granular?.marketing) : false;
  const ok = writeStorage(
    COOKIE_CONSENT_STORAGE_KEY,
    JSON.stringify({ choice, essential: true, analytics, marketing, savedAt: new Date().toISOString() })
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('qamar-consent-updated', { detail: { choice, analytics, marketing } }));
  }
  return ok;
}

/** Auto-accepts cookie preferences on initial visit without blocking UI or showing a banner. */
export function ensureAutoCookieConsent(sessionId?: string): boolean {
  if (hasCookieConsent()) return false;
  const saved = saveCookieConsent('accepted');
  const isSearchBot =
    typeof navigator !== 'undefined' &&
    /(googlebot|google-inspectiontool|adsbot-google|googleother|bingbot|applebot)/i.test(navigator.userAgent || '');
  if (!isSearchBot && typeof fetch === 'function' && sessionId) {
    void fetch('/api/store', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'recordConsent',
        args: [{ sessionId, analytics: true, marketing: true }]
      })
    }).catch(() => {});
  }
  return saved;
}

export const CookieBanner: React.FC = () => {
  const { sessionId } = useStore();

  useEffect(() => {
    ensureAutoCookieConsent(sessionId);
  }, [sessionId]);

  return null;
};
