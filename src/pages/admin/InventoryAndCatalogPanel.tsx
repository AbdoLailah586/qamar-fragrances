import React, { useState, useMemo, useEffect } from 'react';
import { Sparkles, Boxes, Download, Upload, Star, Eye, EyeOff, Copy, Trash2, Edit3, Plus, Check, X, Link2, ImagePlus, FolderPlus, ArrowUp } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { neonDb } from '../../services/neonDb';
import { formatEGP } from '../../utils/arabicNumbers';
import { buildProductAdUrl } from '../../utils/adLinks';
import { uploadProductMediaFile, formatImageSize, getImageFormatLabel, type UploadedImageMeta } from '../../utils/imageUpload';
import type { Product, StoreCollection } from '../../types';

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
        <button type="button" onClick={() => setEditing({
          id: `Product_new_${Date.now()}`,
          handle: `new-perfume-${Date.now()}`,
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
          size_options: ['5ml', '10ml', '30ml', '50ml', '100ml'],
          variants: [
            { id: `var-5-${Date.now()}`, label: '5ml', price: 95 },
            { id: `var-10-${Date.now()}`, label: '10ml', price: 175 },
            { id: `var-50-${Date.now()}`, label: '50ml', price: 650 },
            { id: `var-100-${Date.now()}`, label: '100ml', price: 1200 }
          ],
          images: ['/qamar-images/626c06f2fe557fd9.webp'],
          description_ar: '',
          description_en: '',
          specs: {}
        })} className="px-4 py-2 rounded-xl bg-[#fe9931] text-white text-xs font-bold flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> إضافة عطر جديد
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
            <h3 className="font-bold text-sm">{editing.name_ar ? `تعديل: ${editing.name_ar}` : 'عطر جديد'}</h3>
            <button type="button" onClick={() => setEditing(null)}><X className="w-4 h-4 text-gray-500" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <input type="text" value={editing.name_ar} onChange={e => setEditing({ ...editing, name_ar: e.target.value, handle: editing.handle || e.target.value })} placeholder="اسم العطر" className="px-3 py-2 border rounded-xl" />
            <input type="text" value={editing.brand} onChange={e => setEditing({ ...editing, brand: e.target.value })} placeholder="الدار" className="px-3 py-2 border rounded-xl" />
            <input type="number" value={editing.stock} onChange={e => setEditing({ ...editing, stock: Number(e.target.value) })} placeholder="المخزون" className="px-3 py-2 border rounded-xl" />
            <input type="number" value={editing.cost_price ?? 0} onChange={e => setEditing({ ...editing, cost_price: Number(e.target.value) })} placeholder="التكلفة" className="px-3 py-2 border rounded-xl" />
            <select value={editing.category} onChange={e => setEditing({ ...editing, category: e.target.value, categories: [e.target.value] })} className="px-3 py-2 border rounded-xl bg-white">
              {activeCategoryList.map(c => <option key={c.id} value={c.handle}>{c.title}</option>)}
            </select>
            <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={editing.is_featured} onChange={e => setEditing({ ...editing, is_featured: e.target.checked })} className="accent-[#fe9931]" /> عرض في "عطورنا الفائقة"</label>
          </div>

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
                const meta = imageMetaByUrl[imgUrl];
                const formatLabel = meta ? getImageFormatLabel(meta.mimeType) : getImageFormatLabel(imgUrl);
                const sizeLabel = meta?.sizeBytes ? formatImageSize(meta.sizeBytes) : '';
                return (
                  <div key={`${imgUrl}-${idx}`} className="relative group border rounded-xl p-1.5 bg-[#f8f9fb] flex flex-col items-center gap-1.5">
                    <img src={imgUrl} alt="" className="w-20 h-20 rounded-lg object-cover bg-white" />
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
                  const clean = manualImageUrl.trim();
                  if (!clean) return;
                  setEditing({ ...editing, images: [clean, ...(editing.images || [])] });
                  setManualImageUrl('');
                }}
                className="px-3 py-1.5 rounded-xl border font-bold text-[#252a31] hover:border-[#fe9931]"
              >
                إضافة رابط
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-gray-600">أسعار الأحجام:</p>
            <div className="flex flex-wrap gap-2">
              {editing.variants.map((v, idx) => (
                <div key={v.id} className="flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 text-xs">
                  <span className="font-bold">{v.label}:</span>
                  <input type="number" value={v.price} onChange={e => {
                    const next = [...editing.variants];
                    next[idx] = { ...v, price: Number(e.target.value) };
                    setEditing({ ...editing, variants: next, price: Math.min(...next.map(x => x.price)) });
                  }} className="w-16 px-1.5 py-0.5 border rounded" />
                </div>
              ))}
            </div>
          </div>
          <button type="button" onClick={async () => {
            if (!editing.name_ar.trim()) {
              showStatus('أدخل اسم العطر أولاً.', 'err');
              return;
            }
            const exists = products.some(p => p.id === editing.id);
            if (exists) {
              const ok = await updateProduct(editing.id, editing);
              if (!ok) {
                showStatus('تعذر حفظ تعديلات العطر في قاعدة البيانات.', 'err');
                return;
              }
            } else {
              const res = await bulkAddProducts([editing]);
              if (!res?.inserted) {
                showStatus('تعذر إضافة العطر الجديد في قاعدة البيانات.', 'err');
                return;
              }
            }
            setEditing(null);
            await refreshCollections();
            await loadAdminCategories();
            showStatus('تم حفظ بيانات العطر بنجاح.', 'ok');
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
                <th className="p-3">العطر</th>
                <th className="p-3">الدار</th>
                <th className="p-3">الأحجام</th>
                <th className="p-3">يبدأ من</th>
                <th className="p-3">المخزون</th>
                <th className="p-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.slice(0, 120).map(p => (
                <tr key={p.id} className="hover:bg-gray-50">
                  <td className="p-3 flex items-center gap-2.5">
                    <img src={p.images[0]} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0 bg-gray-100" />
                    <span className="font-bold text-[#252a31] line-clamp-1">{p.name_ar}</span>
                  </td>
                  <td className="p-3 text-gray-500">{p.brand}</td>
                  <td className="p-3 text-gray-500">{(p.size_options || []).join(' · ')}</td>
                  <td className="p-3 font-bold text-[#fe9931]">{p.price} ج.م</td>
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
                      <button type="button" onClick={() => setEditing(p)} className="p-1.5 rounded-lg hover:bg-gray-100" title="تعديل"><Edit3 className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => toggleProductVisibility(p.id, !p.is_active)} className="p-1.5 rounded-lg hover:bg-gray-100" title="إظهار/إخفاء">
                        {p.is_active ? <Eye className="w-3.5 h-3.5 text-green-600" /> : <EyeOff className="w-3.5 h-3.5 text-gray-400" />}
                      </button>
                      <button type="button" onClick={() => duplicateProduct(p.id)} className="p-1.5 rounded-lg hover:bg-gray-100" title="نسخ"><Copy className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => deleteProduct(p.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-red-500" title="حذف"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
