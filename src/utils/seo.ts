import type { FragranceNotesEntry, Product, StoreSettings } from '../types';
import { buildArabicTransliterationHint, buildRichProductSeoDescription } from './seoText.js';
import { resolveStoreMapsUrl } from './storeLocation.js';

export interface PageSeoPayload {
  title: string;
  description: string;
  path?: string;
  image?: string;
  type?: 'website' | 'product';
  productMeta?: {
    id: string;
    brand?: string;
    availability?: 'in stock' | 'out of stock';
    priceAmount?: number;
    priceCurrency?: string;
  };
  jsonLd?: Record<string, any> | Record<string, any>[];
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLd(data?: Record<string, any> | Record<string, any>[]) {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('qamar-dynamic-jsonld');
  if (!data) {
    existing?.remove();
    return;
  }
  const script = existing || document.createElement('script');
  script.id = 'qamar-dynamic-jsonld';
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(data);
  if (!existing) document.head.appendChild(script);
}

/** Synchronize document title, OpenGraph tags, canonical URL, and JSON-LD rich schema for Google Search. */
export function applyPageSeo(payload: PageSeoPayload) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const origin = window.location.origin;
  const canonicalUrl = `${origin}${payload.path || window.location.pathname}`;
  const imageUrl = payload.image
    ? payload.image.startsWith('http')
      ? payload.image
      : `${origin}${payload.image}`
    : `${origin}/qamar-images/626c06f2fe557fd9.webp`;

