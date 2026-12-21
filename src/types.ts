export type CategoryKey =
  | 'all'
  | 'عطور-رجالى-ديزاينر'
  | 'عطور-نيش-وعطور-عربية-للجنسين'
  | 'عطور-نسائى-ديزاينر'
  | 'مسك-الخام-زيوت-عطرية'
  | 'بادى-سبلاش-لوشن-للجسم'
  | 'عطور-نيش'
  | 'بخور-فائق-الجودة'
  | 'عطور-في-الباكينج-الاوريجينال';

export interface ProductVariant {
  id: string;
  label: string;
  price: number;
  compareAtPrice?: number | null;
  sku?: string;
  stock?: number;
  costPrice?: number;
  image?: string | null;
}

export interface StoreCollection {
  id: string;
  handle: string;
  title: string;
  short_description?: string;
  image: string;
  sort_order: number;
  is_visible?: boolean;
  products_count?: number;
}

export interface Product {
  id: string;
  handle: string;
  sku?: string;
  name_ar: string;
  name_en: string;
  category: string;
  categories: string[];
  brand: string;
  price: number;
  original_price?: number;
  cost_price?: number;
  discount_percentage?: number;
  stock: number;
  recorded_stock?: number;
  in_stock: boolean;
  is_active: boolean;
  is_featured: boolean;
  featured_order?: number | null;
  shop_order: number;
  concentration?: string;
  gender?: 'men' | 'women' | 'unisex' | 'home' | string;
  scent_family?: string;
  notes_top?: string;
  notes_heart?: string;
  notes_base?: string;
  size_options: string[];
  variants: ProductVariant[];
  images: string[];
  description_ar: string;
  description_en: string;
  specs: Record<string, string>;
  rating?: number;
  reviews_count?: number;
  created_at?: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedSize?: string;
  variantId?: string;
  unitPrice: number;
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod = 'cod' | 'instapay' | 'vodafone_cash' | 'card' | 'credit_card';
export type PaymentStatus = 'unpaid' | 'failed' | 'paid' | 'verified';
export type PaymentGatewayProvider = 'none' | 'kashier' | 'paymob';
export type PaymentGatewayMode = 'test' | 'live';

export interface PaymentGatewayPublicState {
  provider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  configured: boolean;
  methods: {
    card: boolean;
    wallet: boolean;
    instapay: boolean;
  };
}

export interface DeliveryAddressFields {
  governorate: string;
  city: string;
  address_details: string;
  notes?: string;
  customer_whatsapp?: string;
  google_maps_url?: string;
  latitude?: number;
  longitude?: number;
}

export type BundleProductScope = 'all' | 'specific';
export type BundleSizeScope = 'all' | 'specific';

export interface BundleOffer {
  id: string;
  title: string;
  description?: string;
  enabled: boolean;
  buy_quantity: number;
  free_quantity: number;
  product_scope: BundleProductScope;
  product_ids: string[];
  size_scope: BundleSizeScope;
  size_labels: string[];
  max_applications?: number | null;
  show_banner?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface AppliedBundleOfferFreeItem {
  product_id: string;
  name_ar: string;
  selected_size: string;
  unit_price: number;
  quantity: number;
}

export interface AppliedBundleOffer {
  offer_id: string;
  title: string;
  buy_quantity: number;
  free_quantity: number;
  group_size: number;
  applications: number;
  free_units_count: number;
  discount_amount: number;
  free_items: AppliedBundleOfferFreeItem[];
}

export interface Order {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  customer_whatsapp?: string;
  customer_email?: string;
  governorate: string;
  city: string;
  address_details: string;
  notes?: string;
  google_maps_url?: string;
  latitude?: number;
  longitude?: number;
  items: CartItem[];
  subtotal: number;
  shipping_fee: number;
  discount: number;
  applied_offers?: AppliedBundleOffer[];
  vat_rate?: number;
  vat_amount?: number;
  invoice_number?: string;
  invoice_issued_at?: string;
  idempotency_key?: string;
  total: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_reference?: string;
  checkout_url?: string;
  order_status: OrderStatus;
  tracking_number: string;
  courier_name?: string;
  packed_at?: string;
  packed_by?: string;
  cancellation_reason?: string;
  cancelled_by?: string;
  cancelled_at?: string;
  whatsapp_notification_sent?: boolean;
  created_at: string;
  updated_at: string;
}

export type WhatsAppNotificationType =
  | 'order_confirmed'
  | 'admin_new_order'
  | 'admin_payment_success'
  | 'admin_payment_failed'
  | 'payment_failed_customer'
  | 'payment_verified'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'review_request'
  | 'custom';

export interface WhatsAppTemplates {
  order_confirmed?: string;
  admin_new_order?: string;
  admin_payment_success?: string;
  admin_payment_failed?: string;
  payment_failed_customer?: string;
  payment_verified?: string;
  processing?: string;
  shipped?: string;
  out_for_delivery?: string;
  delivered?: string;
  cancelled?: string;
  review_request?: string;
}

export interface WhatsAppAutoTriggers {
  admin_new_order: boolean;
  admin_payment_success: boolean;
  admin_payment_failed: boolean;
  payment_failed_customer: boolean;
  order_confirmed: boolean;
  payment_verified: boolean;
  processing: boolean;
  shipped: boolean;
  out_for_delivery: boolean;
  delivered: boolean;
  cancelled: boolean;
}

export interface PolicyPageCustomDoc {
  heading?: string;
  intro?: string;
  body?: string;
}

export interface PolicyPagesConfig {
  terms?: PolicyPageCustomDoc;
  privacy?: PolicyPageCustomDoc;
  refund?: PolicyPageCustomDoc;
  shipping?: PolicyPageCustomDoc;
}

export interface WhatsAppNotificationLog {
  id: string;
  order_id?: string;
  order_number?: string;
  phone: string;
  notification_type: WhatsAppNotificationType;
  message_text: string;
  status: 'sent' | 'failed' | 'pending';
  error_message?: string;
  sender_email?: string;
  created_at: string;
}

export interface GovernorateShippingOverride {
  shipping_fee: number;
  eta_days?: string;
}

export type GovernorateShippingRatesMap = Record<string, GovernorateShippingOverride>;

export interface CustomGovernorateEntry {
  name_ar: string;
  name_en?: string;
  shipping_fee: number;
  eta_days: string;
  is_custom?: boolean;
}

export type ShippingCityMatchType = 'manual' | 'equals' | 'not_equals';

export interface ShippingConditionRule {
  id: string;
  governorate: string;
  match_type: ShippingCityMatchType;
  zone_name?: string;
  city_keywords: string;
  shipping_fee: number;
  eta_days?: string;
  label?: string;
  is_active: boolean;
}

export interface StoreSettings {
  store_name: string;
  store_name_ar: string;
  tagline_ar: string;
  logo_url: string;
  favicon_url: string;
  primary_color: string;
  ink_normal: string;
  ink_subdued: string;
  whatsapp_number: string;
  phone: string;
  email: string;
  address_ar: string;
  store_maps_url?: string;
  shipping_fee: number;
  governorate_shipping_rates?: GovernorateShippingRatesMap;
  custom_governorates?: CustomGovernorateEntry[];
  governorate_shipping_rules?: ShippingConditionRule[];
  social_links: { name: string; link: string }[];
  hero_heading: string;
  hero_subheading: string;
  hero_image: string;
  hero_mobile_image: string;
  collections_heading: string;
  featured_heading: string;
  announcement_enabled: boolean;
  announcement_text: string;
  auto_send_on_order?: boolean;
  auto_send_on_status_change?: boolean;
  auto_alert_admin_on_order?: boolean;
  admin_alert_whatsapp_number?: string;
  admin_alert_email?: string;
  email_mirror_admin_whatsapp?: boolean;
  email_provider?: 'auto' | 'resend' | 'smtp';
  email_from_name?: string;
  email_from_address?: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_secure?: boolean;
  smtp_user?: string;
  smtp_pass?: string;
  resend_api_key?: string;
  meta_pixel_id?: string;
  meta_pixel_enabled?: boolean;
  ga4_measurement_id?: string;
  ga4_enabled?: boolean;
  gsc_verification_token?: string;
  commercial_register?: string;
  tax_id?: string;
  legal_entity_name?: string;
  vat_rate?: number;
  payment_gateway_provider?: PaymentGatewayProvider;
  payment_gateway_mode?: PaymentGatewayMode;
  payment_gateway_public?: PaymentGatewayPublicState;
  whatsapp_templates?: WhatsAppTemplates;
  whatsapp_auto_triggers?: WhatsAppAutoTriggers;
  policy_pages?: PolicyPagesConfig;
  bundle_offers?: BundleOffer[];
  whatsapp_automation_url?: string;
  whatsapp_automation_email?: string;
  whatsapp_automation_pass?: string;
}

export interface OilReserve {
  id: string;
  product_id?: string;
  perfume_title: string;
  brand: string;
  oil_supplier: string;
  stock_ml: number;
  cost_per_ml: number;
  concentration_pct: number;
  maceration_days: number;
  batch_code: string;
  shelf_location: string;
  notes: string;
  updated_at?: string;
}

export interface BottleSupply {
  id: string;
  size_label: string;
  bottle_type: string;
  stock_qty: number;
  cost_per_unit: number;
  min_threshold: number;
  supplier: string;
  updated_at?: string;
}

export interface FragranceNotesEntry {
  id: string;
  product_id: string;
  scent_family: string;
  inspired_by: string;
  concentration: string;
  gender: string;
  season: string;
  top_notes: string;
  heart_notes: string;
  base_notes: string;
  longevity_hours: string;
  sillage: string;
}
