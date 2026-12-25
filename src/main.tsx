import React from 'react';
import ReactDOM from 'react-dom/client';
import { initBotId } from 'botid/client/core';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/500.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import App from './App';
import './index.css';
import { initPwa } from './services/pwa';
import { initWebVitalsRum } from './utils/rum';
import { initClientWatchdog } from './utils/clientWatchdog';

const nativeFetch = typeof window !== 'undefined' && typeof window.fetch === 'function'
  ? window.fetch.bind(window)
  : undefined;

const isSearchEngineCrawler =
  typeof navigator !== 'undefined' &&
  /(googlebot|google-inspectiontool|adsbot-google|googleother|bingbot|applebot|google-structured-data-testing-tool)/i.test(
    navigator.userAgent || ''
  );

if (!isSearchEngineCrawler) {
  try {
    initBotId({
      protect: [
        { path: '/api/store', method: 'POST' },
        { path: '/api/media', method: 'POST' },
        { path: '/api/send-otp', method: 'POST' },
        { path: '/api/verify-otp', method: 'POST' },
        { path: '/api/google-auth', method: 'POST' }
      ]
    });
  } catch {}
}

if (typeof window !== 'undefined' && nativeFetch && window.fetch !== nativeFetch) {
  const botIdFetch = window.fetch;
  window.fetch = async (input, init) => {
    try {
      return await botIdFetch(input, init);
    } catch (err) {
      // Fall back to native fetch if BotID challenge script fails to load in a restricted in-app WebView
      if (
        (typeof Event !== 'undefined' && err instanceof Event) ||
        (err instanceof Error && /KPSDK/i.test(err.message))
      ) {
        return nativeFetch(input, init);
      }
      throw err;
    }
  };
}

initPwa(true);
if (!isSearchEngineCrawler) {
  initWebVitalsRum();
  initClientWatchdog();
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', event => {
    event.preventDefault();
    try {
      const last = Number(window.sessionStorage?.getItem('qamar_chunk_reload') || 0);
      if (Date.now() - last < 15_000) return;
      window.sessionStorage?.setItem('qamar_chunk_reload', String(Date.now()));
      const refreshTasks: Promise<unknown>[] = [
        fetch(window.location.href, { cache: 'reload' }).catch(() => {})
      ];
      document.querySelectorAll('script[src], link[rel="modulepreload"][href]').forEach(el => {
        const assetUrl = el.getAttribute('src') || el.getAttribute('href');
        if (assetUrl) refreshTasks.push(fetch(assetUrl, { cache: 'reload' }).catch(() => {}));
      });
      if ('caches' in window) {
        refreshTasks.push(
          caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))).catch(() => {})
        );
      }
      void Promise.all(refreshTasks).finally(() => window.location.reload());
      return;
    } catch {}
    window.location.reload();
  });
}

try {
  window.sessionStorage?.removeItem('qamar_boot_retry');
} catch {}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