  document.title = payload.title;
  upsertCanonical(canonicalUrl);
  upsertMeta('name', 'description', payload.description);
  upsertMeta('property', 'og:site_name', 'قمر للعطور');
  upsertMeta('property', 'og:type', payload.type || 'website');
  upsertMeta('property', 'og:title', payload.title);
  upsertMeta('property', 'og:description', payload.description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', imageUrl);
  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', payload.title);
  upsertMeta('name', 'twitter:description', payload.description);
  upsertMeta('name', 'twitter:image', imageUrl);
  if (payload.type === 'product' && payload.productMeta?.id) {
    upsertMeta('property', 'product:retailer_item_id', payload.productMeta.id);
    upsertMeta('property', 'product:brand', payload.productMeta.brand || 'Qamar Fragrances');
    upsertMeta('property', 'product:availability', payload.productMeta.availability || 'in stock');
    upsertMeta('property', 'product:condition', 'new');
    if (Number.isFinite(Number(payload.productMeta.priceAmount))) {
      upsertMeta('property', 'product:price:amount', String(payload.productMeta.priceAmount));
      upsertMeta('property', 'product:price:currency', payload.productMeta.priceCurrency || 'EGP');
    }
  }
  upsertJsonLd(payload.jsonLd);
}

export function buildStoreJsonLd(origin: string, settings: Partial<StoreSettings>) {
  const storeName = settings.store_name_ar || 'قمر للعطور';
  const storeMapsUrl = resolveStoreMapsUrl(settings);
  const sameAs = (settings.social_links || [])
    .map(s => s.link)
    .filter(l => typeof l === 'string' && l.startsWith('http'));

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Store',
      name: storeName,
      alternateName: ['Qamar Fragrances', 'قمر للعطور - Qamar Fragrances'],
      url: `${origin}/`,
      logo: `${origin}/pwa/icon-512.png`,
      image: `${origin}${settings.hero_image || '/qamar-images/a182f7810c27ec59.webp'}`,
      description: settings.tagline_ar || 'عطور محاكاة بجودة مطابقة للأوريجينال - قمر للعطور',
      telephone: settings.phone || '+201003732029',
      email: settings.email || 'qamaraboalnaga@gmail.com',
      hasMap: storeMapsUrl,
      currenciesAccepted: 'EGP',
      priceRange: '$$',
      openingHours: 'Mo-Su 00:00-23:59',
      openingHoursSpecification: [
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
          opens: '00:00',
          closes: '23:59'
        }
      ],
      areaServed: { '@type': 'Country', name: 'Egypt' },
      address: {
        '@type': 'PostalAddress',
        streetAddress: settings.address_ar || 'شارع الإمام محمد عبده - المنصورة',
        addressLocality: 'المنصورة',
        addressRegion: 'الدقهلية',
        addressCountry: 'EG'
      },
      sameAs
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: storeName,
      alternateName: ['Qamar Fragrances'],
      url: `${origin}/`,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${origin}/ar/shop?q={search_term_string}`,
        'query-input': 'required name=search_term_string'
      }
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'ما هو متجر قمر للعطور في مصر؟',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'قمر للعطور (Qamar Fragrances) هو متجر متخصص في عطور المحاكاة الفاخرة المطابقة للأوريجينال وعطور النيش والزيوت العطرية والفواحات في مصر بأسعار بالجنيه المصري، مع فرع فعلي في المنصورة.'
          }
        },
        {
          '@type': 'Question',
          name: 'أين يقع فرع قمر للعطور؟',
          acceptedAnswer: {
            '@type': 'Answer',
            text: `${settings.address_ar || 'المنصورة - شارع الإمام محمد عبده - في مقدمة شارع المدارس'} — مفتوح طوال أيام الأسبوع 24 ساعة لتجربة العطور مباشرة داخل المحل.`
          }
        },
        {
          '@type': 'Question',
          name: 'ما هي الأحجام المتوفرة في قمر للعطور؟',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'تتوفر العطور بتقسيمات وأحجام متعددة: 5ml و10ml و30ml و50ml و100ml بالإضافة إلى عطور في الباكينج الأوريجينال.'
          }
        },
        {
          '@type': 'Question',
          name: 'ما هي طرق الدفع والشحن المتاحة في مصر؟',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'نوفر الشحن السريع لجميع محافظات مصر مع الدفع عند الاستلام أو إلكترونياً عبر فيزا وماستركارد وميزة وفودافون كاش.'
          }
        }
      ]
    }
  ];
}

export function buildProductJsonLd(
  origin: string,
  product: Product,
  settings: Partial<StoreSettings>,
  reviews: any[] = [],
  selectedVariant?: { label?: string; size?: string; price?: number } | null,
  notesEntry?: FragranceNotesEntry | null
) {
  const imgs = (product.images?.length ? product.images : ['/qamar-images/626c06f2fe557fd9.webp']).map(img =>
    img.startsWith('http') ? img : `${origin}${img}`
  );
  const productUrl = `${origin}/ar/product/all/${encodeURIComponent(product.handle)}`;
  const prices = (product.variants || []).map(v => Number(v.price)).filter(n => Number.isFinite(n) && n > 0);
  const lowPrice = prices.length ? Math.min(...prices) : Number(product.price || 0);
  const highPrice = prices.length ? Math.max(...prices) : Number(product.price || 0);
  const selectedPrice = selectedVariant && Number(selectedVariant.price) > 0 ? Number(selectedVariant.price) : null;
  const selectedSize = String(selectedVariant?.label || selectedVariant?.size || '').trim();
  const approvedReviews = reviews.filter(r => r.status === 'approved' && Number(r.rating) >= 1 && Number(r.rating) <= 5);
  const arabicHint = buildArabicTransliterationHint(product);
  const altNames = [
    product.name_en && product.name_en !== product.name_ar ? product.name_en : '',
    arabicHint ? `عطر ${arabicHint}` : ''
  ].filter(Boolean);
  const richDescription = buildRichProductSeoDescription(
    product,
    notesEntry || null,
    settings.store_name_ar || 'قمر للعطور'
  ).slice(0, 260);

  const schema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name_ar,
    alternateName: altNames.length === 1 ? altNames[0] : altNames.length > 1 ? altNames : undefined,
    url: productUrl,
    mainEntityOfPage: productUrl,
    description: richDescription,
    productID: product.id,
    sku: product.sku || product.id,
    image: imgs,
    brand: {
      '@type': 'Brand',
      name: product.brand || 'Qamar Fragrances'
    },
    category: product.category,
    offers:
      !selectedPrice && prices.length > 1 && lowPrice !== highPrice
        ? {
            '@type': 'AggregateOffer',
            url: productUrl,
            priceCurrency: 'EGP',
            lowPrice,
            highPrice,
            offerCount: prices.length,
            availability: product.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            seller: { '@type': 'Organization', name: settings.store_name_ar || 'قمر للعطور' }
          }
        : {
            '@type': 'Offer',
            url: selectedPrice && selectedSize ? `${productUrl}?size=${encodeURIComponent(selectedSize)}` : productUrl,
            priceCurrency: 'EGP',
            price: selectedPrice ?? lowPrice,
            availability: product.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            seller: { '@type': 'Organization', name: settings.store_name_ar || 'قمر للعطور' }
          }
  };

  if (approvedReviews.length > 0) {
    const avg = approvedReviews.reduce((s, r) => s + Number(r.rating || 5), 0) / approvedReviews.length;
    schema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: Number(avg.toFixed(1)),
      reviewCount: approvedReviews.length
    };
  }

  return [
    schema,
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${origin}/ar` },
        { '@type': 'ListItem', position: 2, name: 'المتجر', item: `${origin}/ar/shop` },
        { '@type': 'ListItem', position: 3, name: product.name_ar, item: productUrl }
      ]
    }
  ];
}
