import React, { useState, useMemo, useEffect } from 'react';
import { Sparkles, Boxes, Download, Upload, Star, Eye, EyeOff, Copy, Trash2, Edit3, Plus, Check, X, Link2, ImagePlus, FolderPlus, ArrowUp } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { neonDb } from '../../services/neonDb';
import { formatEGP } from '../../utils/arabicNumbers';
import { buildProductAdUrl } from '../../utils/adLinks';
import { uploadProductMediaFile, formatImageSize, getImageFormatLabel, type UploadedImageMeta } from '../../utils/imageUpload';
import {
  calcDiscountPercentage,
  calcPriceFromDiscount,
  getProductDiscountSummary,
  normalizeProductPricing,
  sanitizeVariantCompareAt,
  type DiscountInputMode
} from '../../utils/pricing';
import { PriceDiscountEditor } from './PriceDiscountEditor';
import type { Product, ProductVariant, StoreCollection } from '../../types';

const SAFE_RELATIVE_IMAGE_BASE = 'https://qamar-fragrances.com';

function sanitizeImageUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/[\u0000-\u001f\u007f<>'"\\]/.test(trimmed)) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    try {
      const parsed = new URL(trimmed, SAFE_RELATIVE_IMAGE_BASE);
      if (parsed.origin === SAFE_RELATIVE_IMAGE_BASE) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
    } catch {
      return '';
    }
    return '';
  }
  const dataMatch = trimmed.match(/^data:(image\/(?:png|jpe?g|webp|gif|avif));base64,([A-Za-z0-9+/=]+)$/i);
  if (dataMatch) {
    return `data:${dataMatch[1].toLowerCase()};base64,${dataMatch[2]}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

const STANDARD_PERFUME_SIZES = [
  '5ml',
  '10ml',
  '30ml',
  '50ml',
  '100ml',
  '55ml',
  '110ml',
  '125ml',
  '250ml',
  'ربع تولا',
  'نصف تولا',
  'تولا'
] as const;

const STANDARD_SIZE_SORT_ORDER = [
  'ربع تولا',
  'نصف تولا',
  'تولا',
  '5ml',
  '10ml',
  '30ml',
  '50ml',
  '55ml',
  '100ml',
  '110ml',
  '125ml',
  '250ml'
];

const DEFAULT_VARIANT_PRICES: Record<string, number> = {
  '5ml': 95,
  '10ml': 175,
  '30ml': 400,
  '50ml': 650,
  '100ml': 1200,
  '55ml': 700,
  '110ml': 1300,
  '125ml': 1400,
  '250ml': 2200,
  'ربع تولا': 150,
  'نصف تولا': 280,
  'تولا': 500
};

function createDefaultPerfumeVariants(now = Date.now()): ProductVariant[] {
  return (['5ml', '10ml', '30ml', '50ml', '100ml'] as const).map(label => ({
    id: `var-${label}-${now}`,
    label,
    price: DEFAULT_VARIANT_PRICES[label]
  }));
}

function sortVariantsByOrder(variants: ProductVariant[]): ProductVariant[] {
  return [...variants].sort((a, b) => {
    const ia = STANDARD_SIZE_SORT_ORDER.indexOf(a.label);
    const ib = STANDARD_SIZE_SORT_ORDER.indexOf(b.label);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

function isSinglePriceProduct(product: Product): boolean {
  if (product.specs?.product_kind === 'single') return true;
  if (!Array.isArray(product.variants) || product.variants.length === 0) return true;
  if (
    product.variants.length === 1 &&
    String(product.variants[0]?.label || '').trim() === 'العبوة الكاملة'
  ) {
    return true;
  }
  return false;
}

function buildProductHandle(nameAr: string, existingHandle?: string): string {
  if (
    existingHandle &&
    !existingHandle.startsWith('new-perfume-') &&
    !existingHandle.startsWith('new-product-')
  ) {
    return existingHandle;
  }
  const slug = nameAr
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  const suffix = Date.now().toString().slice(-5);
  return slug ? `${slug}-${suffix}` : `product-${Date.now()}`;
}

function safeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/"/g, '""');
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${guarded}"`;
}

