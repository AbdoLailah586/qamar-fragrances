import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import type { Product, CartItem, Order, StoreCollection, StoreSettings, ProductVariant, BundleOffer, AppliedBundleOffer } from '../types';
import { neonDb } from '../services/neonDb';
import { useAuth } from './AuthContext';
import { deviceIsOnline, readOfflineCatalog, saveOfflineCatalog } from '../services/offlineCatalog';
import { readStorage, writeStorage, readStoredArray, readStoredJson, writeStoredJson } from '../utils/browserStorage';
import { getOrCaptureVisitorAttribution, type VisitorAttribution } from '../utils/visitorAttribution';
import { applyPageSeo, buildStoreJsonLd } from '../utils/seo';
import { initMetaPixel, normalizeMetaPixelId, trackMetaEvent } from '../utils/metaPixel';
import { applyGoogleSiteVerificationMeta, initGa4, normalizeGa4Id, trackGa4Event } from '../utils/analytics';
import { hasAnalyticsConsent, hasMarketingConsent } from '../components/CookieBanner';
import { normalizeProductPricing } from '../utils/pricing';
import { evaluateBundleOffers, normalizeBundleOffers, type BundleOfferEvaluation } from '../utils/bundleOffers';
import { DEFAULT_STORE_MAPS_URL } from '../utils/storeLocation.js';

export type AppTab =
  | 'home'
  | 'shop'
  | 'categories'
  | 'wishlist'
  | 'product'
  | 'contact'
  | 'cart'
  | 'checkout'
  | 'order-success'
  | 'order-details'
  | 'track-order'
  | 'profile'
  | 'admin'
  | 'terms'
  | 'privacy'
  | 'refund'
  | 'shipping'
  | 'reset-password'
  | 'unsubscribe'
  | 'report-breach';

const defaultSettings: StoreSettings = {
  store_name: 'Qamar Fragrances',
  store_name_ar: 'قمر للعطور',
  tagline_ar: 'نحن علامة متخصصة في تقديم عطور تجمع بين الفخامة والثبات والهوية المميزة، بنفحات مختارة بعناية تناسب مختلف الأذواق والمناسبات، أثرًا يدوم مع كل حضور',
  logo_url: '/qamar-images/626c06f2fe557fd9.webp',
  favicon_url: '/pwa/favicon-144.png',
  primary_color: '#fe9931',
  ink_normal: '#4f4335',
  ink_subdued: '#585757',
  whatsapp_number: '201003732029',
  phone: '+20 10 03732029',
  email: 'qamaraboalnaga@gmail.com',
  address_ar: 'المنصورة - شارع الإمام محمد عبده - فى مقدمة شارع المدارس',
  store_maps_url: DEFAULT_STORE_MAPS_URL,
  shipping_fee: 60,
  social_links: [
    { name: 'facebook', link: 'https://web.facebook.com/QamarPerfu/' },
    { name: 'instagram', link: 'https://www.instagram.com/qamar_fragrances' },
    { name: 'whatsapp', link: 'http://wa.me/+201003732029' },
    { name: 'tiktok', link: 'https://www.tiktok.com/@qamaraboalnaga' }
  ],
  hero_heading: 'عطور محاكاة بجودة مطابقة للأوريجينال',
  hero_subheading: 'في قمر للعطور نؤمن أن العطر ليس مجرد رائحة، بل هو انعكاس للشخصية ولمسة تترك أثرًا في كل مكان. لذلك نصنع عطورًا تجمع بين الفخامة والثبات والتفاصيل الراقية.',
  hero_image: '/qamar-images/a182f7810c27ec59.webp',
  hero_mobile_image: '/qamar-images/66b77b422345ca7e.webp',
  collections_heading: 'مجوعاتنا المميزة لك',
  featured_heading: 'عطورنا الفائقة',
  announcement_enabled: false,
  announcement_text: 'لا تنسى السؤال عن عروضنا المستمرة',
  bundle_offers: []
};

const defaultCollections: StoreCollection[] = [
  { id: 'ProductCollection_cmov7nblb05st01ye091yfvxs', handle: 'عطور-رجالى-ديزاينر', title: 'عطور رجالى ديزاينر', image: '/qamar-images/9fafdf14cb15c244.webp', sort_order: 0, products_count: 88 },
  { id: 'ProductCollection_cmov7nblb05su01yeaa6ydqpa', handle: 'عطور-نيش-وعطور-عربية-للجنسين', title: 'عطور نيش وعطور عربية للجنسين', image: '/qamar-images/a752eeaaacea505d.webp', sort_order: 1, products_count: 189 },
  { id: 'ProductCollection_cmov7nblb05sv01yeaeuyhoo1', handle: 'عطور-نسائى-ديزاينر', title: 'عطور نسائى ديزاينر', image: '/qamar-images/511670dfe402e0ad.webp', sort_order: 2, products_count: 81 },
  { id: 'ProductCollection_cmov7nblb05sw01ye9gqp3put', handle: 'مسك-الخام-زيوت-عطرية', title: 'مسك الخام & زيوت عطرية', image: '/qamar-images/5b5ed81b61260783.webp', sort_order: 3, products_count: 7 },
  { id: 'ProductCollection_cmov7nblb05sx01ye9ehdhxtx', handle: 'بادى-سبلاش-لوشن-للجسم', title: 'بادي سبلاش & بادي لوشن & بادي أويل (زيت الجسم)', image: '/qamar-images/2ad169d5e0b8b2aa.webp', sort_order: 4, products_count: 6 },
  { id: 'ProductCollection_cmotqo4ws01th01m858luff1b', handle: 'عطور-نيش', title: 'فواحات & مباخر', image: '/qamar-images/d7a6fbf5d536e2fc.webp', sort_order: 5, products_count: 29 },
  { id: 'ProductCollection_qamar_bakhoor_hq', handle: 'بخور-فائق-الجودة', title: 'بخور فائق الجودة', image: '/qamar-images/d7a6fbf5d536e2fc.webp', sort_order: 6, products_count: 0 },
  { id: 'ProductCollection_qamar_orig_packing', handle: 'عطور-في-الباكينج-الاوريجينال', title: 'عطور في الباكينج الاوريجينال', image: '/qamar-images/dual-a8878725f678bf13.webp', sort_order: 7, products_count: 0 }
];

export type ShopSortBy = 'default' | 'name_asc' | 'price_asc' | 'price_desc';

export interface ShopFiltersState {
  sortBy: ShopSortBy;
  size: string;
  minPrice: string;
  maxPrice: string;
}

export const DEFAULT_SHOP_FILTERS: ShopFiltersState = {
  sortBy: 'default',
  size: '',
  minPrice: '',
  maxPrice: ''
};

interface RouteState {
  tab: AppTab;
  category: string;
  search: string;
  page: number;
  filters: ShopFiltersState;
  productHandle?: string;
  orderNumber?: string;
  adminSection?: string;
}

