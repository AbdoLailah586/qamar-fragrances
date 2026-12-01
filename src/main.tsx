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
if (!isSearchEngineCrawler) initWebVitalsRum();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