export const InventoryAndCatalogPanel: React.FC<{ section: 'products' | 'inventory' | 'tools' }> = ({ section }) => {
  const { products, collections, updateProduct, toggleProductVisibility, deleteProduct, duplicateProduct, bulkAddProducts, refreshCollections } = useStore();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [editing, setEditing] = useState<Product | null>(null);
  const [productMode, setProductMode] = useState<'perfume' | 'single'>('perfume');
  const [draftVariants, setDraftVariants] = useState<ProductVariant[]>([]);
  const [customSizeLabel, setCustomSizeLabel] = useState('');
  const [customSizePrice, setCustomSizePrice] = useState('');
  const [showBulkDiscount, setShowBulkDiscount] = useState(false);
  const [bulkDiscountMode, setBulkDiscountMode] = useState<DiscountInputMode>('pct');
  const [bulkDiscountVal, setBulkDiscountVal] = useState('');
  const [reviews, setReviews] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [msgTone, setMsgTone] = useState<'ok' | 'err'>('ok');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [manualImageUrl, setManualImageUrl] = useState('');
  const [imageMetaByUrl, setImageMetaByUrl] = useState<Record<string, UploadedImageMeta>>({});

  const showStatus = (text: string, tone: 'ok' | 'err' = 'ok') => {
    setMsg(text);
    setMsgTone(tone);
  };

  // Categories (Collections) Manager State
  const [showCategoriesCard, setShowCategoriesCard] = useState(false);
  const [adminCategories, setAdminCategories] = useState<StoreCollection[]>(collections);
  const [newCatTitle, setNewCatTitle] = useState('');
  const [newCatHandle, setNewCatHandle] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatImage, setNewCatImage] = useState('/qamar-images/626c06f2fe557fd9.webp');
  const [catBusy, setCatBusy] = useState(false);
  const [editingCat, setEditingCat] = useState<StoreCollection | null>(null);

  const loadAdminCategories = async () => {
    try {
      const list = await neonDb.getAdminCollections();
      if (Array.isArray(list)) setAdminCategories(list);
    } catch {}
  };

  useEffect(() => {
    if (section === 'tools') {
      neonDb.getAllProductReviews().then(r => setReviews(r.reviews || [])).catch(() => {});
    }
    if (section === 'products') {
      void loadAdminCategories();
    }
  }, [section]);

  useEffect(() => {
    if (!adminCategories.length && collections.length) setAdminCategories(collections);
  }, [collections]);

  const activeCategoryList = adminCategories.length ? adminCategories : collections;

  const openProductEditor = (product: Product | null) => {
    setMsg('');
    setCustomSizeLabel('');
    setCustomSizePrice('');
    setShowBulkDiscount(false);
    setBulkDiscountVal('');
    if (!product) {
      const defaults = createDefaultPerfumeVariants();
      setProductMode('perfume');
      setDraftVariants(defaults);
      setEditing({
        id: `Product_new_${Date.now()}`,
        handle: `new-product-${Date.now()}`,
        name_ar: '',
        name_en: '',
        brand: 'Qamar Fragrances',
        category: activeCategoryList[0]?.handle || 'عطور-نيش-وعطور-عربية-للجنسين',
        categories: [activeCategoryList[0]?.handle || 'عطور-نيش-وعطور-عربية-للجنسين'],
        price: 95,
        cost_price: 45,
        stock: 50,
        in_stock: true,
        is_active: true,
        is_featured: false,
        shop_order: 0,
        concentration: 'Extrait / EDP',
        gender: 'unisex',
        size_options: defaults.map(v => v.label),
        variants: defaults,
        images: ['/qamar-images/626c06f2fe557fd9.webp'],
        description_ar: '',
        description_en: '',
        specs: { product_kind: 'perfume' }
      });
      return;
    }

    const single = isSinglePriceProduct(product);
    const existingVars = Array.isArray(product.variants)
      ? product.variants.map(sanitizeVariantCompareAt)
      : [];
    const normalized = normalizeProductPricing({
      ...product,
      variants: single ? [] : existingVars
    });

    setProductMode(single ? 'single' : 'perfume');
    setDraftVariants(!single && existingVars.length ? existingVars : createDefaultPerfumeVariants());
    setEditing({
      ...product,
      price: normalized.price,
      original_price: normalized.original_price,
      discount_percentage: normalized.discount_percentage,
      variants: single ? [] : existingVars,
      size_options: single ? [] : existingVars.map(v => v.label),
      specs: { ...(product.specs || {}), product_kind: single ? 'single' : 'perfume' }
    });
  };

  const switchProductMode = (nextMode: 'perfume' | 'single') => {
    if (!editing || nextMode === productMode) return;
    setProductMode(nextMode);
    if (nextMode === 'single') {
      if (editing.variants.length > 0) setDraftVariants(editing.variants);
      const isInitialMinPrice =
        editing.variants.length >= 4 && editing.price === 95 && editing.variants[0]?.label === '5ml';
      setEditing({
        ...editing,
        price: isInitialMinPrice ? 0 : Number(editing.price || editing.variants[0]?.price || 0),
        original_price: isInitialMinPrice ? undefined : editing.original_price,
        variants: [],
        size_options: [],
        concentration: '',
        gender: 'home',
        specs: { ...(editing.specs || {}), product_kind: 'single' }
      });
    } else {
      const restored = draftVariants.length ? draftVariants : createDefaultPerfumeVariants();
      const normalized = normalizeProductPricing({ ...editing, variants: restored });
      setEditing({
        ...editing,
        variants: normalized.variants,
        size_options: normalized.variants.map(v => v.label),
        price: normalized.price || Number(editing.price || 95),
        original_price: normalized.original_price,
        discount_percentage: normalized.discount_percentage,
        concentration: editing.concentration || 'Extrait / EDP',
        gender: editing.gender === 'home' ? 'unisex' : (editing.gender || 'unisex'),
        specs: { ...(editing.specs || {}), product_kind: 'perfume' }
      });
    }
  };

  const applyVariantsChange = (nextVariants: ProductVariant[]) => {
    if (!editing) return;
    const positivePrices = nextVariants.map(x => Number(x.price || 0)).filter(n => n > 0);
    const orderedPositive = nextVariants
      .filter(x => Number(x.price || 0) > 0)
      .slice()
      .sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    const minVar = orderedPositive[0];
    const nextOrig =
      minVar?.compareAtPrice && Number(minVar.compareAtPrice) > Number(minVar.price || 0)
        ? Number(minVar.compareAtPrice)
        : undefined;
    setDraftVariants(nextVariants);
    setEditing({
      ...editing,
      variants: nextVariants,
      size_options: nextVariants.map(x => x.label),
      price: positivePrices.length ? Math.min(...positivePrices) : 0,
      original_price: nextOrig
    });
  };

  const addVariantSize = (rawLabel: string, rawPrice?: number) => {
    if (!editing) return;
    const label = rawLabel.trim();
    if (!label) return;
    if (editing.variants.some(v => v.label.trim().toLowerCase() === label.toLowerCase())) {
      showStatus(`الحجم "${label}" مضاف بالفعل.`, 'err');
      return;
    }
    const price = Number.isFinite(rawPrice) && Number(rawPrice) > 0
      ? Number(rawPrice)
      : (DEFAULT_VARIANT_PRICES[label] ?? 350);
    const slug = label.replace(/\s+/g, '-');
    const next = sortVariantsByOrder([
      ...editing.variants,
      { id: `var-${slug}-${Date.now()}`, label, price }
    ]);
    applyVariantsChange(next);
  };

  const removeVariantSize = (variantId: string) => {
    if (!editing || editing.variants.length <= 1) return;
    const next = editing.variants.filter(v => v.id !== variantId);
    applyVariantsChange(next);
  };

  const handleProductImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !editing) return;
    setUploadingImg(true);
    setMsg('');
    try {
      const uploadedUrls: string[] = [];
      const nextMeta: Record<string, UploadedImageMeta> = {};
      const lastSummary: string[] = [];
      for (const file of files) {
        const res = await uploadProductMediaFile(file);
        if (res.success && res.url) {
          uploadedUrls.push(res.url);
          if (res.meta) {
            nextMeta[res.url] = res.meta;
            lastSummary.push(
              `${getImageFormatLabel(res.meta.mimeType)} · ${formatImageSize(res.meta.sizeBytes)}`
            );
          }
        } else if (res.error) {
          showStatus(res.error, 'err');
        }
      }
      if (Object.keys(nextMeta).length) {
        setImageMetaByUrl(prev => ({ ...prev, ...nextMeta }));
      }
      if (uploadedUrls.length) {
        setEditing(prev => (prev ? { ...prev, images: [...uploadedUrls, ...(prev.images || [])] } : prev));
        const info = lastSummary.length ? ` (${lastSummary.join('، ')})` : '';
        showStatus(`تم رفع ${uploadedUrls.length} صورة بنجاح${info} — اضغط "حفظ التغييرات" لتطبيقها على المنتج.`, 'ok');
      }
    } finally {
      setUploadingImg(false);
    }
  };

  const handleCategoryImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new' | 'edit'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImg(true);
    try {
      const res = await uploadProductMediaFile(file);
      if (res.success && res.url) {
        if (res.meta) {
          setImageMetaByUrl(prev => ({ ...prev, [res.url!]: res.meta! }));
        }
        if (target === 'new') setNewCatImage(res.url);
        else setEditingCat(prev => (prev ? { ...prev, image: res.url! } : prev));
        const info = res.meta
          ? ` (${getImageFormatLabel(res.meta.mimeType)} · ${formatImageSize(res.meta.sizeBytes)})`
          : '';
        showStatus(`تم رفع صورة التصنيف بنجاح${info}.`, 'ok');
      } else {
        showStatus(res.error || 'تعذر رفع صورة التصنيف.', 'err');
      }
    } finally {
      setUploadingImg(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatTitle.trim() || catBusy) return;
    setCatBusy(true);
    setMsg('');
    try {
      const res = await neonDb.createCollection({
        title: newCatTitle.trim(),
        handle: newCatHandle.trim() || undefined,
        short_description: newCatDesc.trim(),
        image: newCatImage.trim() || '/qamar-images/626c06f2fe557fd9.webp',
        sort_order: activeCategoryList.length
      });
      if (res?.success) {
        setNewCatTitle('');
        setNewCatHandle('');
        setNewCatDesc('');
        setNewCatImage('/qamar-images/626c06f2fe557fd9.webp');
        await loadAdminCategories();
        await refreshCollections();
        setMsg(`تم إنشاء التصنيف الجديد "${res.collection?.title}" بنجاح.`);
      } else {
        setMsg(res?.error || 'تعذر إنشاء التصنيف.');
      }
    } finally {
      setCatBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(p => {
      if (catFilter !== 'all' && p.category !== catFilter && !(p.categories || []).includes(catFilter)) return false;
      if (q && !`${p.name_ar} ${p.brand} ${p.handle}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, search, catFilter]);

  const valuation = useMemo(() => {
    let retail = 0, cost = 0, units = 0;
    for (const p of filtered) {
      units += p.stock;
      retail += p.price * p.stock;
      cost += (p.cost_price ?? Math.round(p.price * 0.45)) * p.stock;
    }
    return { retail, cost, margin: retail - cost, units };
  }, [filtered]);

  const exportCsv = () => {
    const headers = ['ID', 'Name', 'Brand', 'Category', 'StartingPrice', 'CostPrice', 'Stock', 'Sizes', 'Active'];
    const rows = filtered.map(p => [
      p.id, p.name_ar, p.brand, p.category, p.price, p.cost_price ?? 0, p.stock, (p.size_options || []).join('|'), p.is_active
    ].map(safeCsvCell).join(','));
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `qamar-inventory-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const exportXlsx = async () => {
    const { default: writeXlsxFile } = await import('write-excel-file/browser');
    const headers = ['المعرف', 'اسم العطر', 'الدار', 'القسم', 'أقل سعر', 'التكلفة', 'المخزون', 'الأحجام'].map(v => ({
      value: v,
      fontWeight: 'bold' as const
    }));
    const rows = filtered.map(p => [
      { value: p.id, type: String },
      { value: p.name_ar, type: String },
      { value: p.brand, type: String },
      { value: p.category, type: String },
      { value: Number(p.price || 0), type: Number },
      { value: Number(p.cost_price ?? 0), type: Number },
      { value: Number(p.stock || 0), type: Number },
      { value: (p.size_options || []).join(' / '), type: String }
    ]);
    await writeXlsxFile([headers, ...rows] as any, {
      sheet: 'Qamar Inventory',
      rightToLeft: true
    }).toFile(`qamar-inventory-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const importExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let rows: Record<string, any>[] = [];
    if (file.name.toLowerCase().endsWith('.csv')) {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter(Boolean);
      if (lines.length >= 2) {
        const headers = lines[0].split(',').map(h => h.replace(/^"|"$/g, '').trim());
        rows = lines.slice(1).map(line => {
          const cols = line.split(',').map(c => c.replace(/^"|"$/g, '').trim());
          return Object.fromEntries(headers.map((h, idx) => [h, cols[idx] ?? '']));
        });
      }
    } else {
      const { readSheet } = await import('read-excel-file/browser');
      const sheetRows = await readSheet(file);
      if (sheetRows.length >= 2) {
        const headers = sheetRows[0].map(h => String(h ?? '').trim());
        rows = sheetRows.slice(1).map(row =>
          Object.fromEntries(headers.map((h, idx) => [h, row[idx] ?? '']))
        );
      }
    }
    const mapped: Product[] = rows.filter(r => r['اسم العطر'] || r.name_ar).map((r, i) => ({
      id: String(r['المعرف'] || r.id || `Product_import_${Date.now()}_${i}`),
      handle: String(r['اسم العطر'] || r.name_ar),
      name_ar: String(r['اسم العطر'] || r.name_ar),
      name_en: String(r['اسم العطر'] || r.name_ar),
      brand: String(r['الدار'] || r.brand || 'Qamar Fragrances'),
      category: String(r['القسم'] || r.category || 'عطور-نيش-وعطور-عربية-للجنسين'),
      categories: [String(r['القسم'] || r.category || 'عطور-نيش-وعطور-عربية-للجنسين')],
      price: Number(r['أقل سعر'] || r.price || 100),
      cost_price: Number(r['التكلفة'] || r.cost_price || 45),
      stock: Number(r['المخزون'] || r.stock || 50),
      in_stock: true,
      is_active: true,
      is_featured: false,
      shop_order: 500 + i,
      size_options: ['5ml', '10ml', '30ml', '50ml', '100ml'],
      variants: [{ id: `var-${Date.now()}-${i}`, label: '100ml', price: Number(r['أقل سعر'] || r.price || 100) }],
      images: ['/qamar-images/626c06f2fe557fd9.webp'],
      description_ar: String(r['اسم العطر'] || r.name_ar),
      description_en: String(r['اسم العطر'] || r.name_ar),
      specs: {}
    }));
    const res = await bulkAddProducts(mapped);
    setMsg(`تم استيراد ${res.inserted} عطر بنجاح.`);
  };

  if (section === 'tools') {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-extrabold text-[#252a31] flex items-center gap-2">
          <Star className="w-5 h-5 text-[#fe9931]" />
          <span>مراجعة تقييمات العملاء ({reviews.length})</span>
        </h1>
        <div className="bg-white border rounded-2xl divide-y">
          {reviews.length === 0 ? (
            <p className="p-8 text-center text-sm text-gray-400">لا توجد تقييمات حالياً.</p>
          ) : reviews.map(r => (
            <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-[#252a31]">{r.author_name} — <span className="text-[#fe9931]">{r.product_name_ar}</span></p>
                <p className="text-gray-600 mt-1">{r.comment}</p>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-gray-100 text-[10px] font-bold">{r.status}</span>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={async () => { await neonDb.updateProductReviewStatus(r.id, 'approved'); setReviews(prev => prev.map(x => x.id === r.id ? { ...x, status: 'approved' } : x)); }}
                  className="p-2 rounded-lg bg-green-50 text-green-700"><Check className="w-4 h-4" /></button>
                <button type="button" onClick={async () => { await neonDb.updateProductReviewStatus(r.id, 'rejected'); setReviews(prev => prev.map(x => x.id === r.id ? { ...x, status: 'rejected' } : x)); }}
                  className="p-2 rounded-lg bg-amber-50 text-amber-700"><X className="w-4 h-4" /></button>
                <button type="button" onClick={async () => { await neonDb.deleteProductReview(r.id); setReviews(prev => prev.filter(x => x.id !== r.id)); }}
                  className="p-2 rounded-lg bg-red-50 text-red-600"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold text-[#252a31] flex items-center gap-2">
          {section === 'inventory' ? <Boxes className="w-5 h-5 text-[#fe9931]" /> : <Sparkles className="w-5 h-5 text-[#fe9931]" />}
          <span>{section === 'inventory' ? 'تقييم المخزون وتقارير Excel' : `إدارة كتالوج العطور (${products.length})`}</span>
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={exportXlsx} className="px-4 py-2 rounded-xl bg-[#4f4335] text-white text-xs font-bold flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" /> تصدير Excel
          </button>
          <button type="button" onClick={exportCsv} className="px-4 py-2 rounded-xl border bg-white text-xs font-bold flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" /> تصدير CSV
          </button>
          <label className="px-4 py-2 rounded-xl bg-[#fe9931] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> استيراد Excel
            <input type="file" accept=".xlsx,.csv" onChange={importExcel} className="hidden" />
          </label>
        </div>
      </div>

      {msg && (
        <div
          className={`p-3 rounded-xl text-xs font-bold border ${
            msgTone === 'err'
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-green-50 text-green-700 border-green-200'
          }`}
        >
          {msg}
        </div>
      )}

      {section === 'inventory' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-2xl border"><p className="text-xs text-gray-500">إجمالي الوحدات</p><p className="text-xl font-black mt-1">{valuation.units.toLocaleString()}</p></div>
          <div className="bg-white p-4 rounded-2xl border"><p className="text-xs text-gray-500">القيمة البيعية</p><p className="text-xl font-black text-[#fe9931] mt-1">{formatEGP(valuation.retail, false)}</p></div>
          <div className="bg-white p-4 rounded-2xl border"><p className="text-xs text-gray-500">تكلفة المخزون</p><p className="text-xl font-black mt-1">{formatEGP(valuation.cost, false)}</p></div>
          <div className="bg-white p-4 rounded-2xl border"><p className="text-xs text-gray-500">هامش الربح المتوقع</p><p className="text-xl font-black text-green-600 mt-1">{formatEGP(valuation.margin, false)}</p></div>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="ابحث باسم العطر أو الدار..."
          className="flex-1 min-w-[220px] px-4 py-2 rounded-xl border bg-white text-xs" />
        <select value={catFilter} onChange={e => setCatFilter(e.target.value)} className="px-4 py-2 rounded-xl border bg-white text-xs">
          <option value="all">كل المجموعات</option>
          {activeCategoryList.map(c => <option key={c.id} value={c.handle}>{c.title}</option>)}
        </select>
        {section === 'products' && (
          <button
            type="button"
            data-testid="btn-toggle-categories-manager"
            onClick={() => setShowCategoriesCard(v => !v)}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition ${
              showCategoriesCard ? 'bg-[#252a31] text-[#fe9931] border-[#252a31]' : 'bg-white text-[#252a31] hover:border-[#fe9931]'
            }`}
          >
            <FolderPlus className="w-4 h-4" />
            <span>إدارة التصنيفات ({activeCategoryList.length})</span>
          </button>
        )}
        <button
          type="button"
          data-testid="btn-add-new-product"
          onClick={() => openProductEditor(null)}
          className="px-4 py-2 rounded-xl bg-[#fe9931] text-white text-xs font-bold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> إضافة منتج جديد
        </button>
      </div>

      {section === 'products' && showCategoriesCard && (
        <div className="bg-white border-2 border-[#252a31]/15 rounded-2xl p-5 space-y-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm text-[#252a31] flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-[#fe9931]" />
              <span>إضافة وإدارة التصنيفات (Categories)</span>
            </h2>
            <button type="button" onClick={() => setShowCategoriesCard(false)} className="text-gray-400 hover:text-gray-600">
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleCreateCategory} className="bg-[#f8f9fb] border rounded-xl p-4 space-y-3">
            <p className="text-xs font-extrabold text-[#252a31]">+ إضافة تصنيف جديد</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <input
                type="text"
                required
                data-testid="input-new-category-title"
                value={newCatTitle}
                onChange={e => setNewCatTitle(e.target.value)}
                placeholder="اسم التصنيف (مثال: عطور صيفية ومنعشة)"
                className="px-3 py-2 border rounded-xl bg-white"
              />
              <input
                type="text"
                value={newCatHandle}
                onChange={e => setNewCatHandle(e.target.value)}
                placeholder="الرابط المختصر handle (اختياري)"
                className="px-3 py-2 border rounded-xl bg-white"
              />
              <input
                type="text"
                value={newCatDesc}
                onChange={e => setNewCatDesc(e.target.value)}
                placeholder="وصف مختصر (اختياري)"
                className="px-3 py-2 border rounded-xl bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <img src={newCatImage} alt="" className="w-10 h-10 rounded-lg object-cover border bg-white" />
              <div className="flex flex-col gap-0.5 text-[11px] text-gray-500">
                <span className="font-bold text-[#252a31]" dir="ltr">
                  {imageMetaByUrl[newCatImage]
                    ? `${getImageFormatLabel(imageMetaByUrl[newCatImage].mimeType)} • ${formatImageSize(imageMetaByUrl[newCatImage].sizeBytes)}`
                    : getImageFormatLabel(newCatImage)}
                </span>
                <span>أي صيغة صورة متاحة بدون قيود</span>
              </div>
              <label className="px-3.5 py-2 rounded-xl border border-dashed border-[#fe9931] bg-white text-[#252a31] font-bold cursor-pointer flex items-center gap-1.5 hover:bg-amber-50">
                <ImagePlus className="w-4 h-4 text-[#fe9931]" />
                <span>{uploadingImg ? 'جاري الرفع...' : 'رفع صورة للتصنيف'}</span>
                <input
                  type="file"
                  accept="image/*,.heic,.heif,.jfif,.bmp,.tif,.tiff,.ico,.svg"
                  onChange={e => handleCategoryImageUpload(e, 'new')}
                  className="hidden"
                />
              </label>
              <button
                type="submit"
                disabled={catBusy || uploadingImg}
                data-testid="btn-create-category"
                className="px-5 py-2 rounded-full bg-[#fe9931] text-white font-bold disabled:opacity-60"
              >
                {catBusy ? 'جاري الحفظ...' : 'إضافة التصنيف'}
              </button>
            </div>
          </form>

          {editingCat && (
            <div className="bg-amber-50/70 border border-[#fe9931] rounded-xl p-4 space-y-3 text-xs">
              <div className="flex justify-between items-center font-bold">
                <span>تعديل التصنيف: {editingCat.title}</span>
                <button type="button" onClick={() => setEditingCat(null)}><X className="w-4 h-4" /></button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={editingCat.title}
                  onChange={e => setEditingCat({ ...editingCat, title: e.target.value })}
                  className="px-3 py-2 border rounded-xl bg-white"
                  placeholder="اسم التصنيف"
                />
                <input
                  type="text"
                  value={editingCat.short_description || ''}
                  onChange={e => setEditingCat({ ...editingCat, short_description: e.target.value })}
                  className="px-3 py-2 border rounded-xl bg-white"
                  placeholder="وصف مختصر"
                />
                <input
                  type="number"
                  value={editingCat.sort_order}
                  onChange={e => setEditingCat({ ...editingCat, sort_order: Number(e.target.value) })}
                  className="px-3 py-2 border rounded-xl bg-white"
                  placeholder="الترتيب"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <img src={editingCat.image} alt="" className="w-10 h-10 rounded-lg object-cover border bg-white" />
                <span className="text-[11px] font-bold text-gray-600" dir="ltr">
                  {imageMetaByUrl[editingCat.image]
                    ? `${getImageFormatLabel(imageMetaByUrl[editingCat.image].mimeType)} • ${formatImageSize(imageMetaByUrl[editingCat.image].sizeBytes)}`
                    : getImageFormatLabel(editingCat.image)}
                </span>
                <label className="px-3 py-1.5 rounded-xl border bg-white font-bold cursor-pointer flex items-center gap-1.5">
                  <ImagePlus className="w-3.5 h-3.5 text-[#fe9931]" />
                  <span>رفع صورة جديدة</span>
                  <input
                    type="file"
                    accept="image/*,.heic,.heif,.jfif,.bmp,.tif,.tiff,.ico,.svg"
                    onChange={e => handleCategoryImageUpload(e, 'edit')}
                    className="hidden"
                  />
                </label>
                <label className="flex items-center gap-1.5 font-bold">
                  <input
                    type="checkbox"
                    checked={editingCat.is_visible !== false}
                    onChange={e => setEditingCat({ ...editingCat, is_visible: e.target.checked })}
                    className="accent-[#fe9931]"
                  />
                  <span>ظاهر بالمتجر</span>
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const r = await neonDb.updateCollection(editingCat.id, {
                      title: editingCat.title,
                      short_description: editingCat.short_description,
                      image: editingCat.image,
                      sort_order: editingCat.sort_order,
                      is_visible: editingCat.is_visible !== false
                    });
                    if (r?.success) {
                      setEditingCat(null);
                      await loadAdminCategories();
                      await refreshCollections();
                      showStatus('تم تحديث التصنيف بنجاح.', 'ok');
                    } else {
                      showStatus(r?.error || 'تعذر تحديث التصنيف.', 'err');
                    }
                  }}
                  className="px-4 py-1.5 rounded-full bg-[#252a31] text-[#fe9931] font-bold"
                >
                  حفظ التعديل
                </button>
              </div>
            </div>
          )}

          <div className="divide-y border rounded-xl overflow-hidden text-xs">
            {activeCategoryList.map(c => (
              <div key={c.id} className="p-3 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-gray-50">
                <div className="flex items-center gap-3">
                  <img src={c.image || '/qamar-images/626c06f2fe557fd9.webp'} alt="" className="w-10 h-10 rounded-lg object-cover bg-gray-100 border" />
                  <div>
                    <p className="font-bold text-[#252a31]">{c.title}</p>
                    <p className="text-[11px] text-gray-500">{c.handle} • {c.products_count ?? 0} منتجات</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await neonDb.updateCollection(c.id, { is_visible: c.is_visible === false });
                      await loadAdminCategories();
                      await refreshCollections();
                    }}
                    className="p-1.5 rounded-lg border hover:bg-gray-100"
                    title="إظهار / إخفاء"
                  >
                    {c.is_visible !== false ? <Eye className="w-3.5 h-3.5 text-green-600" /> : <EyeOff className="w-3.5 h-3.5 text-gray-400" />}
                  </button>
                  <button type="button" onClick={() => setEditingCat(c)} className="p-1.5 rounded-lg border hover:bg-gray-100" title="تعديل التصنيف">
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await neonDb.deleteCollection(c.id);
                      await loadAdminCategories();
                      await refreshCollections();
                      setMsg(`تم حذف التصنيف "${c.title}".`);
                    }}
                    className="p-1.5 rounded-lg border hover:bg-red-50 text-red-500"
                    title="حذف"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {editing && (
        <div className="bg-white border-2 border-[#fe9931] rounded-2xl p-5 space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-sm text-[#252a31]">
              {products.some(p => p.id === editing.id) ? `تعديل: ${editing.name_ar}` : 'منتج جديد'}
            </h3>
            <button type="button" onClick={() => setEditing(null)}><X className="w-4 h-4 text-gray-500" /></button>
          </div>

          {/* Product Kind / Pricing Mode Switcher */}
          <div className="space-y-1.5" data-testid="product-mode-selector">
            <p className="text-xs font-extrabold text-[#252a31]">نوع المنتج ونظام التسعير:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <button
                type="button"
                data-testid="btn-mode-perfume"
                onClick={() => switchProductMode('perfume')}
                className={`p-3 rounded-xl border-2 text-right transition ${
                  productMode === 'perfume'
                    ? 'border-[#fe9931] bg-amber-50/70 text-[#252a31]'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                }`}
              >
                <span className="block font-extrabold">عطر بأحجام (ml / تولا)</span>
                <span className="block text-[11px] text-gray-500 mt-0.5">
                  أحجام متعددة مثل 5ml، 10ml، 30ml، 50ml، 100ml مع أسعار لكل حجم
                </span>
              </button>
              <button
                type="button"
                data-testid="btn-mode-single"
                onClick={() => switchProductMode('single')}
                className={`p-3 rounded-xl border-2 text-right transition ${
                  productMode === 'single'
                    ? 'border-[#fe9931] bg-amber-50/70 text-[#252a31]'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                }`}
              >
                <span className="block font-extrabold">منتج بدون أحجام ملى (فواحة / بخور / قطعة)</span>
                <span className="block text-[11px] text-gray-500 mt-0.5">
                  سعر بيع موحّد بدون خاصية كام ملى (مناسب للفواحات، علب البخور، المباخر...)
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-bold text-gray-600 block">اسم المنتج</span>
              <input
                type="text"
                data-testid="input-product-name"
                value={editing.name_ar}
                onChange={e => setEditing({ ...editing, name_ar: e.target.value })}
                placeholder={productMode === 'single' ? 'مثال: فواحة كهربائية كريستال أو علبة بخور' : 'مثال: سوفاج اليكسير أو عود ملكي'}
                className="w-full px-3 py-2 border rounded-xl"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-gray-600 block">الدار / العلامة التجارية</span>
              <input
                type="text"
                value={editing.brand}
                onChange={e => setEditing({ ...editing, brand: e.target.value })}
                placeholder="مثال: Qamar Fragrances"
                className="w-full px-3 py-2 border rounded-xl"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-gray-600 block">المخزون (الكمية المتاحة)</span>
              <input
                type="number"
                min={0}
                value={editing.stock}
                onChange={e => setEditing({ ...editing, stock: Number(e.target.value) })}
                placeholder="50"
                className="w-full px-3 py-2 border rounded-xl"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-gray-600 block">سعر التكلفة (ج.م)</span>
              <input
                type="number"
                min={0}
                value={editing.cost_price ?? 0}
                onChange={e => setEditing({ ...editing, cost_price: Number(e.target.value) })}
                placeholder="45"
                className="w-full px-3 py-2 border rounded-xl"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-gray-600 block">التصنيف (المجموعة)</span>
              <select
                value={editing.category}
                onChange={e => setEditing({ ...editing, category: e.target.value, categories: [e.target.value] })}
                className="w-full px-3 py-2 border rounded-xl bg-white"
              >
                {activeCategoryList.map(c => <option key={c.id} value={c.handle}>{c.title}</option>)}
              </select>
            </label>
            {productMode === 'single' ? (
              <PriceDiscountEditor
                key={`single-${editing.id}`}
                label="سعر البيع الموحّد (ج.م)"
                price={Number(editing.price || 0)}
                compareAtPrice={editing.original_price ?? null}
                testIdPrefix="single"
                priceTestId="input-single-price"
                onChange={({ price, compareAtPrice }) =>
                  setEditing(prev =>
                    prev
                      ? {
                          ...prev,
                          price,
                          original_price: compareAtPrice ?? undefined
                        }
                      : prev
                  )
                }
              />
            ) : (
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={editing.is_featured}
                    onChange={e => setEditing({ ...editing, is_featured: e.target.checked })}
                    className="accent-[#fe9931]"
                  />
                  <span>عرض في "عطورنا الفائقة"</span>
                </label>
              </div>
            )}
          </div>

          {productMode === 'single' && (
            <label className="flex items-center gap-2 font-bold text-xs">
              <input
                type="checkbox"
                checked={editing.is_featured}
                onChange={e => setEditing({ ...editing, is_featured: e.target.checked })}
                className="accent-[#fe9931]"
              />
              <span>عرض في "عطورنا الفائقة" بالصفحة الرئيسية</span>
            </label>
          )}

          <label className="block space-y-1 text-xs">
            <span className="font-bold text-gray-600 block">وصف المنتج (اختياري)</span>
            <textarea
              rows={2}
              value={editing.description_ar}
              onChange={e => setEditing({ ...editing, description_ar: e.target.value })}
              placeholder={productMode === 'single' ? 'اكتب تفاصيل الفواحة أو البخور (السعة، طريقة التشغيل، الرائحة...)' : 'اكتب وصفاً مختصراً للعطر ومكوناته وثباته...'}
              className="w-full px-3 py-2 border rounded-xl resize-y"
            />
          </label>

          {/* Product Images Uploader & Gallery Order */}
          <div className="border-t pt-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-[#252a31]">صور المنتج ({(editing.images || []).length}) — الأولى هي الصورة الرئيسية</p>
                <p className="text-[11px] text-gray-500 mt-0.5">ارفع أي صيغة صورة بحرية (JPG, PNG, WebP, GIF, AVIF, HEIC, BMP...) وسيظهر نوعها وحجمها أدناه.</p>
              </div>
              <label className="px-4 py-2 rounded-xl bg-[#252a31] text-[#fe9931] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:opacity-95">
                <ImagePlus className="w-4 h-4" />
                <span>{uploadingImg ? 'جاري رفع الصور...' : 'رفع صور جديدة من جهازك'}</span>
                <input
                  type="file"
                  data-testid="input-upload-product-images"
                  accept="image/*,.heic,.heif,.jfif,.bmp,.tif,.tiff,.ico,.svg"
                  multiple
                  disabled={uploadingImg}
                  onChange={handleProductImagesUpload}
                  className="hidden"
                />
              </label>
            </div>

            {msg && (
              <div
                className={`p-2.5 rounded-xl text-xs font-bold border ${
                  msgTone === 'err'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : 'bg-green-50 text-green-700 border-green-200'
                }`}
              >
                {msg}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              {(editing.images || []).map((imgUrl, idx) => {
                const safeImgUrl = sanitizeImageUrl(imgUrl);
                const meta = imageMetaByUrl[imgUrl];
                const formatLabel = meta ? getImageFormatLabel(meta.mimeType) : getImageFormatLabel(imgUrl);
                const sizeLabel = meta?.sizeBytes ? formatImageSize(meta.sizeBytes) : '';
                return (
                  <div key={`${imgUrl}-${idx}`} className="relative group border rounded-xl p-1.5 bg-[#f8f9fb] flex flex-col items-center gap-1.5">
                    <img src={safeImgUrl || '/qamar-images/626c06f2fe557fd9.webp'} alt="" className="w-20 h-20 rounded-lg object-cover bg-white" />
                    <div className="text-[10px] font-bold text-gray-600 bg-white border border-gray-200 rounded-md px-1.5 py-0.5 text-center" dir="ltr">
                      <span>{formatLabel}</span>
                      {sizeLabel ? <span> • {sizeLabel}</span> : null}
                      {meta?.width && meta?.height ? <span className="block text-[9px] text-gray-400">{meta.width}×{meta.height}</span> : null}
                    </div>
                    <div className="flex items-center gap-1 text-[10px]">
                      {idx === 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#fe9931] text-white font-bold">رئيسية</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...(editing.images || [])];
                            const [picked] = next.splice(idx, 1);
                            next.unshift(picked);
                            setEditing({ ...editing, images: next });
                          }}
                          className="px-1.5 py-0.5 rounded border bg-white hover:border-[#fe9931] font-bold flex items-center gap-0.5"
                          title="تعيين كصورة رئيسية"
                        >
                          <ArrowUp className="w-3 h-3" /> رئيسية
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const next = (editing.images || []).filter((_, i) => i !== idx);
                          setEditing({ ...editing, images: next.length ? next : ['/qamar-images/626c06f2fe557fd9.webp'] });
                        }}
                        className="p-1 rounded bg-red-50 text-red-600 hover:bg-red-100"
                        title="حذف الصورة"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex gap-2 text-xs">
              <input
                type="url"
                dir="ltr"
                value={manualImageUrl}
                onChange={e => setManualImageUrl(e.target.value)}
                placeholder="أو أضف رابط صورة مباشر (https://... أو /qamar-images/...)"
                className="flex-1 px-3 py-1.5 border rounded-xl"
              />
              <button
                type="button"
                onClick={() => {
                  const clean = sanitizeImageUrl(manualImageUrl);
                  if (!clean) {
                    if (manualImageUrl.trim()) {
                      showStatus('رابط الصورة غير صالح. استخدم رابطاً يبدأ بـ https:// أو /', 'err');
                    }
                    return;
                  }
                  setEditing({ ...editing, images: [clean, ...(editing.images || [])] });
                  setManualImageUrl('');
                }}
                className="px-3 py-1.5 rounded-xl border font-bold text-[#252a31] hover:border-[#fe9931]"
              >
                إضافة رابط
              </button>
            </div>
          </div>

          {productMode === 'single' ? (
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-[#fe9931]/40 text-xs text-[#4f4335] leading-relaxed">
              هذا المنتج مضبوط كـ <strong>منتج بدون أحجام ملى</strong> — سيظهر في المتجر بسعر البيع الموحّد ({formatEGP(Number(editing.price || 0), false)})
              {(() => {
                const pct = calcDiscountPercentage(editing.original_price, editing.price);
                return pct && editing.original_price ? (
                  <> بدلاً من <span className="line-through text-gray-400">{formatEGP(editing.original_price, false)}</span> (<strong className="text-[#b45309]">خصم {pct}%</strong>)</>
                ) : null;
              })()}
              {' '}مع زر "اشتري الآن" مباشرةً دون اختيارات ml.
            </div>
          ) : (
            <div className="space-y-3 border-t pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-bold text-gray-600">أسعار الأحجام:</p>
                  <button
                    type="button"
                    data-testid="btn-toggle-bulk-discount"
                    onClick={() => setShowBulkDiscount(v => !v)}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition ${
                      showBulkDiscount
                        ? 'bg-[#252a31] text-[#fe9931] border-[#252a31]'
                        : 'border-dashed border-[#fe9931]/70 text-[#b45309] hover:bg-amber-50'
                    }`}
                  >
                    تطبيق خصم على كل الأحجام
                  </button>
                </div>
                <span className="text-[11px] text-gray-400">يمكنك تعديل السعر أو إضافة خصم لأي حجم بنسبة % أو برقم</span>
              </div>

              {showBulkDiscount && (
                <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-[#f8f9fb] border border-[#fe9931]/30 text-xs">
                  <span className="font-bold text-[#252a31]">خصم موحّد لكل الأحجام:</span>
                  <div className="inline-flex rounded-lg border border-gray-200 bg-white overflow-hidden text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setBulkDiscountMode('pct')}
                      className={`px-2.5 py-1 transition ${bulkDiscountMode === 'pct' ? 'bg-[#fe9931] text-white' : 'text-gray-600'}`}
                    >
                      % نسبة
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkDiscountMode('amount')}
                      className={`px-2.5 py-1 transition ${bulkDiscountMode === 'amount' ? 'bg-[#fe9931] text-white' : 'text-gray-600'}`}
                    >
                      ج.م رقم
                    </button>
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={bulkDiscountMode === 'pct' ? 99 : undefined}
                    data-testid="input-bulk-discount-value"
                    value={bulkDiscountVal}
                    onChange={e => setBulkDiscountVal(e.target.value)}
                    placeholder={bulkDiscountMode === 'pct' ? 'مثال: 15' : 'مثال: 50'}
                    className="w-24 px-2.5 py-1 border rounded-lg bg-white font-semibold"
                  />
                  <button
                    type="button"
                    data-testid="btn-apply-bulk-discount"
                    onClick={() => {
                      const val = Number(bulkDiscountVal);
                      if (!Number.isFinite(val) || val <= 0) {
                        showStatus('أدخل قيمة خصم صحيحة أكبر من صفر.', 'err');
                        return;
                      }
                      const next = editing.variants.map(v => {
                        const baseOrig =
                          v.compareAtPrice && Number(v.compareAtPrice) > Number(v.price)
                            ? Number(v.compareAtPrice)
                            : Number(v.price || 0);
                        if (baseOrig <= 0) return v;
                        const nextPrice = calcPriceFromDiscount(baseOrig, bulkDiscountMode, val);
                        return sanitizeVariantCompareAt({
                          ...v,
                          price: nextPrice,
                          compareAtPrice: baseOrig
                        });
                      });
                      applyVariantsChange(next);
                      setShowBulkDiscount(false);
                      setBulkDiscountVal('');
                    }}
                    className="px-3 py-1 rounded-lg bg-[#fe9931] text-white font-bold"
                  >
                    تطبيق
                  </button>
                  {editing.variants.some(v => v.compareAtPrice && v.compareAtPrice > v.price) && (
                    <button
                      type="button"
                      onClick={() => {
                        const cleared = editing.variants.map(v => ({
                          ...v,
                          price: v.compareAtPrice && v.compareAtPrice > v.price ? Number(v.compareAtPrice) : v.price,
                          compareAtPrice: null
                        }));
                        applyVariantsChange(cleared);
                        setShowBulkDiscount(false);
                      }}
                      className="px-2.5 py-1 rounded-lg border bg-white text-gray-600 hover:text-red-600 font-bold"
                    >
                      إلغاء كل الخصومات
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {editing.variants.map((v, idx) => (
                  <PriceDiscountEditor
                    key={v.id}
                    variantMode
                    label={v.label}
                    price={Number(v.price || 0)}
                    compareAtPrice={v.compareAtPrice ?? null}
                    testIdPrefix={v.label}
                    disableRemove={editing.variants.length <= 1}
                    removeTitle={editing.variants.length <= 1 ? 'يلزم حجم واحد على الأقل — أو اختر "منتج بدون أحجام ملى" بالأعلى' : `حذف حجم ${v.label}`}
                    onRemove={() => removeVariantSize(v.id)}
                    onChange={({ price, compareAtPrice }) => {
                      const next = [...editing.variants];
                      next[idx] = { ...v, price, compareAtPrice };
                      applyVariantsChange(next);
                    }}
                  />
                ))}
              </div>

              {/* Quick-add missing standard sizes (including 30ml, 55ml, tola...) */}
              {(() => {
                const existingSet = new Set(editing.variants.map(v => v.label.trim().toLowerCase()));
                const missingSizes = STANDARD_PERFUME_SIZES.filter(sz => !existingSet.has(sz.toLowerCase()));
                if (!missingSizes.length) return null;
                return (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-gray-500">إضافة حجم سريع:</span>
                    {missingSizes.map(sz => (
                      <button
                        key={sz}
                        type="button"
                        data-testid={`btn-quick-add-size-${sz}`}
                        onClick={() => addVariantSize(sz)}
                        className="px-2.5 py-1 rounded-full border border-dashed border-[#fe9931] text-[#252a31] hover:bg-[#fe9931] hover:text-white font-bold transition"
                      >
                        + {sz}
                      </button>
                    ))}
                  </div>
                );
              })()}

              {/* Custom size/option input */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="text"
                  data-testid="input-custom-size-label"
                  value={customSizeLabel}
                  onChange={e => setCustomSizeLabel(e.target.value)}
                  placeholder="حجم أو خيار مخصص (مثال: 200ml أو 100 جم)"
                  className="px-3 py-1.5 border rounded-xl min-w-[200px]"
                />
                <input
                  type="number"
                  min={1}
                  data-testid="input-custom-size-price"
                  value={customSizePrice}
                  onChange={e => setCustomSizePrice(e.target.value)}
                  placeholder="السعر (ج.م)"
                  className="w-28 px-3 py-1.5 border rounded-xl"
                />
                <button
                  type="button"
                  data-testid="btn-add-custom-size"
                  onClick={() => {
                    const label = customSizeLabel.trim();
                    const price = Number(customSizePrice);
                    if (!label) {
                      showStatus('أدخل اسم الحجم أو الخيار أولاً.', 'err');
                      return;
                    }
                    if (!Number.isFinite(price) || price <= 0) {
                      showStatus('أدخل سعراً صحيحاً للحجم المضاف.', 'err');
                      return;
                    }
                    addVariantSize(label, price);
                    setCustomSizeLabel('');
                    setCustomSizePrice('');
                  }}
                  className="px-3.5 py-1.5 rounded-xl border border-[#252a31] text-[#252a31] hover:bg-[#252a31] hover:text-white font-bold transition"
                >
                  + إضافة حجم
                </button>
              </div>
            </div>
          )}

          <button type="button" data-testid="btn-save-product" onClick={async () => {
            if (!editing.name_ar.trim()) {
              showStatus('أدخل اسم المنتج أولاً.', 'err');
              return;
            }
            let payloadToSave: Product;
            if (productMode === 'single') {
              const singlePrice = Number(editing.price || 0);
              if (!Number.isFinite(singlePrice) || singlePrice <= 0) {
                showStatus('أدخل سعر بيع صحيح للمنتج (أكبر من صفر).', 'err');
                return;
              }
              payloadToSave = normalizeProductPricing({
                ...editing,
                handle: buildProductHandle(editing.name_ar, editing.handle),
                name_en: editing.name_en || editing.name_ar,
                price: singlePrice,
                variants: [],
                size_options: [],
                concentration: '',
                gender: editing.gender && editing.gender !== 'unisex' ? editing.gender : 'home',
                specs: { ...(editing.specs || {}), product_kind: 'single' }
              });
            } else {
              const validVariants = editing.variants
                .map(v => sanitizeVariantCompareAt({ ...v, label: String(v.label || '').trim(), price: Number(v.price || 0) }))
                .filter(v => v.label);
              if (!validVariants.length || validVariants.some(v => !Number.isFinite(v.price) || v.price <= 0)) {
                showStatus('أدخل أسعاراً صحيحة (أكبر من صفر) لجميع الأحجام المضافة.', 'err');
                return;
              }
              payloadToSave = normalizeProductPricing({
                ...editing,
                handle: buildProductHandle(editing.name_ar, editing.handle),
                name_en: editing.name_en || editing.name_ar,
                variants: validVariants,
                size_options: validVariants.map(v => v.label),
                price: Math.min(...validVariants.map(v => v.price)),
                concentration: editing.concentration || 'Extrait / EDP',
                gender: editing.gender === 'home' ? 'unisex' : (editing.gender || 'unisex'),
                specs: { ...(editing.specs || {}), product_kind: 'perfume' }
              });
            }

            const exists = products.some(p => p.id === payloadToSave.id);
            if (exists) {
              const ok = await updateProduct(payloadToSave.id, payloadToSave);
              if (!ok) {
                showStatus('تعذر حفظ تعديلات المنتج في قاعدة البيانات.', 'err');
                return;
              }
            } else {
              const res = await bulkAddProducts([payloadToSave]);
              if (!res?.inserted) {
                showStatus('تعذر إضافة المنتج الجديد في قاعدة البيانات.', 'err');
                return;
              }
            }
            setEditing(null);
            await refreshCollections();
            await loadAdminCategories();
            showStatus('تم حفظ بيانات المنتج بنجاح.', 'ok');
          }} className="px-6 py-2 rounded-full bg-[#fe9931] text-white text-xs font-bold">
            حفظ التغييرات
          </button>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full text-xs text-right">
            <thead className="bg-gray-50 font-bold text-gray-500 sticky top-0">
              <tr>
                <th className="p-3">المنتج</th>
                <th className="p-3">الدار</th>
                <th className="p-3">الأحجام</th>
                <th className="p-3">يبدأ من</th>
                <th className="p-3">المخزون</th>
                <th className="p-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.slice(0, 120).map(p => {
                const discountSummary = getProductDiscountSummary(p);
                return (
                <tr key={p.id} className="hover:bg-gray-50">
                  <td className="p-3 flex items-center gap-2.5">
                    <img src={p.images[0]} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0 bg-gray-100" />
                    <span className="font-bold text-[#252a31] line-clamp-1">{p.name_ar}</span>
                  </td>
                  <td className="p-3 text-gray-500">{p.brand}</td>
                  <td className="p-3 text-gray-500">
                    {(p.size_options || []).length > 0 ? p.size_options.join(' · ') : 'سعر موحد (بدون أحجام)'}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-[#fe9931]">{p.price} ج.م</span>
                        {discountSummary.startingOriginalPrice && (
                          <span className="text-[11px] text-gray-400 line-through">{discountSummary.startingOriginalPrice}</span>
                        )}
                      </div>
                      {discountSummary.maxDiscountPct > 0 && (
                        <span className="inline-block w-fit px-1.5 py-0.5 rounded bg-amber-50 text-[#b45309] text-[10px] font-bold">
                          {discountSummary.hasPartialVariantDiscounts
                            ? `خصم حتى ${discountSummary.maxDiscountPct}%`
                            : `خصم ${discountSummary.maxDiscountPct}%`}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3 font-bold">{p.stock}</td>
                  <td className="p-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`btn-copy-ad-${p.id}`}
                        onClick={async () => {
                          const url = buildProductAdUrl({ handle: p.handle, source: 'facebook', medium: 'cpc' });
                          try { await navigator.clipboard.writeText(url); } catch {}
                          setMsg(`تم نسخ رابط إعلان فيسبوك المشفّر لعطر "${p.name_ar}" جاهزاً للـ Carousel!`);
                        }}
                        className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white text-[10px] font-bold flex items-center gap-1 transition-colors"
                        title="نسخ رابط مشفّر جاهز لإعلان فيسبوك/إنستجرام"
                      >
                        <Link2 className="w-3 h-3" /> رابط إعلان
                      </button>
                      <button type="button" onClick={() => openProductEditor(p)} className="p-1.5 rounded-lg hover:bg-gray-100" title="تعديل"><Edit3 className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => toggleProductVisibility(p.id, !p.is_active)} className="p-1.5 rounded-lg hover:bg-gray-100" title="إظهار/إخفاء">
                        {p.is_active ? <Eye className="w-3.5 h-3.5 text-green-600" /> : <EyeOff className="w-3.5 h-3.5 text-gray-400" />}
                      </button>
                      <button type="button" onClick={() => duplicateProduct(p.id)} className="p-1.5 rounded-lg hover:bg-gray-100" title="نسخ"><Copy className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => deleteProduct(p.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-red-500" title="حذف"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
