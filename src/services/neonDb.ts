import type {
  Product,
  Order,
  StoreCollection,
  StoreSettings,
  BundleOffer,
  OilReserve,
  BottleSupply,
  FragranceNotesEntry
} from '../types';

let shieldSolvePromise: Promise<boolean> | null = null;
let cachedShieldToken = '';
const SHIELD_STORAGE_KEY = '__qamar_shield_tok';
const inFlightPublicGets = new Map<string, Promise<any>>();

function readStoredShieldToken(): string {
  if (cachedShieldToken) return cachedShieldToken;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const saved = window.sessionStorage.getItem(SHIELD_STORAGE_KEY) || '';
      if (saved) {
        cachedShieldToken = saved;
        return saved;
      }
    }
  } catch {}
  return '';
}

function saveShieldToken(token: string) {
  if (!token) return;
  cachedShieldToken = token;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(SHIELD_STORAGE_KEY, token);
    }
  } catch {}
}

function createTimeoutSignal(ms = 15000): { signal?: AbortSignal; cleanup: () => void } {
  if (typeof AbortController === 'undefined') return { cleanup: () => {} };
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, cleanup: () => clearTimeout(id) };
}

function hasZeroBits(bytes: Uint8Array, difficulty: number): boolean {
  const fullBytes = Math.floor(difficulty / 8);
  const remBits = difficulty % 8;
  for (let i = 0; i < fullBytes; i += 1) {
    if (bytes[i] !== 0) return false;
  }
  if (remBits > 0) {
    const mask = (0xff << (8 - remBits)) & 0xff;
    if ((bytes[fullBytes] & mask) !== 0) return false;
  }
  return true;
}

async function solveEdgeShieldSilently(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) return false;
  if (shieldSolvePromise) return shieldSolvePromise;
  shieldSolvePromise = (async () => {
    try {
      const chalRes = await fetch('/__qamar_shield', { method: 'GET', credentials: 'same-origin' });
      if (!chalRes.ok) return false;
      const chal = await chalRes.json();
      const seed = String(chal?.seed || '');
      const expiresAt = Number(chal?.expiresAt || 0);
      const difficulty = Math.max(4, Math.min(20, Number(chal?.difficulty || 10)));
      const sig = String(chal?.sig || '');
      if (!seed || !sig || !expiresAt) return false;

      const enc = new TextEncoder();
      let foundNonce = -1;
      for (let nonce = 0; nonce < 50000; nonce += 1) {
        const buf = await window.crypto.subtle.digest('SHA-256', enc.encode(`${seed}:${nonce}`));
        if (hasZeroBits(new Uint8Array(buf), difficulty)) {
          foundNonce = nonce;
          break;
        }
      }
      if (foundNonce < 0) return false;

      const verifyRes = await fetch('/__qamar_shield', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed, expiresAt, sig, nonce: String(foundNonce) })
      });
      if (!verifyRes.ok) return false;
      try {
        const payload = await verifyRes.json();
        if (payload?.token) saveShieldToken(String(payload.token));
      } catch {}
      return true;
    } catch {
      return false;
    } finally {
      shieldSolvePromise = null;
    }
  })();
  return shieldSolvePromise;
}

async function fetchJsonWithShield(
  url: string,
  init: RequestInit,
  timeoutMs = 15000,
  retriedShield = false
): Promise<{ response: Response; data: any }> {
  const { signal, cleanup } = createTimeoutSignal(timeoutMs);
  try {
    const headers = new Headers(init.headers);
    const shieldTok = readStoredShieldToken();
    if (shieldTok) headers.set('x-qamar-shield', shieldTok);
    const response = await fetch(url, {
      ...init,
      credentials: init.credentials ?? 'same-origin',
      headers,
      signal
    });
    let data: any = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }
    if (
      !response.ok &&
      !retriedShield &&
      response.status === 403 &&
      (data?.code === 'SHIELD_CHALLENGE_REQUIRED' || (data?.code === 'BOT_BLOCKED' && !shieldTok))
    ) {
      const solved = await solveEdgeShieldSilently();
      if (solved) return fetchJsonWithShield(url, init, timeoutMs, true);
    }
    return { response, data };
  } finally {
    cleanup();
  }
}

async function callStore(method: string, args: any[] = []): Promise<any> {
  const { response, data } = await fetchJsonWithShield(
    '/api/store',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, args })
    },
    method === 'bulkInsertProducts' ? 30000 : 15000
  );
  if (!response.ok) {
    throw Object.assign(new Error(data.error || 'تعذر تنفيذ الطلب. راجع صلاحية حسابك.'), {
      code: data.code,
      status: response.status
    });
  }
  return data.result;
}