function normalizeShopSort(raw: string | null): ShopSortBy {
  return raw === 'name_asc' || raw === 'price_asc' || raw === 'price_desc' ? raw : 'default';
}

export function buildShopPath(params: {
  category?: string;
  search?: string;
  page?: number;
  filters?: Partial<ShopFiltersState>;
}): string {
  const cat = String(params.category || 'all').trim() || 'all';
  const q = String(params.search || '').trim();
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const filters = params.filters || {};
  const qs = new URLSearchParams();
  const useCategoryPath = cat !== 'all' && !q;
  const basePath = useCategoryPath ? `/ar/product/${encodeURIComponent(cat)}` : '/ar/shop';

  if (!useCategoryPath && cat !== 'all') qs.set('category', cat);
  if (q) qs.set('q', q);
  if (page > 1) qs.set('page', String(page));
  if (filters.sortBy && filters.sortBy !== 'default') qs.set('sort', filters.sortBy);
  if (filters.size) qs.set('size', filters.size);
  if (filters.minPrice) qs.set('minPrice', filters.minPrice);
  if (filters.maxPrice) qs.set('maxPrice', filters.maxPrice);

  const queryStr = qs.toString();
  return `${basePath}${queryStr ? `?${queryStr}` : ''}`;
}

export function parseUrlRoute(rawPathname?: string, rawSearch?: string): RouteState {
  if (typeof window === 'undefined' && rawPathname === undefined) {
    return { tab: 'home', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  }
  const sourcePathname = rawPathname ?? window.location.pathname;
  const sourceSearch = rawSearch ?? window.location.search;
  let rawPath = sourcePathname;
  try {
    rawPath = decodeURIComponent(sourcePathname);
  } catch {}
  let pathname = rawPath.replace(/^\/(ar|en)(?=\/|$)/, '') || '/';
  if (pathname !== '/' && pathname.endsWith('/')) pathname = pathname.slice(0, -1);
  const sp = new URLSearchParams(sourceSearch);
  const rawPage = Number(sp.get('page'));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const filters: ShopFiltersState = {
    sortBy: normalizeShopSort(sp.get('sort')),
    size: sp.get('size') || '',
    minPrice: sp.get('minPrice') || '',
    maxPrice: sp.get('maxPrice') || ''
  };

  if (pathname === '/' || pathname === '') return { tab: 'home', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/categories' || pathname === '/collections') return { tab: 'categories', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/wishlist' || pathname === '/favorites') return { tab: 'wishlist', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/shop') {
    return { tab: 'shop', category: sp.get('category') || 'all', search: sp.get('q') || sp.get('search') || '', page, filters };
  }
  if (pathname.startsWith('/product/all/')) {
    const handle = pathname.slice('/product/all/'.length);
    return { tab: 'product', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS }, productHandle: handle };
  }
  if (pathname.startsWith('/product/')) {
    const restPath = pathname.slice('/product/'.length);
    const parts = restPath.split('/').filter(Boolean);
    if (parts.length >= 2) {
      return { tab: 'product', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS }, productHandle: parts.slice(1).join('/') };
    }
    const col = parts[0] || '';
    if (col && col !== 'all') return { tab: 'shop', category: col, search: '', page, filters };
  }
  if (pathname === '/contact-us' || pathname === '/contact') return { tab: 'contact', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/cart') return { tab: 'cart', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/checkout') return { tab: 'checkout', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/order-success') return { tab: 'order-success', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname.startsWith('/orders/') || pathname.startsWith('/order/')) {
    const rawNum = pathname.startsWith('/orders/')
      ? pathname.slice('/orders/'.length)
      : pathname.slice('/order/'.length);
    if (rawNum) return { tab: 'order-details', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS }, orderNumber: rawNum.split('/')[0] };
  }
  if (pathname === '/track-order' || pathname === '/tracking') return { tab: 'track-order', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/profile' || pathname === '/account') return { tab: 'profile', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/terms' || pathname === '/terms-of-use' || pathname === '/policies') return { tab: 'terms', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/privacy' || pathname === '/privacy-policy') return { tab: 'privacy', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/refund' || pathname === '/return-policy' || pathname === '/returns') return { tab: 'refund', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/shipping' || pathname === '/shipping-policy') return { tab: 'shipping', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/reset-password') return { tab: 'reset-password', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/unsubscribe') return { tab: 'unsubscribe', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname === '/report-breach') return { tab: 'report-breach', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
  if (pathname.startsWith('/admin/orders/')) {
    const rawNum = pathname.slice('/admin/orders/'.length).split('/')[0];
    return { tab: 'admin', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS }, adminSection: 'orders', orderNumber: rawNum || undefined };
  }
  if (pathname === '/admin') {
    return {
      tab: 'admin',
      category: 'all',
      search: '',
      page: 1,
      filters: { ...DEFAULT_SHOP_FILTERS },
      adminSection: sp.get('section') || undefined,
      orderNumber: sp.get('order') || undefined
    };
  }

  return { tab: 'home', category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
}

interface StoreContextType {
  products: Product[];
  collections: StoreCollection[];
  settings: StoreSettings;
  isCatalogLoading: boolean;
  isOfflineCatalog: boolean;
  refreshCatalog: () => void;
  refreshCollections: () => Promise<void>;
  refreshSettings: () => Promise<StoreSettings | null>;
  updateProduct: (id: string, updated: Partial<Product>) => Promise<boolean>;
  toggleProductVisibility: (id: string, isActive: boolean) => Promise<boolean>;
  deleteProduct: (id: string) => Promise<boolean>;
  duplicateProduct: (id: string) => Promise<void>;
  bulkAddProducts: (items: Product[]) => Promise<{ inserted: number; errors: number }>;
  updateSettings: (next: Partial<StoreSettings>) => Promise<void>;
  saveBundleOffers: (offers: BundleOffer[]) => Promise<BundleOffer[]>;

  cart: CartItem[];
  addToCart: (product: Product, quantity?: number, variant?: ProductVariant | null) => void;
  buyNow: (product: Product, quantity?: number, variant?: ProductVariant | null) => void;
  removeFromCart: (productId: string, selectedSize?: string) => void;
  updateCartQuantity: (productId: string, quantity: number, selectedSize?: string) => void;
  clearCart: () => void;
  cartCount: number;
  cartSubtotal: number;
  cartDiscount: number;
  cartNetSubtotal: number;
  activeOffers: BundleOffer[];
  appliedOffers: AppliedBundleOffer[];
  offerEvaluation: BundleOfferEvaluation;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  isMiniCartOpen: boolean;
  setIsMiniCartOpen: (open: boolean) => void;
  isProductStickyBarVisible: boolean;
  setIsProductStickyBarVisible: (visible: boolean) => void;

  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  isInWishlist: (productId: string) => boolean;

  orders: Order[];
  currentOrder: Order | null;
  createOrder: (orderData: any) => Promise<Order>;
  cancelOrder: (orderId: string, reason: string, by?: 'customer_whatsapp' | 'admin') => Promise<boolean>;
  updateOrderStatus: (orderId: string, status: string) => Promise<void>;
  refreshOrders: () => Promise<void>;
  activeCarts: any[];
  refreshActiveCarts: () => Promise<void>;

  currentTab: AppTab;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  shopPage: number;
  setShopPage: (page: number) => void;
  shopFilters: ShopFiltersState;
  updateShopFilters: (patch: Partial<ShopFiltersState>) => void;
  selectShopCategory: (cat: string) => void;
  clearShopFilters: () => void;
  selectedProduct: Product | null;
  selectedOrderNumber: string;
  adminSectionParam?: string;
  navigate: (tab: AppTab, options?: { category?: string; search?: string; page?: number; filters?: Partial<ShopFiltersState>; product?: Product; productHandle?: string; orderNumber?: string; adminSection?: string }) => void;
  goBackToShop: () => void;
  openProduct: (product: Product) => void;
  sessionId: string;
  visitorAttribution: VisitorAttribution;
  recentlyViewedIds: string[];
  clearRecentlyViewed: () => void;
}

function stripLegacyStoreSettings<T extends Partial<StoreSettings>>(raw: T): Omit<T, 'free_shipping_threshold'> {
  if (!raw || typeof raw !== 'object' || !('free_shipping_threshold' in raw)) {
    return raw;
  }
  const { free_shipping_threshold: _ignored, ...rest } = raw as T & { free_shipping_threshold?: unknown };
  return rest as Omit<T, 'free_shipping_threshold'>;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user: account, sessionReady, adminSections } = useAuth();
  const canViewHiddenProducts = ['products', 'inventory', 'quality', 'stocktake', 'reorder', 'labels', 'suppliers']
    .some(s => adminSections.includes(s));

  const [products, setProducts] = useState<Product[]>([]);
  const [collections, setCollections] = useState<StoreCollection[]>(defaultCollections);
  const [settings, setSettings] = useState<StoreSettings>(() => ({
    ...defaultSettings,
    ...stripLegacyStoreSettings(readStoredJson<Partial<StoreSettings>>('qamar_store_settings', {}))
  }));
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const [isOfflineCatalog, setIsOfflineCatalog] = useState(!deviceIsOnline());
  const [reloadTick, setReloadTick] = useState(0);

  const [sessionId] = useState(() => {
    let sid = readStorage('qamar_session_id');
    if (!sid) {
      const bytes = new Uint8Array(6);
      globalThis.crypto.getRandomValues(bytes);
      const token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      sid = `qmr_${token}_${Date.now()}`;
      writeStorage('qamar_session_id', sid);
    }
    return sid;
  });

  const [cart, setCart] = useState<CartItem[]>(() => readStoredArray<CartItem>('qamar_cart'));
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isMiniCartOpen, setIsMiniCartOpen] = useState(false);
  const [isProductStickyBarVisible, setIsProductStickyBarVisible] = useState(false);
  const [wishlist, setWishlist] = useState<string[]>(() => readStoredArray<string>('qamar_wishlist'));
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => readStoredArray<string>('qamar_recently_viewed'));
  const [visitorAttribution, setVisitorAttribution] = useState<VisitorAttribution>(() => getOrCaptureVisitorAttribution());
  const [orders, setOrders] = useState<Order[]>([]);
  const [currentOrder, setCurrentOrder] = useState<Order | null>(() => {
    try {
      const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('qamar_last_order') : null;
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [activeCarts, setActiveCarts] = useState<any[]>([]);

  const initialRoute = parseUrlRoute();
  const [currentTab, setCurrentTab] = useState<AppTab>(initialRoute.tab);
  const [selectedCategory, setSelectedCategory] = useState<string>(initialRoute.category);
  const [searchQuery, setSearchQuery] = useState<string>(initialRoute.search);
  const [shopPage, setShopPageState] = useState<number>(initialRoute.page || 1);
  const [shopFilters, setShopFilters] = useState<ShopFiltersState>(initialRoute.filters);
  const [pendingHandle, setPendingHandle] = useState<string | undefined>(initialRoute.productHandle);
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string>(initialRoute.orderNumber || '');
  const [adminSectionParam, setAdminSectionParam] = useState<string | undefined>(initialRoute.adminSection);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const shopScrollYRef = React.useRef<number>(0);
  const lastShopRouteRef = React.useRef<{ category: string; search: string; page: number; filters: ShopFiltersState }>({
    category: initialRoute.category,
    search: initialRoute.search,
    page: initialRoute.page || 1,
    filters: initialRoute.filters
  });

  // Sync URL popstate
  useEffect(() => {
    const onPop = () => {
      const r = parseUrlRoute();
      setCurrentTab(r.tab);
      setSelectedCategory(r.category);
      setSearchQuery(r.search);
      setShopPageState(r.page || 1);
      setShopFilters(r.filters);
      setPendingHandle(r.productHandle);
      setSelectedOrderNumber(r.orderNumber || '');
      setAdminSectionParam(r.adminSection);
      if (r.tab === 'shop' && shopScrollYRef.current > 0 && typeof window !== 'undefined') {
        const savedY = shopScrollYRef.current;
        shopScrollYRef.current = 0;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: savedY, behavior: 'auto' });
        });
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Load public catalog, collections, and settings immediately on mount (Edge CDN cached GET!)
  useEffect(() => {
    let cancelled = false;
    setIsCatalogLoading(true);

    const loadAll = async () => {
      try {
        const [prods, cols, remoteSettings] = await Promise.all([
          neonDb.getAllProducts({ includeHidden: false }),
          neonDb.getCollections().catch(() => defaultCollections),
          neonDb.getStoreSettings().catch(() => null)
        ]);
        if (cancelled) return;
        if (prods.length > 0 && !(reloadTick > 0 && canViewHiddenProducts)) {
          setProducts(prods);
          setIsOfflineCatalog(false);
          void saveOfflineCatalog(prods);
        }
        if (Array.isArray(cols) && cols.length > 0) setCollections(cols);
        if (remoteSettings && typeof remoteSettings === 'object') {
          setSettings(prev => {
            const merged = { ...prev, ...stripLegacyStoreSettings(remoteSettings) };
            writeStoredJson('qamar_store_settings', merged);
            return merged;
          });
        }
      } catch {
        const offline = await readOfflineCatalog();
        if (!cancelled && offline?.products?.length) {
          setProducts(offline.products);
          setIsOfflineCatalog(true);
        }
      } finally {
        if (!cancelled) setIsCatalogLoading(false);
      }
    };

    void loadAll();
    return () => { cancelled = true; };
  }, [reloadTick]);

  // If authenticated staff with product permissions logs in, reload uncached full inventory via POST
  useEffect(() => {
    if (!sessionReady || !canViewHiddenProducts) return;
    let cancelled = false;
    neonDb.getAllProducts({ includeHidden: true }).then(prods => {
      if (!cancelled && prods.length) setProducts(prods);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [sessionReady, canViewHiddenProducts, reloadTick]);

  // Load user orders if signed in
  useEffect(() => {
    if (!sessionReady) return;
    if (!account) { setOrders([]); setActiveCarts([]); return; }
    neonDb.getOrders().then(setOrders).catch(() => {});
    if (adminSections.includes('crm')) {
      neonDb.getActiveCarts().then(setActiveCarts).catch(() => {});
    }
  }, [sessionReady, account?.id, adminSections.join(',')]);

  // Resolve product URL handle once products arrive
  useEffect(() => {
    if (!pendingHandle || !products.length) return;
    let decoded = pendingHandle.trim().toLowerCase();
    try {
      decoded = decodeURIComponent(pendingHandle).trim().toLowerCase();
    } catch {}
    const match = products.find(p =>
      p.handle.trim().toLowerCase() === decoded ||
      p.name_ar.trim().toLowerCase() === decoded ||
      p.id === pendingHandle
    );
    if (match) setSelectedProduct(match);
  }, [pendingHandle, products]);

  const isSearchCrawlerSession =
    typeof navigator !== 'undefined' &&
    /(googlebot|google-inspectiontool|adsbot-google|googleother|bingbot|applebot)/i.test(navigator.userAgent || '');

  const lastTrackedProductIdRef = React.useRef<string>('');
  const lastTrackedPixelPageRef = React.useRef<string>('');
  const lastTrackedPixelViewRef = React.useRef<string>('');
  const lastTrackedPixelCheckoutRef = React.useRef<string>('');
  const lastTrackedPixelSearchRef = React.useRef<string>('');
  const lastTrackedGaPageRef = React.useRef<string>('');
  const lastTrackedGaViewRef = React.useRef<string>('');
  useEffect(() => {
    if (currentTab !== 'product' || !selectedProduct?.id) return;
    setRecentlyViewedIds(prev => {
      const next = [selectedProduct.id, ...prev.filter(id => id !== selectedProduct.id)].slice(0, 15);
      writeStoredJson('qamar_recently_viewed', next);
      return next;
    });
    if (!deviceIsOnline() || isSearchCrawlerSession) return;
    if (lastTrackedProductIdRef.current === selectedProduct.id) return;
    lastTrackedProductIdRef.current = selectedProduct.id;
    neonDb
      .trackActivity({
        sessionId,
        customerId: account?.id,
        customerName: account?.name,
        customerPhone: account?.phone,
        customerEmail: account?.email,
        actionType: 'view_product',
        targetId: selectedProduct.id,
        attribution: visitorAttribution,
        metadata: {
          category: selectedProduct.category,
          name_ar: selectedProduct.name_ar,
          handle: selectedProduct.handle,
          price: selectedProduct.price,
          image: selectedProduct.images?.[0]
        }
      })
      .catch(() => {});
  }, [currentTab, selectedProduct?.id, selectedProduct?.name_ar, selectedProduct?.price, selectedProduct?.category, selectedProduct?.handle, selectedProduct?.images, sessionId, account?.id, account?.name, account?.phone, account?.email, visitorAttribution]);

  // Persist cart & sync active cart
  useEffect(() => {
    writeStoredJson('qamar_cart', cart);
    if (!deviceIsOnline() || isSearchCrawlerSession) return;
    const sub = cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    neonDb
      .syncActiveCart({
        sessionId,
        customerId: account?.id,
        customerEmail: account?.email,
        customerName: account?.name,
        customerPhone: account?.phone,
        items: cart,
        subtotal: sub,
        attribution: visitorAttribution
      })
      .catch(() => {});
  }, [cart, sessionId, account?.id, account?.email, account?.name, account?.phone, visitorAttribution]);

  // Capture visitor traffic (registered & guest), attribute ad/search source, and hydrate recently viewed history
  const pingSentRef = React.useRef<string>('');
  useEffect(() => {
    if (!sessionReady || !deviceIsOnline() || isSearchCrawlerSession) return;
    const pingKey = `${account?.id || 'guest'}:${currentTab}`;
    if (pingSentRef.current === pingKey) return;
    pingSentRef.current = pingKey;

    const latestAttr = getOrCaptureVisitorAttribution();
    setVisitorAttribution(latestAttr);

    neonDb
      .trackActivity({
        sessionId,
        customerId: account?.id,
        customerName: account?.name,
        customerPhone: account?.phone,
        customerEmail: account?.email,
        actionType: account?.id ? 'session_ping' : 'page_visit',
        targetId: typeof window !== 'undefined' ? window.location.pathname : '/ar',
        attribution: latestAttr
      })
      .catch(() => {});

    neonDb.getRecentlyViewedProductIds(sessionId).then(ids => {
      if (!Array.isArray(ids) || !ids.length) return;
      setRecentlyViewedIds(prev => {
        const merged = Array.from(new Set([...prev, ...ids])).slice(0, 15);
        writeStoredJson('qamar_recently_viewed', merged);
        return merged;
      });
    }).catch(() => {});
  }, [sessionReady, account?.id, sessionId, currentTab]);

  // Keep global document SEO & Store JSON-LD synchronized on Storefront routes
  useEffect(() => {
    if (currentTab === 'product' || currentTab === 'admin' || typeof window === 'undefined') return;
    const origin = window.location.origin;
    const titles: Record<string, string> = {
      home: `${settings.store_name_ar || 'قمر للعطور'} — عطور محاكاة فاخرة في مصر | Qamar Fragrances`,
      categories: 'الأقسام | قمر للعطور',
      wishlist: 'المفضلة | قمر للعطور',
      shop: `${selectedCategory && selectedCategory !== 'all' ? selectedCategory.replace(/-/g, ' ') : 'جميع العطور'} | قمر للعطور`,
      contact: 'تواصل معنا | قمر للعطور',
      cart: 'سلة التسوق | قمر للعطور',
      checkout: 'إتمام الطلب | قمر للعطور',
      'order-success': 'تم تأكيد الطلب | قمر للعطور',
      'order-details': 'تفاصيل الطلب | قمر للعطور',
      'track-order': 'تتبع طلبك | قمر للعطور',
      profile: 'حسابي | قمر للعطور',
      terms: 'شروط الاستخدام | قمر للعطور',
      privacy: 'سياسة الخصوصية | قمر للعطور',
      refund: 'سياسة الاستبدال والاسترجاع | قمر للعطور',
      shipping: 'سياسة الشحن والتوصيل | قمر للعطور'
    };
    const seoPath =
      currentTab === 'home'
        ? '/'
        : currentTab === 'shop'
          ? buildShopPath({ category: selectedCategory, search: searchQuery, page: shopPage, filters: shopFilters })
          : currentTab === 'categories'
            ? '/ar/categories'
            : window.location.pathname;
    const ogSiteImg =
      settings.logo_url && !settings.logo_url.endsWith('626c06f2fe557fd9.webp')
        ? settings.logo_url
        : '/pwa/icon-512.png';
    applyPageSeo({
      title: titles[currentTab] || 'قمر للعطور | Qamar Fragrances',
      description: settings.tagline_ar || 'عطور محاكاة بجودة مطابقة للأوريجينال - قمر للعطور',
      path: seoPath,
      image: ogSiteImg,
      jsonLd: currentTab === 'home' ? buildStoreJsonLd(origin, settings) : undefined
    });
    applyGoogleSiteVerificationMeta(settings.gsc_verification_token);
  }, [currentTab, selectedCategory, searchQuery, shopPage, shopFilters, settings]);

  const [consentTick, setConsentTick] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onConsent = () => setConsentTick(t => t + 1);
    window.addEventListener('qamar-consent-updated', onConsent);
    return () => window.removeEventListener('qamar-consent-updated', onConsent);
  }, []);

  // Initialize Meta Pixel & GA4 strictly only after explicit consent
  const activePixelId = settings.meta_pixel_enabled !== false ? normalizeMetaPixelId(settings.meta_pixel_id) : '';
  const activeGa4Id = settings.ga4_enabled !== false ? normalizeGa4Id(settings.ga4_measurement_id) : '';
  useEffect(() => {
    if (currentTab === 'admin' || isSearchCrawlerSession) return;
    const routeKey = `${currentTab}:${selectedProduct?.id || ''}:${selectedCategory}`;
    if (currentTab !== 'checkout') lastTrackedPixelCheckoutRef.current = '';

    if (activePixelId && hasMarketingConsent() && initMetaPixel(activePixelId)) {
      const pixelRouteKey = `${activePixelId}:${routeKey}`;
      if (lastTrackedPixelPageRef.current !== pixelRouteKey) {
        lastTrackedPixelPageRef.current = pixelRouteKey;
        trackMetaEvent('PageView');
      }
      if (currentTab === 'product' && selectedProduct?.id) {
        const viewKey = `${activePixelId}:${selectedProduct.id}`;
        if (lastTrackedPixelViewRef.current !== viewKey) {
          lastTrackedPixelViewRef.current = viewKey;
          trackMetaEvent('ViewContent', {
            content_ids: [selectedProduct.id],
            content_name: selectedProduct.name_ar,
            content_type: 'product',
            contents: [{ id: selectedProduct.id, quantity: 1, item_price: Number(selectedProduct.price || 0) }],
            value: Number(selectedProduct.price || 0),
            currency: 'EGP'
          });
        }
      }
      const trimmedQuery = searchQuery.trim();
      if (currentTab === 'shop' && trimmedQuery.length >= 2) {
        const searchKey = `${activePixelId}:${trimmedQuery}`;
        if (lastTrackedPixelSearchRef.current !== searchKey) {
          lastTrackedPixelSearchRef.current = searchKey;
          trackMetaEvent('Search', { search_string: trimmedQuery });
        }
      }
      if (currentTab === 'checkout' && cart.length > 0 && lastTrackedPixelCheckoutRef.current !== activePixelId) {
        lastTrackedPixelCheckoutRef.current = activePixelId;
        const grossCheckout = cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
        const discCheckout = evaluateBundleOffers(cart, settings.bundle_offers).totalDiscount;
        trackMetaEvent('InitiateCheckout', {
          content_ids: cart.map(c => c.product.id),
          content_type: 'product',
          contents: cart.map(c => ({ id: c.product.id, quantity: c.quantity, item_price: c.unitPrice })),
          num_items: cart.reduce((s, c) => s + c.quantity, 0),
          value: Math.max(0, Math.round((grossCheckout - discCheckout) * 100) / 100),
          currency: 'EGP'
        });
      }
    }
    if (activeGa4Id && hasAnalyticsConsent() && initGa4(activeGa4Id)) {
      const gaRouteKey = `${activeGa4Id}:${routeKey}`;
      if (lastTrackedGaPageRef.current !== gaRouteKey) {
        lastTrackedGaPageRef.current = gaRouteKey;
        trackGa4Event('page_view', { page_path: window.location.pathname });
      }
      if (currentTab === 'product' && selectedProduct?.id) {
        const gaViewKey = `${activeGa4Id}:${selectedProduct.id}`;
        if (lastTrackedGaViewRef.current !== gaViewKey) {
          lastTrackedGaViewRef.current = gaViewKey;
          trackGa4Event('view_item', {
            currency: 'EGP',
            value: Number(selectedProduct.price || 0),
            items: [{ item_id: selectedProduct.id, item_name: selectedProduct.name_ar, item_category: selectedProduct.category, price: Number(selectedProduct.price || 0) }]
          });
        }
      }
      if (currentTab === 'checkout' && cart.length > 0) {
        const grossCheckout = cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
        const discCheckout = evaluateBundleOffers(cart, settings.bundle_offers).totalDiscount;
        trackGa4Event('begin_checkout', {
          currency: 'EGP',
          value: Math.max(0, Math.round((grossCheckout - discCheckout) * 100) / 100),
          items: cart.map(c => ({ item_id: c.product.id, item_name: c.product.name_ar, price: c.unitPrice, quantity: c.quantity }))
        });
      }
    }
  }, [activePixelId, activeGa4Id, currentTab, selectedProduct?.id, selectedProduct?.name_ar, selectedProduct?.price, selectedProduct?.category, selectedCategory, searchQuery, cart.length, consentTick]);

  useEffect(() => { writeStoredJson('qamar_wishlist', wishlist); }, [wishlist]);

  const syncShopHistory = (
    params: { category: string; search: string; page: number; filters: ShopFiltersState },
    mode: 'push' | 'replace' = 'push'
  ) => {
    if (typeof window === 'undefined') return;
    const nextPath = buildShopPath(params);
    if (window.location.pathname + window.location.search !== nextPath) {
      if (mode === 'replace') window.history.replaceState({}, '', nextPath);
      else window.history.pushState({}, '', nextPath);
    }
  };

  const setShopPage = (nextPage: number) => {
    const safe = Math.max(1, Math.floor(Number(nextPage) || 1));
    setShopPageState(safe);
    lastShopRouteRef.current = {
      category: selectedCategory,
      search: searchQuery,
      page: safe,
      filters: shopFilters
    };
    if (currentTab === 'shop') {
      syncShopHistory({ category: selectedCategory, search: searchQuery, page: safe, filters: shopFilters }, 'push');
    }
  };

  const updateShopFilters = (patch: Partial<ShopFiltersState>) => {
    const nextFilters = { ...shopFilters, ...patch };
    setShopFilters(nextFilters);
    setShopPageState(1);
    lastShopRouteRef.current = { category: selectedCategory, search: searchQuery, page: 1, filters: nextFilters };
    if (currentTab === 'shop') {
      syncShopHistory({ category: selectedCategory, search: searchQuery, page: 1, filters: nextFilters }, 'replace');
    }
  };

  const selectShopCategory = (cat: string) => {
    setSelectedCategory(cat);
    setShopPageState(1);
    lastShopRouteRef.current = { category: cat, search: searchQuery, page: 1, filters: shopFilters };
    if (currentTab === 'shop') {
      syncShopHistory({ category: cat, search: searchQuery, page: 1, filters: shopFilters }, 'push');
    }
  };

  const clearShopFilters = () => {
    const resetFilters = { ...DEFAULT_SHOP_FILTERS };
    setSelectedCategory('all');
    setSearchQuery('');
    setShopFilters(resetFilters);
    setShopPageState(1);
    lastShopRouteRef.current = { category: 'all', search: '', page: 1, filters: resetFilters };
    if (currentTab === 'shop') {
      syncShopHistory({ category: 'all', search: '', page: 1, filters: resetFilters }, 'replace');
    }
  };

  const navigate = (
    tab: AppTab,
    options?: {
      category?: string;
      search?: string;
      page?: number;
      filters?: Partial<ShopFiltersState>;
      product?: Product;
      productHandle?: string;
      orderNumber?: string;
      adminSection?: string;
    }
  ) => {
    setCurrentTab(tab);
    setIsMiniCartOpen(false);
    if (tab !== 'product') setIsProductStickyBarVisible(false);
    if (options?.category !== undefined) setSelectedCategory(options.category);
    if (options?.search !== undefined) setSearchQuery(options.search);
    if (options?.orderNumber !== undefined) setSelectedOrderNumber(options.orderNumber);
    if (options?.adminSection !== undefined) setAdminSectionParam(options.adminSection);
    if (options?.product) {
      setSelectedProduct(options.product);
      setPendingHandle(options.product.handle);
    } else if (options?.productHandle) {
      setPendingHandle(options.productHandle);
    }

    let nextPath = '/';
    const cat = options?.category ?? selectedCategory;
    const q = options?.search ?? searchQuery;
    if (tab === 'shop') {
      const nextFilters: ShopFiltersState = options?.filters
        ? { ...DEFAULT_SHOP_FILTERS, ...options.filters }
        : options?.page !== undefined
          ? shopFilters
          : { ...DEFAULT_SHOP_FILTERS };
      const nextPage = options?.page !== undefined ? Math.max(1, Math.floor(Number(options.page) || 1)) : 1;
      setShopFilters(nextFilters);
      setShopPageState(nextPage);
      lastShopRouteRef.current = { category: cat, search: q, page: nextPage, filters: nextFilters };
      nextPath = buildShopPath({ category: cat, search: q, page: nextPage, filters: nextFilters });
    } else if (tab === 'product') {
      const h = options?.product?.handle || options?.productHandle || selectedProduct?.handle || '';
      nextPath = `/ar/product/all/${encodeURIComponent(h)}`;
    } else if (tab === 'categories') {
      nextPath = '/ar/categories';
    } else if (tab === 'wishlist') {
      nextPath = '/ar/wishlist';
    } else if (tab === 'order-details') {
      const num = options?.orderNumber || selectedOrderNumber || '';
      nextPath = `/ar/orders/${encodeURIComponent(num)}`;
    } else if (tab === 'contact') nextPath = '/ar/contact-us';
    else if (tab === 'cart') nextPath = '/ar/cart';
    else if (tab === 'checkout') nextPath = '/ar/checkout';
    else if (tab === 'order-success') nextPath = '/ar/order-success';
    else if (tab === 'track-order') nextPath = '/ar/track-order';
    else if (tab === 'profile') nextPath = '/ar/profile';
    else if (tab === 'terms') nextPath = '/ar/terms';
    else if (tab === 'privacy') nextPath = '/ar/privacy-policy';
    else if (tab === 'refund') nextPath = '/ar/return-policy';
    else if (tab === 'shipping') nextPath = '/ar/shipping-policy';
    else if (tab === 'reset-password') nextPath = '/ar/reset-password';
    else if (tab === 'unsubscribe') nextPath = '/ar/unsubscribe';
    else if (tab === 'report-breach') nextPath = '/ar/report-breach';
    else if (tab === 'admin') {
      const qs = new URLSearchParams();
      if (options?.adminSection) qs.set('section', options.adminSection);
      if (options?.orderNumber) qs.set('order', options.orderNumber);
      nextPath = `/ar/admin${qs.toString() ? `?${qs.toString()}` : ''}`;
    }

    if (typeof window !== 'undefined' && window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState({}, '', nextPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openProduct = (product: Product) => {
    if (currentTab === 'shop') {
      if (typeof window !== 'undefined') shopScrollYRef.current = window.scrollY || 0;
      lastShopRouteRef.current = {
        category: selectedCategory,
        search: searchQuery,
        page: shopPage,
        filters: shopFilters
      };
    } else {
      shopScrollYRef.current = 0;
      lastShopRouteRef.current = { category: 'all', search: '', page: 1, filters: { ...DEFAULT_SHOP_FILTERS } };
    }
    navigate('product', { product });
  };

  const goBackToShop = () => {
    const saved = lastShopRouteRef.current;
    const savedY = shopScrollYRef.current;
    shopScrollYRef.current = 0;
    navigate('shop', {
      category: saved.category,
      search: saved.search,
      page: saved.page,
      filters: saved.filters
    });
    if (savedY > 0 && typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, behavior: 'auto' });
      });
    }
  };

  const addToCart = (product: Product, quantity = 1, variant?: ProductVariant | null) => {
    const v = variant || product.variants?.[0] || null;
    const size = v?.label || product.size_options?.[0] || '';
    const unitPrice = Number(v?.price ?? product.price);
    const variantId = v?.id || product.id;

    setCart(prev => {
      const idx = prev.findIndex(i => i.product.id === product.id && (i.selectedSize || '') === size);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity, unitPrice };
        return next;
      }
      return [...prev, { product, quantity, selectedSize: size, variantId, unitPrice }];
    });
    setIsMiniCartOpen(true);
    neonDb.trackActivity({ sessionId, customerId: account?.id, actionType: 'add_to_cart', targetId: product.id, metadata: { size } }).catch(() => {});
    if (activePixelId && hasMarketingConsent()) initMetaPixel(activePixelId);
    trackMetaEvent('AddToCart', {
      content_ids: [product.id],
      content_name: product.name_ar,
      content_type: 'product',
      contents: [{ id: product.id, quantity, item_price: unitPrice }],
      value: unitPrice * quantity,
      currency: 'EGP'
    });
    trackGa4Event('add_to_cart', {
      currency: 'EGP',
      value: unitPrice * quantity,
      items: [{ item_id: product.id, item_name: product.name_ar, ...(size ? { item_variant: size } : {}), price: unitPrice, quantity }]
    });
  };

  const buyNow = (product: Product, quantity = 1, variant?: ProductVariant | null) => {
    const v = variant || product.variants?.[0] || null;
    const size = v?.label || product.size_options?.[0] || '';
    const unitPrice = Number(v?.price ?? product.price);
    const variantId = v?.id || product.id;
    setCart(prev => {
      const idx = prev.findIndex(i => i.product.id === product.id && (i.selectedSize || '') === size);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity, unitPrice };
        return next;
      }
      return [...prev, { product, quantity, selectedSize: size, variantId, unitPrice }];
    });
    if (activePixelId && hasMarketingConsent()) initMetaPixel(activePixelId);
    trackMetaEvent('AddToCart', {
      content_ids: [product.id],
      content_name: product.name_ar,
      content_type: 'product',
      contents: [{ id: product.id, quantity, item_price: unitPrice }],
      value: unitPrice * quantity,
      currency: 'EGP'
    });
    trackGa4Event('add_to_cart', {
      currency: 'EGP',
      value: unitPrice * quantity,
      items: [{ item_id: product.id, item_name: product.name_ar, ...(size ? { item_variant: size } : {}), price: unitPrice, quantity }]
    });
    setIsCartOpen(false);
    setIsMiniCartOpen(false);
    navigate('checkout');
  };

  const removeFromCart = (productId: string, selectedSize?: string) => {
    setCart(prev => {
      const next = prev.filter(i => !(i.product.id === productId && (!selectedSize || i.selectedSize === selectedSize)));
      if (next.length === 0) setIsMiniCartOpen(false);
      return next;
    });
  };

  const updateCartQuantity = (productId: string, quantity: number, selectedSize?: string) => {
    if (quantity <= 0) return removeFromCart(productId, selectedSize);
    setCart(prev => prev.map(i => (i.product.id === productId && (!selectedSize || i.selectedSize === selectedSize)) ? { ...i, quantity } : i));
  };

  const clearCart = () => {
    setCart([]);
    setIsMiniCartOpen(false);
  };

  const toggleWishlist = (productId: string) => {
    setWishlist(prev => prev.includes(productId) ? prev.filter(id => id !== productId) : [...prev, productId]);
    if (account) neonDb.logWishlistEvent(account.id, productId).catch(() => {});
  };

  const createOrder = async (orderData: any): Promise<Order> => {
    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const orderNumber = `QMR-${new Date().getFullYear()}-${String(Math.floor(100000 + Math.random() * 900000))}`;
    const vatRate = Math.max(0, Number(settings.vat_rate || 0) || 0);
    const netSubtotal = Math.max(0, Number(orderData.subtotal || 0) - Number(orderData.discount || 0));
    const vatAmount = vatRate > 0 ? Math.round(netSubtotal * (vatRate / 100) * 100) / 100 : 0;
    const invoiceNumber = `INV-${orderNumber.replace(/^QMR-/, '')}`;
    const order: Order = {
      ...orderData,
      session_id: sessionId,
      id: orderId,
      order_number: orderNumber,
      tracking_number: orderNumber,
      vat_rate: vatRate,
      vat_amount: vatAmount,
      invoice_number: invoiceNumber,
      invoice_issued_at: new Date().toISOString(),
      order_status: 'pending',
      payment_status: 'unpaid',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    const res = await neonDb.createOrder(order);
    if (!res) throw new Error('تعذر تأكيد الطلب. تحقق من توفر الكميات والأسعار الحالية.');
    const checkoutUrl = typeof res === 'object' ? res?.payment?.checkoutUrl : undefined;
    const resolvedNumber = (typeof res === 'object' && res?.order_number) ? String(res.order_number) : orderNumber;
    const resolvedId = (typeof res === 'object' && res?.id) ? String(res.id) : orderId;
    const savedOrder: Order = {
      ...order,
      id: resolvedId,
      order_number: resolvedNumber,
      tracking_number: resolvedNumber,
      invoice_number: `INV-${resolvedNumber.replace(/^QMR-/, '')}`,
      checkout_url: checkoutUrl
    };
    if (activePixelId && hasMarketingConsent()) initMetaPixel(activePixelId);
    trackMetaEvent('Purchase', {
      content_ids: order.items.map(i => i.product.id),
      content_type: 'product',
      contents: order.items.map(i => ({ id: i.product.id, quantity: i.quantity, item_price: i.unitPrice })),
      num_items: order.items.reduce((s, i) => s + i.quantity, 0),
      value: Number(order.total || 0),
      currency: 'EGP',
      order_id: resolvedNumber
    });
    trackGa4Event('purchase', {
      transaction_id: resolvedNumber,
      currency: 'EGP',
      value: Number(order.total || 0),
      shipping: Number(order.shipping_fee || 0),
      tax: vatAmount,
      items: order.items.map(i => ({ item_id: i.product.id, item_name: i.product.name_ar, item_variant: i.selectedSize, price: i.unitPrice, quantity: i.quantity }))
    });
    setCurrentOrder(savedOrder);
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('qamar_last_order', JSON.stringify(savedOrder));
    } catch {}
    setOrders(prev => [savedOrder, ...prev]);
    clearCart();
    return savedOrder;
  };

  const cancelOrder = async (orderId: string, reason: string, by: 'customer_whatsapp' | 'admin' = 'admin') => {
    const ok = await neonDb.cancelOrder(orderId, reason, by);
    if (ok) {
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, order_status: 'cancelled', cancellation_reason: reason } : o));
    }
    return ok;
  };

  const updateOrderStatus = async (orderId: string, status: string) => {
    await neonDb.updateOrderState(orderId, { order_status: status });
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, order_status: status as any } : o));
  };

  const updateProduct = async (id: string, updated: Partial<Product>) => {
    const prevSnapshot = products;
    const hasPriceEdit = 'price' in updated || 'original_price' in updated || 'variants' in updated;
    const existing = hasPriceEdit ? products.find(p => p.id === id) : undefined;
    const normalizedPatch: Partial<Product> =
      hasPriceEdit && existing
        ? (() => {
            const merged = normalizeProductPricing({ ...existing, ...updated });
            return {
              ...updated,
              price: merged.price,
              original_price: merged.original_price,
              discount_percentage: merged.discount_percentage,
              variants: merged.variants
            };
          })()
        : updated;
    setProducts(prev => prev.map(p => p.id === id ? { ...p, ...normalizedPatch } : p));
    try {
      const hasExplicitOldPrice = 'original_price' in updated || 'variants' in updated;
      const ok = await neonDb.updateProduct(id, {
        price: normalizedPatch.price,
        ...(hasExplicitOldPrice ? { old_price: normalizedPatch.original_price ?? null } : {}),
        stock_quantity: normalizedPatch.stock,
        is_active: normalizedPatch.is_active,
        is_featured: normalizedPatch.is_featured,
        product: normalizedPatch
      });
      if (!ok) setProducts(prevSnapshot);
      return Boolean(ok);
    } catch {
      setProducts(prevSnapshot);
      return false;
    }
  };

  const toggleProductVisibility = async (id: string, isActive: boolean) => {
    const prevSnapshot = products;
    setProducts(prev => prev.map(p => p.id === id ? { ...p, is_active: isActive, in_stock: isActive && p.stock > 0 } : p));
    try {
      const ok = await neonDb.toggleProductVisibility(id, isActive);
      if (!ok) setProducts(prevSnapshot);
      return Boolean(ok);
    } catch {
      setProducts(prevSnapshot);
      return false;
    }
  };

  const deleteProduct = async (id: string) => {
    const prevSnapshot = products;
    setProducts(prev => prev.filter(p => p.id !== id));
    try {
      const ok = await neonDb.deleteProduct(id);
      if (!ok) setProducts(prevSnapshot);
      return Boolean(ok);
    } catch {
      setProducts(prevSnapshot);
      return false;
    }
  };

  const duplicateProduct = async (id: string) => {
    const target = products.find(p => p.id === id);
    if (!target) return;
    const copy: Product = {
      ...target,
      id: `Product_copy_${Date.now()}`,
      handle: `${target.handle}-copy-${Date.now().toString().slice(-4)}`,
      name_ar: `${target.name_ar} (نسخة)`,
      name_en: `${target.name_en} (Copy)`
    };
    setProducts(prev => [copy, ...prev]);
    await neonDb.bulkInsertProducts([copy]);
  };

  const bulkAddProducts = async (items: Product[]) => {
    const normalizedItems = items.map(normalizeProductPricing);
    const res = await neonDb.bulkInsertProducts(normalizedItems);
    if (res?.inserted > 0 && normalizedItems.length > 0) {
      setProducts(prev => {
        const byId = new Map(prev.map(p => [p.id, p]));
        for (const item of normalizedItems) byId.set(item.id, item);
        return [...normalizedItems.filter(i => !prev.some(p => p.id === i.id)), ...prev.map(p => byId.get(p.id) || p)];
      });
    }
    setReloadTick(t => t + 1);
    return res;
  };

  const refreshSettings = async (): Promise<StoreSettings | null> => {
    const fresh = await neonDb.getStoreSettings({ bypassCache: true }).catch(() => null);
    if (fresh && typeof fresh === 'object') {
      const merged = { ...defaultSettings, ...stripLegacyStoreSettings(fresh) };
      setSettings(merged);
      writeStoredJson('qamar_store_settings', merged);
      return merged;
    }
    return null;
  };

  const updateSettings = async (next: Partial<StoreSettings>) => {
    const prevSettings = settings;
    const merged = { ...stripLegacyStoreSettings(settings), ...stripLegacyStoreSettings(next) };
    setSettings(merged);
    writeStoredJson('qamar_store_settings', merged);
    const res = await neonDb.updateStoreSettings(merged);
    if (res && (res as any).success === false) {
      setSettings(prevSettings);
      writeStoredJson('qamar_store_settings', prevSettings);
      throw new Error((res as any).error || 'تعذر حفظ الإعدادات في قاعدة البيانات.');
    }
  };

  const cartCount = useMemo(() => cart.reduce((s, i) => s + i.quantity, 0), [cart]);
  const cartSubtotal = useMemo(() => Math.round(cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0) * 100) / 100, [cart]);
  const offerEvaluation = useMemo(
    () => evaluateBundleOffers(cart, settings.bundle_offers),
    [cart, settings.bundle_offers]
  );
  const cartDiscount = offerEvaluation.totalDiscount;
  const cartNetSubtotal = Math.max(0, Math.round((cartSubtotal - cartDiscount) * 100) / 100);
  const activeOffers = offerEvaluation.activeOffers;
  const appliedOffers = offerEvaluation.appliedOffers;

  const saveBundleOffers = async (offers: BundleOffer[]): Promise<BundleOffer[]> => {
    const prevSettings = settings;
    const normalized = normalizeBundleOffers(offers);
    setSettings(prev => {
      const next = { ...prev, bundle_offers: normalized };
      writeStoredJson('qamar_store_settings', next);
      return next;
    });
    const res = await neonDb.saveBundleOffers(normalized);
    if (!res || (res as any).success === false) {
      setSettings(prevSettings);
      writeStoredJson('qamar_store_settings', prevSettings);
      throw new Error((res as any)?.error || 'تعذر حفظ العروض في قاعدة البيانات.');
    }
    const saved = Array.isArray((res as any).bundle_offers)
      ? normalizeBundleOffers((res as any).bundle_offers)
      : normalized;
    setSettings(prev => {
      const next = { ...prev, bundle_offers: saved };
      writeStoredJson('qamar_store_settings', next);
      return next;
    });
    return saved;
  };

  const contextValue = useMemo(() => ({
    products,
    collections,
    settings,
    isCatalogLoading,
    isOfflineCatalog,
    refreshCatalog: () => setReloadTick(t => t + 1),
    refreshCollections: async () => {
      const cols = await neonDb.getCollections().catch(() => null);
      if (Array.isArray(cols) && cols.length > 0) setCollections(cols);
    },
    refreshSettings,
    updateProduct,
    toggleProductVisibility,
    deleteProduct,
    duplicateProduct,
    bulkAddProducts,
    updateSettings,
    saveBundleOffers,
    cart,
    addToCart,
    buyNow,
    removeFromCart,
    updateCartQuantity,
    clearCart,
    cartCount,
    cartSubtotal,
    cartDiscount,
    cartNetSubtotal,
    activeOffers,
    appliedOffers,
    offerEvaluation,
    isCartOpen,
    setIsCartOpen,
    isMiniCartOpen,
    setIsMiniCartOpen,
    isProductStickyBarVisible,
    setIsProductStickyBarVisible,
    wishlist,
    toggleWishlist,
    isInWishlist: (id: string) => wishlist.includes(id),
    orders,
    currentOrder,
    createOrder,
    cancelOrder,
    updateOrderStatus,
    refreshOrders: async () => { setOrders(await neonDb.getOrders()); },
    activeCarts,
    refreshActiveCarts: async () => { setActiveCarts(await neonDb.getActiveCarts()); },
    currentTab,
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    shopPage,
    setShopPage,
    shopFilters,
    updateShopFilters,
    selectShopCategory,
    clearShopFilters,
    selectedProduct,
    selectedOrderNumber,
    adminSectionParam,
    navigate,
    goBackToShop,
    openProduct,
    sessionId,
    visitorAttribution,
    recentlyViewedIds,
    clearRecentlyViewed: () => {
      setRecentlyViewedIds([]);
      writeStoredJson('qamar_recently_viewed', []);
    }
  }), [
    products,
    collections,
    settings,
    isCatalogLoading,
    isOfflineCatalog,
    cart,
    cartCount,
    cartSubtotal,
    cartDiscount,
    cartNetSubtotal,
    offerEvaluation,
    isCartOpen,
    isMiniCartOpen,
    isProductStickyBarVisible,
    wishlist,
    orders,
    currentOrder,
    activeCarts,
    currentTab,
    selectedCategory,
    searchQuery,
    shopPage,
    shopFilters,
    selectedProduct,
    selectedOrderNumber,
    adminSectionParam,
    sessionId,
    visitorAttribution,
    recentlyViewedIds
  ]);

  return (
    <StoreContext.Provider value={contextValue}>
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
};