async function callPublicStoreGet(
  method: string,
  query: Record<string, string | number | undefined> = {}
): Promise<any> {
  const searchParams = new URLSearchParams({ method });
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== '') searchParams.set(k, String(v));
  }
  const url = `/api/store?${searchParams.toString()}`;
  if (inFlightPublicGets.has(url)) {
    return inFlightPublicGets.get(url)!;
  }
  const promise = (async () => {
    try {
      const { response, data } = await fetchJsonWithShield(url, { method: 'GET' }, 15000);
      if (!response.ok) {
        throw Object.assign(new Error(data.error || 'تعذر تنفيذ الطلب.'), {
          code: data.code,
          status: response.status
        });
      }
      return data.result;
    } finally {
      inFlightPublicGets.delete(url);
    }
  })();
  inFlightPublicGets.set(url, promise);
  return promise;
}

async function callAction(method: string, args: any[] = []) {
  try {
    return await callStore(method, args);
  } catch (e: any) {
    return { success: false, error: e.message, code: e.code };
  }
}

export const neonDb = {
  async getSession() { return callStore('getSession'); },
  async logoutSession() { return callStore('logout'); },
  async logoutAllDevices() { return callAction('logoutAllDevices', []); },
  async getActiveSessions() { return callAction('getActiveSessions', []); },
  async revokeSession(prefix: string) { return callAction('revokeSession', [prefix]); },
  async requestPasswordReset(email: string) { return callAction('requestPasswordReset', [email]); },
  async resetPassword(token: string, newPassword: string) { return callAction('resetPassword', [token, newPassword]); },
  async authenticateUser(email: string, password: string) { return callStore('authenticateUser', [email, password]); },
  async registerCustomer(
    name: string,
    email: string,
    phone: string,
    password: string,
    prefs?: { ageConfirmed?: boolean; marketingOptIn?: boolean }
  ) {
    return callStore('registerCustomer', [name, email, phone, password, prefs]);
  },
  async verifyTotpLogin(_email: string, code: string) { return callStore('completeSecondFactor', [code]); },
  async resendSecondFactorOtp() { return callAction('resendSecondFactorOtp', []); },
  async requestLoginOtp(email: string) { return callAction('requestLoginOtp', [email]); },
  async verifyLoginOtp(email: string, code: string) { return callStore('verifyLoginOtp', [email, code]); },
  async getUserAccess(userId: string) { return callStore('getUserAccess', [userId]); },
  async updateUserAccess(userId: string, access: { role: 'admin' | 'customer'; permissions: string[] }) {
    return callStore('updateUserAccess', [userId, access]);
  },
  async getAllUsers() { return callStore('getAllUsers'); },
  async getUserInsights(userId: string) { return callAction('getUserInsights', [userId]); },
  async getGuestVisitors(limit = 120) { return callStore('getGuestVisitors', [limit]); },
  async getGuestInsights(sessionId: string) { return callAction('getGuestInsights', [sessionId]); },
  async deleteGuestVisitor(sessionId: string) { return callAction('deleteGuestVisitor', [sessionId]); },
  async getRecentlyViewedProductIds(sessionId: string) {
    try { return await callStore('getRecentlyViewedProductIds', [sessionId]); } catch { return []; }
  },
  async adminCreateUser(data: { name: string; email: string; phone?: string; password: string; role: 'admin' | 'customer'; permissions?: string[] }) {
    return callAction('adminCreateUser', [data]);
  },
  async deleteUser(userId: string) { return callAction('deleteUser', [userId]); },
  async updateUserProfile(userId: string, data: any) { return callAction('updateUserProfile', [userId, data]); },
  async updateUserEmail(userId: string, newEmail: string) { return callAction('updateUserEmail', [userId, newEmail]); },
  async changePassword(userId: string, oldPass: string, newPass: string) {
    return callAction('changePassword', [userId, oldPass, newPass]);
  },

  async sendVerificationOtp(email: string, name?: string) {
    try {
      const { data } = await fetchJsonWithShield('/api/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, name })
      });
      return data;
    } catch {
      return { success: false, error: 'تعذر الاتصال بخدمة التحقق من البريد.' };
    }
  },

  async verifyOtpAndCreateUser(data: { email: string; code: string; name: string; phone: string; password?: string }) {
    try {
      const { data: resData } = await fetchJsonWithShield('/api/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      return resData;
    } catch {
      return { success: false, error: 'تعذر التحقق من الكود.' };
    }
  },

  async persistGoogleUser(googleUser: { credential: string }) {
    try {
      const { data } = await fetchJsonWithShield('/api/google-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(googleUser)
      });
      return data;
    } catch {
      return { success: false, error: 'تعذر حفظ بيانات Google.' };
    }
  },

  async setupTotp(userId: string) { return callAction('setupTotp', [userId]); },
  async confirmTotp(userId: string, code: string) { return callAction('confirmTotp', [userId, code]); },
  async disableTotp(userId: string, code: string) { return callAction('disableTotp', [userId, code]); },

  async getCollections(): Promise<StoreCollection[]> {
    return await callPublicStoreGet('getCollections');
  },
  async getAdminCollections(): Promise<StoreCollection[]> {
    return await callStore('getAdminCollections', []);
  },
  async createCollection(data: { title: string; handle?: string; short_description?: string; image?: string; sort_order?: number; is_visible?: boolean }) {
    return await callAction('createCollection', [data]);
  },
  async updateCollection(id: string, updates: { title?: string; handle?: string; short_description?: string; image?: string; sort_order?: number; is_visible?: boolean }) {
    return await callAction('updateCollection', [id, updates]);
  },
  async deleteCollection(id: string) {
    return await callAction('deleteCollection', [id]);
  },

  async getAllProducts(params?: { includeHidden?: boolean }): Promise<Product[]> {
    const pageSize = params?.includeHidden ? 400 : 100;
    const first = await this.getProducts({ limit: pageSize, offset: 0, includeHidden: params?.includeHidden });
    if (first.total <= pageSize) return first.products;
    const remaining = await Promise.all(
      Array.from({ length: Math.ceil(first.total / pageSize) - 1 }, (_, index) =>
        this.getProducts({ limit: pageSize, offset: (index + 1) * pageSize, includeHidden: params?.includeHidden })
      )
    );
    return [...first.products, ...remaining.flatMap(page => page.products)];
  },

  async getProducts(params?: {
    category?: string;
    search?: string;
    size?: string;
    minPrice?: number;
    maxPrice?: number;
    sort?: string;
    limit?: number;
    offset?: number;
    includeHidden?: boolean;
  }): Promise<{ products: Product[]; total: number }> {
    if (params?.includeHidden) {
      return await callStore('getProducts', [params]);
    }
    return await callPublicStoreGet('getProducts', {
      limit: Math.max(1, Math.min(100, Number(params?.limit) || 50)),
      offset: Math.max(0, Number(params?.offset) || 0),
      category: params?.category && params.category !== 'all' ? params.category : undefined,
      search: params?.search?.trim() || undefined,
      size: params?.size || undefined,
      minPrice: params?.minPrice,
      maxPrice: params?.maxPrice,
      sort: params?.sort && params.sort !== 'default' ? params.sort : undefined
    });
  },

  async toggleProductVisibility(productId: string, isActive: boolean): Promise<boolean> {
    return callStore('toggleProductVisibility', [productId, isActive]);
  },

  async updateProduct(productId: string, updates: any): Promise<boolean> {
    return callStore('updateProduct', [productId, updates]);
  },

  async deleteProduct(productId: string): Promise<boolean> {
    return callStore('deleteProduct', [productId]);
  },

  async bulkInsertProducts(products: Product[]): Promise<{ inserted: number; errors: number }> {
    return callStore('bulkInsertProducts', [products]);
  },

  async getStoreSettings(options?: { bypassCache?: boolean }): Promise<StoreSettings | null> {
    try {
      if (options?.bypassCache) return await callStore('getStoreSettings', []);
      return await callPublicStoreGet('getStoreSettings');
    } catch {
      return null;
    }
  },

  async updateStoreSettings(settings: Partial<StoreSettings>) {
    return callAction('updateStoreSettings', [settings]);
  },

  async saveBundleOffers(offers: BundleOffer[]) {
    return callAction('saveBundleOffers', [offers]);
  },

  async createOrder(order: Order): Promise<any> { return callStore('createOrder', [order]); },
  async getOrders(): Promise<Order[]> { return callStore('getOrders', []); },
  async getOrdersPaginated(params?: { page?: number; limit?: number; search?: string; status?: string; paymentStatus?: string; governorate?: string }) {
    return callStore('getOrdersPaginated', [params || {}]);
  },
  async getUsersPaginated(params?: { page?: number; limit?: number; search?: string; role?: string }) {
    return callStore('getUsersPaginated', [params || {}]);
  },
  async trackOrder(number: string, phone: string): Promise<Order | null> { return callStore('trackOrder', [number, phone]); },
  async getOrderDetails(orderNumber: string): Promise<{ order: Order; canAdminManage: boolean; transaction: any }> {
    return callStore('getOrderDetails', [orderNumber]);
  },
  async retryOrderPayment(params: { orderNumber: string; token?: string; phone?: string }): Promise<{ success?: boolean; order_number?: string; checkoutUrl?: string }> {
    return callStore('retryOrderPayment', [params]);
  },
  async cancelOrder(orderId: string, reason: string, by: 'customer_whatsapp' | 'admin') {
    return callStore('cancelOrder', [orderId, reason, by]);
  },
  async updateOrderState(id: string, changes: Record<string, string>) { return callStore('updateOrderState', [id, changes]); },

  async getPickingList(): Promise<Order[]> { return callStore('getPickingList', []); },
  async confirmPacking(orderId: string, codes: string[], options?: any) { return callAction('confirmPacking', [orderId, codes, options]); },
  async updateOrderStatus(orderId: string, status: string, options?: any) { return callAction('updateOrderStatus', [orderId, status, options]); },
  async getDeliveryBoard(): Promise<Order[]> { return callStore('getDeliveryBoard', []); },
  async recordDeliveryRefusal(orderId: string, reason: string, courierName?: string) {
    return callAction('recordDeliveryRefusal', [orderId, reason, courierName]);
  },
  async getRefusalHistory(phone: string) { return callStore('getRefusalHistory', [phone]); },
  async getAllRefusals(limit = 100) { return callStore('getAllRefusals', [limit]); },

  async trackActivity(activity: any) { return callStore('trackActivity', [activity]); },
  async syncActiveCart(cart: any) { return callStore('syncActiveCart', [cart]); },
  async getActiveCarts() { return callStore('getActiveCarts', []); },
  async getPersonalizedRecommendations(sessionId: string) { return callStore('getPersonalizedRecommendations', [sessionId]); },
  async logWishlistEvent(customerId: string, productId: string) { return callStore('logWishlistEvent', [customerId, productId]); },
  async getWishlistGap(limit = 5) { return callStore('getWishlistGap', [limit]); },

  async getAuditLog(limit = 100) { return callStore('getAuditLog', [limit]); },
  async addSupplierQuote(productId: string, supplierName: string, price: number) {
    return callStore('addSupplierQuote', [productId, supplierName, price]);
  },
  async getSupplierQuotes(productId: string) { return callStore('getSupplierQuotes', [productId]); },

  async submitProductReview(reviewData: any) { return callAction('submitProductReview', [reviewData]); },
  async getProductReviews(productId: string, sessionId?: string) {
    try { return await callStore('getProductReviews', [productId, sessionId]); } catch { return []; }
  },
  async getAllProductReviews(params?: { status?: string; limit?: number }) {
    try { return await callStore('getAllProductReviews', [params]); } catch { return { reviews: [], counts: { pending: 0, approved: 0, rejected: 0, all: 0 } }; }
  },
  async updateProductReviewStatus(reviewId: string, status: 'approved' | 'rejected') {
    return callAction('updateProductReviewStatus', [reviewId, status]);
  },
  async deleteProductReview(reviewId: string) { return callAction('deleteProductReview', [reviewId]); },

  async findOrCreateSupportTicket(phone: string, name?: string, subject?: string, orderId?: string) {
    return callStore('findOrCreateSupportTicket', [phone, name, subject, orderId]);
  },
  async createSupportTicket(phone: string, message: string, name?: string, subject?: string, orderId?: string) {
    return callStore('createSupportTicket', [phone, message, name, subject, orderId]);
  },
  async listSupportTickets(status?: string) { return callStore('listSupportTickets', [status]); },
  async getSupportTicket(ticketId: string) { return callStore('getSupportTicket', [ticketId]); },
  async replySupportTicket(ticketId: string, senderType: 'staff' | 'customer', body: string) {
    return callStore('replySupportTicket', [ticketId, senderType, body]);
  },
  async escalateSupportTicket(ticketId: string, reason: string) { return callStore('escalateSupportTicket', [ticketId, reason]); },
  async closeSupportTicket(ticketId: string) { return callStore('closeSupportTicket', [ticketId]); },
  async rateSupportTicket(ticketId: string, rating: number, comment?: string) {
    return callStore('rateSupportTicket', [ticketId, rating, comment]);
  },

  // Perfume ERP methods
  async getOilReserves(): Promise<OilReserve[]> { return callStore('getOilReserves', []); },
  async upsertOilReserve(entry: Partial<OilReserve>) { return callAction('upsertOilReserve', [entry]); },
  async deleteOilReserve(id: string) { return callAction('deleteOilReserve', [id]); },
  async getBottleSupplies(): Promise<BottleSupply[]> { return callStore('getBottleSupplies', []); },
  async updateBottleSupply(id: string, stockQty: number, costPerUnit?: number) {
    return callAction('updateBottleSupply', [id, stockQty, costPerUnit]);
  },
  async getFragranceNotes(): Promise<FragranceNotesEntry[]> {
    try { return await callPublicStoreGet('getFragranceNotes'); } catch { return []; }
  },
  async upsertFragranceNotes(entry: Partial<FragranceNotesEntry>) {
    return callAction('upsertFragranceNotes', [entry]);
  },

  // WhatsApp Automation & CRM RPCs
  async getWhatsAppAdminConfig() { return callStore('getWhatsAppAdminConfig', []); },
  async saveWhatsAppAdminConfig(config: any) { return callAction('saveWhatsAppAdminConfig', [config]); },
  async testWhatsAppConnection() { return callAction('testWhatsAppConnection', []); },
  async getWhatsAppNotifications(limit = 80) { return callStore('getWhatsAppNotifications', [limit]); },
  async sendOrderWhatsApp(orderId: string, type: string, customText?: string, recipientOverride?: string) {
    return callAction('sendOrderWhatsApp', [orderId, type, customText, recipientOverride]);
  },
  async sendTestWhatsApp(phone: string, text: string) {
    return callAction('sendTestWhatsApp', [phone, text]);
  },

  // Admin Email Alerts & Domain Mailer RPCs
  async getEmailAdminConfig() { return callStore('getEmailAdminConfig', []); },
  async saveEmailAdminConfig(config: any) { return callAction('saveEmailAdminConfig', [config]); },
  async testEmailConfig() { return callAction('testEmailConfig', []); },
  async getEmailNotifications(limit = 80) { return callStore('getEmailNotifications', [limit]); },
  async sendTestAdminEmail(toEmail?: string, text?: string) {
    return callAction('sendTestAdminEmail', [toEmail, text]);
  },

  // Payment Gateway Config RPCs (Kashier / Paymob)
  async getPaymentGatewayAdminConfig() { return callStore('getPaymentGatewayAdminConfig', []); },
  async savePaymentGatewayConfig(config: any) { return callAction('savePaymentGatewayConfig', [config]); },
  async testPaymentGatewayConfig() { return callAction('testPaymentGatewayConfig', []); },

  // Anti-Scraping Shield & Meta Feed Security RPCs
  async getSecurityShieldReport() { return callStore('getSecurityShieldReport', []); },
  async getMetaFeedConfig() { return callStore('getMetaFeedConfig', []); },
  async rotateMetaFeedToken() { return callAction('rotateMetaFeedToken', []); },

  // Privacy, Compliance, Telemetry & Ops RPCs
  async exportMyData() { return callAction('exportMyData', []); },
  async updatePrivacyPreferences(prefs: { marketingOptIn?: boolean; aiTrainingOptOut?: boolean }) {
    return callAction('updatePrivacyPreferences', [prefs]);
  },
  async recordConsent(prefs: { sessionId?: string; analytics?: boolean; marketing?: boolean; aiTrainingOptOut?: boolean; ageConfirmed?: boolean }) {
    return callAction('recordConsent', [prefs]);
  },
  async unsubscribeMarketing(email: string, reason?: string) {
    return callAction('unsubscribeMarketing', [email, reason]);
  },
  async submitBreachReport(data: { reporterName?: string; reporterEmail?: string; reporterPhone?: string; summary: string; severity?: string }) {
    return callAction('submitBreachReport', [data]);
  },
  async recordRumMetric(metric: { name: string; value: number; rating?: string; path?: string; deviceType?: string; connectionType?: string }) {
    return callAction('recordRumMetric', [metric]);
  },
  async getSystemErrors(params?: { limit?: number; unresolvedOnly?: boolean; severity?: string }) {
    return callStore('getSystemErrors', [params || {}]);
  },
  async resolveSystemError(errorId: string) { return callAction('resolveSystemError', [errorId]); },
  async getBackgroundJobsSummary(limit = 40) { return callStore('getBackgroundJobsSummary', [limit]); },
  async retryBackgroundJobs() { return callAction('retryBackgroundJobs', []); },
  async listBreachReports(limit = 50) { return callStore('listBreachReports', [limit]); },
  async updateBreachReportStatus(id: string, status: string, adminNotes?: string) {
    return callAction('updateBreachReportStatus', [id, status, adminNotes || '']);
  },
  async getRumSummary(days = 7) { return callStore('getRumSummary', [days]); },
  async runRetentionCleanup() { return callAction('runRetentionCleanup', []); }
};
