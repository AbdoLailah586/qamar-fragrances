import React, { useMemo, useState, useEffect } from 'react';
import {
  Gift,
  Plus,
  Edit3,
  Trash2,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Search,
  X,
  ArrowUp,
  ArrowDown,
  Calculator,
  Sparkles,
  Tag,
  Eye,
  EyeOff,
  Power
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { BundleOffer, BundleProductScope, BundleSizeScope, CartItem } from '../../types';
import {
  evaluateBundleOffers,
  getDefaultOfferTitle,
  getOfferBadgeText,
  getOfferRuleExplanation,
  isOfferEffectivelyActive,
  normalizeBundleOffers,
  normalizeSizeToken
} from '../../utils/bundleOffers';
import { formatEGP, toArabicDigits } from '../../utils/arabicNumbers';
import { useDebounce } from '../../hooks/useDebounce';

interface OfferDraft {
  id: string;
  title: string;
  description: string;
  enabled: boolean;
  buy_quantity: number;
  free_quantity: number;
  product_scope: BundleProductScope;
  product_ids: string[];
  size_scope: BundleSizeScope;
  size_labels: string[];
  max_applications: string;
  show_banner: boolean;
  created_at?: string;
}

const KNOWN_SIZE_ORDER = ['5ml', '10ml', '15ml', '20ml', '30ml', '50ml', '55ml', '75ml', '100ml', '110ml', '125ml', '150ml', '200ml', '250ml', 'ربع تولا', 'نصف تولا', 'تولا'];

function createEmptyDraft(preset?: Partial<OfferDraft>): OfferDraft {
  const nowId = `offer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: nowId,
    title: preset?.title ?? '',
    description: preset?.description ?? '',
    enabled: preset?.enabled ?? true,
    buy_quantity: preset?.buy_quantity ?? 2,
    free_quantity: preset?.free_quantity ?? 1,
    product_scope: preset?.product_scope ?? 'all',
    product_ids: preset?.product_ids ?? [],
    size_scope: preset?.size_scope ?? 'specific',
    size_labels: preset?.size_labels ?? ['100ml'],
    max_applications: preset?.max_applications ?? '',
    show_banner: preset?.show_banner ?? true,
    created_at: new Date().toISOString()
  };
}

function offerToDraft(offer: BundleOffer): OfferDraft {
  return {
    id: offer.id,
    title: offer.title || '',
    description: offer.description || '',
    enabled: Boolean(offer.enabled),
    buy_quantity: offer.buy_quantity,
    free_quantity: offer.free_quantity,
    product_scope: offer.product_scope,
    product_ids: [...offer.product_ids],
    size_scope: offer.size_scope,
    size_labels: [...offer.size_labels],
    max_applications: offer.max_applications != null ? String(offer.max_applications) : '',
    show_banner: offer.show_banner !== false,
    created_at: offer.created_at
  };
}

function draftToOffer(draft: OfferDraft): BundleOffer {
  const buyQty = Math.max(1, Math.min(50, Math.floor(Number(draft.buy_quantity) || 2)));
  const freeQty = Math.max(1, Math.min(50, Math.floor(Number(draft.free_quantity) || 1)));
  const cleanTitle =
    draft.title.trim() ||
    getDefaultOfferTitle(buyQty, freeQty, draft.size_scope === 'specific' ? draft.size_labels : undefined);
  const parsedMax = draft.max_applications.trim() !== '' ? Number(draft.max_applications) : NaN;
  const maxApps = Number.isFinite(parsedMax) && parsedMax >= 1 ? Math.min(100, Math.floor(parsedMax)) : null;

  return {
    id: draft.id,
    title: cleanTitle,
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    enabled: draft.enabled,
    buy_quantity: buyQty,
    free_quantity: freeQty,
    product_scope: draft.product_scope,
    product_ids: draft.product_scope === 'specific' ? draft.product_ids : [],
    size_scope: draft.size_scope,
    size_labels: draft.size_scope === 'specific' ? draft.size_labels : [],
    max_applications: maxApps,
    show_banner: draft.show_banner,
    created_at: draft.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

export const OffersPanel: React.FC = () => {
  const { products, settings, saveBundleOffers, refreshSettings } = useStore();
  const offers = useMemo(() => normalizeBundleOffers(settings.bundle_offers), [settings.bundle_offers]);

  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [editingDraft, setEditingDraft] = useState<OfferDraft | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Product picker & size input inside editor
  const [productSearch, setProductSearch] = useState('');
  const debouncedProductSearch = useDebounce(productSearch, 180);
  const [customSizeInput, setCustomSizeInput] = useState('');

  // Simulator state
  const [simLines, setSimLines] = useState<Array<{ key: string; productId: string; sizeLabel: string; unitPrice: number; qty: number }>>([]);
  const [simProductPick, setSimProductPick] = useState('');
  const [simSizePick, setSimSizePick] = useState('');

  // Refresh settings fresh on mount so edits from another device/admin are visible
  useEffect(() => {
    void refreshSettings();
  }, []);

  // Close modal with Escape key
  useEffect(() => {
    if (!editingDraft) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingDraft(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingDraft]);

  const productsById = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);

  const catalogSizes = useMemo(() => {
    const byToken = new Map<string, string>();
    for (const p of products) {
      const variants = Array.isArray(p.variants) ? p.variants : [];
      const labels = variants.length > 0 ? variants.map(v => v.label) : (p.size_options || []);
      for (const raw of labels) {
        const clean = String(raw || '').trim();
        const token = normalizeSizeToken(clean);
        if (!clean || !token || clean === 'العبوة الكاملة') continue;
        if (!byToken.has(token)) byToken.set(token, clean);
      }
    }
    const orderNorm = KNOWN_SIZE_ORDER.map(s => normalizeSizeToken(s));
    return Array.from(byToken.values()).sort((a, b) => {
      const ia = orderNorm.indexOf(normalizeSizeToken(a));
      const ib = orderNorm.indexOf(normalizeSizeToken(b));
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      return a.localeCompare(b, 'ar');
    });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = debouncedProductSearch.trim().toLowerCase();
    return products
      .filter(p => {
        if (!q) return true;
        return `${p.name_ar} ${p.name_en} ${p.brand} ${p.sku || ''} ${p.category}`.toLowerCase().includes(q);
      })
      .slice(0, 120);
  }, [products, debouncedProductSearch]);

  const persistOffers = async (nextOffers: BundleOffer[], successMsg: string) => {
    setSaving(true);
    setBanner(null);
    try {
      await saveBundleOffers(nextOffers);
      setBanner({ ok: true, text: successMsg });
      return true;
    } catch (err: any) {
      setBanner({ ok: false, text: err?.message || 'تعذر حفظ العروض في قاعدة البيانات.' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (offerId: string) => {
    const target = offers.find(o => o.id === offerId);
    if (!target) return;
    const nextEnabled = !target.enabled;
    const nextList = offers.map(o =>
      o.id === offerId ? { ...o, enabled: nextEnabled, updated_at: new Date().toISOString() } : o
    );
    await persistOffers(
      nextList,
      nextEnabled ? `تم تفعيل العرض "${target.title}" بنجاح.` : `تم إيقاف العرض "${target.title}" بنجاح.`
    );
  };

  const handleToggleBanner = async (offerId: string) => {
    const target = offers.find(o => o.id === offerId);
    if (!target) return;
    const nextShow = !(target.show_banner !== false);
    const nextList = offers.map(o =>
      o.id === offerId ? { ...o, show_banner: nextShow, updated_at: new Date().toISOString() } : o
    );
    await persistOffers(
      nextList,
      nextShow ? 'تم إظهار بانر العرض في واجهة المتجر.' : 'تم إخفاء بانر العرض من الواجهة (العرض ما زال يُطبَّق في السلة).'
    );
  };

  const handleMovePriority = async (index: number, direction: -1 | 1) => {
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= offers.length) return;
    const nextList = [...offers];
    const [moved] = nextList.splice(index, 1);
    nextList.splice(swapIdx, 0, moved);
    await persistOffers(nextList, 'تم تحديث أولوية تطبيق العروض بنجاح.');
  };

  const handleDuplicate = async (offer: BundleOffer) => {
    const copy: BundleOffer = {
      ...offer,
      id: `offer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${offer.title} (نسخة)`,
      enabled: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    await persistOffers([copy, ...offers], 'تم نسخ العرض بنجاح (معطّل مؤقتاً لتراجعه قبل التفعيل).');
  };

  const handleDelete = async (offerId: string) => {
    const nextList = offers.filter(o => o.id !== offerId);
    const ok = await persistOffers(nextList, 'تم حذف العرض بنجاح.');
    if (ok) setConfirmDeleteId(null);
  };

  const openNewOfferModal = (preset?: Partial<OfferDraft>) => {
    setIsNewDraft(true);
    setProductSearch('');
    setCustomSizeInput('');
    setEditingDraft(createEmptyDraft(preset));
  };

  const openEditOfferModal = (offer: BundleOffer) => {
    setIsNewDraft(false);
    setProductSearch('');
    setCustomSizeInput('');
    setEditingDraft(offerToDraft(offer));
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDraft) return;
    if (editingDraft.product_scope === 'specific' && editingDraft.product_ids.length === 0) {
      setBanner({ ok: false, text: 'اختر صنفاً واحداً على الأقل، أو غيّر الاختيار إلى "كل الأصناف".' });
      return;
    }
    if (editingDraft.size_scope === 'specific' && editingDraft.size_labels.length === 0) {
      setBanner({ ok: false, text: 'اختر حجماً واحداً على الأقل، أو غيّر الاختيار إلى "كل الأحجام".' });
      return;
    }
    const compiled = draftToOffer(editingDraft);
    const nextList = isNewDraft
      ? [compiled, ...offers]
      : offers.map(o => (o.id === compiled.id ? compiled : o));
    const ok = await persistOffers(nextList, isNewDraft ? 'تم إنشاء العرض وحفظه بنجاح!' : 'تم تحديث العرض بنجاح!');
    if (ok) setEditingDraft(null);
  };

  const toggleDraftProduct = (productId: string) => {
    setEditingDraft(prev => {
      if (!prev) return prev;
      const exists = prev.product_ids.includes(productId);
      return {
        ...prev,
        product_ids: exists
          ? prev.product_ids.filter(id => id !== productId)
          : [...prev.product_ids, productId]
      };
    });
  };

  const toggleDraftSize = (label: string) => {
    const token = normalizeSizeToken(label);
    if (!token) return;
    setEditingDraft(prev => {
      if (!prev) return prev;
      const exists = prev.size_labels.some(s => normalizeSizeToken(s) === token);
      return {
        ...prev,
        size_labels: exists
          ? prev.size_labels.filter(s => normalizeSizeToken(s) !== token)
          : [...prev.size_labels, label]
      };
    });
  };

  const handleAddCustomSize = () => {
    const clean = customSizeInput.trim();
    if (!clean || !editingDraft) return;
    const token = normalizeSizeToken(clean);
    if (!token) return;
    if (!editingDraft.size_labels.some(s => normalizeSizeToken(s) === token)) {
      setEditingDraft({ ...editingDraft, size_labels: [...editingDraft.size_labels, clean] });
    }
    setCustomSizeInput('');
  };

  // Simulator helpers
  const activeCount = offers.filter(isOfferEffectivelyActive).length;
  const coversAllProducts = offers.some(o => isOfferEffectivelyActive(o) && o.product_scope === 'all');

  const simCartItems: CartItem[] = useMemo(() => {
    return simLines
      .map(line => {
        const prod = productsById.get(line.productId) || {
          id: line.productId,
          handle: line.productId,
          name_ar: line.productId === 'sim-a' ? 'عطر تجريبي (أ)' : line.productId === 'sim-b' ? 'عطر تجريبي (ب)' : 'عطر تجريبي (ج)',
          name_en: '',
          category: '',
          categories: [],
          brand: 'Qamar Fragrances',
          price: line.unitPrice,
          stock: 10,
          in_stock: true,
          is_active: true,
          is_featured: false,
          shop_order: 0,
          size_options: [line.sizeLabel],
          variants: [],
          images: [],
          description_ar: '',
          description_en: '',
          specs: {}
        };
        return {
          product: prod,
          quantity: line.qty,
          selectedSize: line.sizeLabel,
          unitPrice: line.unitPrice
        };
      });
  }, [simLines, productsById]);

  const simGross = simCartItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const simOffersToTest = useMemo(() => {
    if (editingDraft) return [draftToOffer(editingDraft)];
    return offers;
  }, [editingDraft, offers]);
  const simEval = useMemo(() => evaluateBundleOffers(simCartItems, simOffersToTest), [simCartItems, simOffersToTest]);
  const simNet = Math.max(0, Math.round((simGross - simEval.totalDiscount) * 100) / 100);

  const loadSample100mlTest = () => {
    const matching100 = products
      .filter(p => (p.variants || []).some(v => normalizeSizeToken(v.label) === '100ml'))
      .slice(0, 3);
    if (matching100.length >= 2) {
      const sample = matching100.map((p, idx) => {
        const v100 = (p.variants || []).find(v => normalizeSizeToken(v.label) === '100ml')!;
        return {
          key: `sim-${Date.now()}-${idx}`,
          productId: p.id,
          sizeLabel: v100.label,
          unitPrice: Number(v100.price || p.price || 900),
          qty: matching100.length === 2 && idx === 0 ? 2 : 1
        };
      });
      setSimLines(sample);
      return;
    }
    setSimLines([
      { key: 'sim-1', productId: 'sim-a', sizeLabel: '100ml', unitPrice: 1200, qty: 1 },
      { key: 'sim-2', productId: 'sim-b', sizeLabel: '100ml', unitPrice: 950, qty: 1 },
      { key: 'sim-3', productId: 'sim-c', sizeLabel: '100ml', unitPrice: 750, qty: 1 }
    ]);
  };

  const addSimProduct = () => {
    const prod = productsById.get(simProductPick);
    if (!prod) return;
    const matchedVar =
      (prod.variants || []).find(v => v.label === simSizePick) ||
      prod.variants?.[0] ||
      null;
    const sizeLabel = matchedVar?.label || simSizePick || prod.size_options?.[0] || '';
    const unitPrice = Number(matchedVar?.price ?? prod.price ?? 0);
    if (unitPrice <= 0) return;
    setSimLines(prev => [
      ...prev,
      { key: `sim-${Date.now()}-${Math.random()}`, productId: prod.id, sizeLabel, unitPrice, qty: 1 }
    ]);
  };

  const draftPreviewOffer = editingDraft ? draftToOffer(editingDraft) : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl md:text-2xl font-extrabold text-[#252a31] flex items-center gap-2">
            <Gift className="w-6 h-6 text-[#fe9931]" />
            <span>العروض والباقات (اشترِ X واحصل على Y هدية)</span>
          </h1>
          <p className="text-xs md:text-sm text-gray-500 max-w-2xl">
            اعمل عروض مثل <strong>اشترِ 2 واحصل على 1 هدية</strong> على حجم معين (مثلاً 100ml) أو صنف محدد أو كل المتجر. الأقل سعراً تتحسب مجاناً تلقائياً في السلة والدفع والخادم.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="btn-quick-offer-2plus1-100ml"
            onClick={() =>
              openNewOfferModal({
                title: 'عرض اشترِ 2 واحصل على 1 هدية (100ml)',
                description: 'خذ أي 3 زجاجات حجم 100ml وحاسب على أغلى 2 فقط — الأقل سعراً مجاناً تلقائياً عند الدفع!',
                enabled: true,
                buy_quantity: 2,
                free_quantity: 1,
                product_scope: 'all',
                product_ids: [],
                size_scope: 'specific',
                size_labels: ['100ml'],
                show_banner: true
              })
            }
            className="px-4 py-2.5 rounded-full border border-[#fe9931] bg-amber-50 hover:bg-amber-100 text-[#b45309] text-xs font-extrabold inline-flex items-center gap-1.5 transition"
          >
            <Sparkles className="w-4 h-4" />
            <span>قالب جاهز: 2 + 1 هدية (100ml)</span>
          </button>
          <button
            type="button"
            data-testid="btn-new-bundle-offer"
            onClick={() => openNewOfferModal()}
            className="px-5 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            <span>إنشاء عرض جديد</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            banner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{banner.text}</span>
          </span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-gray-200 rounded-2xl p-4">
          <p className="text-xs font-bold text-gray-500">إجمالي العروض المسجلة</p>
          <p className="text-2xl font-extrabold text-[#252a31] mt-1">{toArabicDigits(offers.length)}</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-2xl p-4">
          <p className="text-xs font-bold text-gray-500">العروض المفعّلة الآن</p>
          <p className={`text-2xl font-extrabold mt-1 ${activeCount > 0 ? 'text-emerald-600' : 'text-gray-400'}`}>
            {toArabicDigits(activeCount)}
          </p>
        </div>
        <div className="bg-white border border-gray-200 rounded-2xl p-4">
          <p className="text-xs font-bold text-gray-500">نطاق التطبيق النشط</p>
          <p className="text-sm font-extrabold text-[#b45309] mt-2">
            {activeCount === 0
              ? 'لا يوجد عرض مفعّل حالياً'
              : coversAllProducts
                ? 'يشمل كل أصناف المتجر'
                : 'مخصص لأصناف محددة فقط'}
          </p>
        </div>
      </div>

      {/* Offers List */}
      {offers.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-3xl p-10 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#fe9931]/10 text-[#fe9931] flex items-center justify-center mx-auto">
            <Gift className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-extrabold text-[#252a31]">لا توجد عروض مضافة حتى الآن</h2>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              اضغط على القالب الجاهز لتفعيل عرض <strong>اشترِ 2 واحصل على 1 هدية على حجم 100ml</strong>، أو أنشئ عرضاً مخصصاً بالأصناف والأحجام التي تريدها.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              openNewOfferModal({
                title: 'عرض اشترِ 2 واحصل على 1 هدية (100ml)',
                description: 'خذ أي 3 زجاجات حجم 100ml وحاسب على أغلى 2 فقط — الأقل سعراً مجاناً!',
                enabled: true,
                buy_quantity: 2,
                free_quantity: 1,
                product_scope: 'all',
                product_ids: [],
                size_scope: 'specific',
                size_labels: ['100ml'],
                show_banner: true
              })
            }
            className="px-6 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white text-xs font-extrabold"
          >
            ابدأ بقالب 2 + 1 مجاناً (100ml)
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {offers.map((offer, idx) => {
            const effectivelyActive = isOfferEffectivelyActive(offer);
            const hasIncompleteScope =
              offer.enabled &&
              ((offer.product_scope === 'specific' && offer.product_ids.length === 0) ||
                (offer.size_scope === 'specific' && offer.size_labels.length === 0));
            const previewProductNames =
              offer.product_scope === 'specific'
                ? offer.product_ids
                    .slice(0, 4)
                    .map(id => productsById.get(id)?.name_ar || id)
                : [];

            return (
              <div
                key={offer.id}
                data-testid={`offer-card-${offer.id}`}
                className={`bg-white rounded-2xl border p-5 transition space-y-3 ${
                  effectivelyActive
                    ? 'border-emerald-200 shadow-[0_2px_12px_rgba(16,185,129,0.08)]'
                    : 'border-gray-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                          effectivelyActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        {effectivelyActive ? '● مفعّل بالمتجر' : '○ معطّل'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-[#fe9931]/30 text-[#b45309] text-[11px] font-bold">
                        {getOfferBadgeText(offer)}
                      </span>
                      {offer.max_applications && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                          حد أقصى {toArabicDigits(offer.max_applications)} مرة/طلب
                        </span>
                      )}
                      {offer.show_banner === false && (
                        <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[10px] font-bold inline-flex items-center gap-1">
                          <EyeOff className="w-3 h-3" /> بدون بانر
                        </span>
                      )}
                    </div>

                    <h3 className="text-base font-extrabold text-[#252a31]">{offer.title}</h3>
                    <p className="text-xs text-gray-600">{getOfferRuleExplanation(offer)}</p>
                    {offer.description && (
                      <p className="text-[11px] text-gray-400">رسالة المتجر: {offer.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                      <span className="px-2.5 py-1 rounded-xl bg-gray-50 border border-gray-200 font-bold text-[#4f4335] inline-flex items-center gap-1">
                        <Tag className="w-3 h-3 text-[#fe9931]" />
                        {offer.product_scope === 'all'
                          ? 'الأصناف: كل الأصناف'
                          : `الأصناف: ${toArabicDigits(offer.product_ids.length)} صنف محدد`}
                      </span>
                      <span className="px-2.5 py-1 rounded-xl bg-gray-50 border border-gray-200 font-bold text-[#4f4335]">
                        {offer.size_scope === 'all'
                          ? 'الأحجام: كل الأحجام'
                          : `الأحجام: ${offer.size_labels.join('، ')}`}
                      </span>
                    </div>

                    {previewProductNames.length > 0 && (
                      <p className="text-[11px] text-gray-500">
                        أصناف العرض: {previewProductNames.join(' · ')}
                        {offer.product_ids.length > previewProductNames.length
                          ? ` و${toArabicDigits(offer.product_ids.length - previewProductNames.length)} آخرين`
                          : ''}
                      </p>
                    )}

                    {hasIncompleteScope && (
                      <p className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>لن يُطبَّق العرض حتى يتم تحديد الأصناف أو الأحجام المطلوبة.</span>
                      </p>
                    )}
                  </div>

                  {/* Big clear Enable / Disable Toggle Switch */}
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={offer.enabled}
                      data-testid={`toggle-offer-${offer.id}`}
                      disabled={saving}
                      onClick={() => handleToggleEnabled(offer.id)}
                      className={`px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-2 transition border disabled:opacity-60 ${
                        offer.enabled
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-sm'
                          : 'bg-white hover:bg-gray-50 text-gray-600 border-gray-300'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{offer.enabled ? 'مفعّل (اضغط للإيقاف)' : 'معطّل (اضغط للتفعيل)'}</span>
                    </button>

                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {offers.length > 1 && (
                        <>
                          <button
                            type="button"
                            disabled={saving || idx === 0}
                            onClick={() => handleMovePriority(idx, -1)}
                            title="تقديم الأولوية"
                            className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:text-[#252a31] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={saving || idx === offers.length - 1}
                            onClick={() => handleMovePriority(idx, 1)}
                            title="تأخير الأولوية"
                            className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:text-[#252a31] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleToggleBanner(offer.id)}
                        title={offer.show_banner !== false ? 'إخفاء بانر العرض من الواجهة' : 'إظهار بانر العرض بالواجهة'}
                        className="p-2 rounded-xl border border-gray-200 text-gray-600 hover:border-[#fe9931] hover:text-[#b45309]"
                      >
                        {offer.show_banner !== false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditOfferModal(offer)}
                        className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-[#252a31] hover:border-[#fe9931] inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>تعديل</span>
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleDuplicate(offer)}
                        className="p-2 rounded-xl border border-gray-200 text-gray-600 hover:border-[#fe9931]"
                        title="نسخ العرض"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === offer.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleDelete(offer.id)}
                            className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold"
                          >
                            تأكيد الحذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded-xl border text-xs"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(offer.id)}
                          className="p-2 rounded-xl border border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-200"
                          title="حذف العرض"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Simulator */}
      <section className="bg-white border border-gray-200 rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#252a31] flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[#fe9931]" />
              <span>حاسبة تجربة العرض مباشرة</span>
            </h2>
            <p className="text-[11px] text-gray-500">جرّب سلة افتراضية وشوف النظام هيحسب أي زجاجة مجاناً وكام هيدفع العميل بالظبط.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={loadSample100mlTest}
              className="px-3.5 py-1.5 rounded-full bg-amber-50 border border-[#fe9931]/40 text-[#b45309] text-xs font-bold hover:bg-amber-100"
            >
              جرّب مثال 3 زجاجات 100ml
            </button>
            {simLines.length > 0 && (
              <button
                type="button"
                onClick={() => setSimLines([])}
                className="px-3 py-1.5 rounded-full border border-gray-200 text-xs font-bold text-gray-500"
              >
                مسح التجربة
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold text-gray-600 flex-1 min-w-[200px]">
            اختر صنفاً للتجربة
            <select
              value={simProductPick}
              onChange={e => {
                const pid = e.target.value;
                setSimProductPick(pid);
                const p = productsById.get(pid);
                setSimSizePick(p?.variants?.[0]?.label || p?.size_options?.[0] || '');
              }}
              className="mt-1 w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs"
            >
              <option value="">-- اختر عطر --</option>
              {products.slice(0, 200).map(p => (
                <option key={p.id} value={p.id}>
                  {p.name_ar} ({formatEGP(p.price, false)})
                </option>
              ))}
            </select>
          </label>

          {simProductPick && (productsById.get(simProductPick)?.variants?.length || 0) > 0 && (
            <label className="text-xs font-bold text-gray-600 min-w-[130px]">
              الحجم
              <select
                value={simSizePick}
                onChange={e => setSimSizePick(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs"
              >
                {(productsById.get(simProductPick)?.variants || []).map(v => (
                  <option key={v.id} value={v.label}>
                    {v.label} — {formatEGP(v.price, false)}
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            disabled={!simProductPick}
            onClick={addSimProduct}
            className="px-4 py-2 rounded-xl bg-[#252a31] text-white text-xs font-bold disabled:opacity-40"
          >
            + إضافة للسلة التجريبية
          </button>
        </div>

        {simLines.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2">
            <div className="lg:col-span-7 border border-gray-100 rounded-2xl divide-y divide-gray-100 text-xs">
              {simLines.map((line, i) => {
                const prodName =
                  productsById.get(line.productId)?.name_ar ||
                  (line.productId === 'sim-a' ? 'عطر تجريبي (أ)' : line.productId === 'sim-b' ? 'عطر تجريبي (ب)' : 'عطر تجريبي (ج)');
                const freeQty = simEval.freeUnitCountByLine[`${line.productId}::${line.sizeLabel}`] || 0;
                return (
                  <div key={line.key} className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[#252a31] truncate">
                        {prodName} {line.sizeLabel ? `(${line.sizeLabel})` : ''}
                      </p>
                      <p className="text-[11px] text-gray-500">
                        سعر القطعة: {formatEGP(line.unitPrice)} × {line.qty}
                        {freeQty > 0 && (
                          <span className="mr-2 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                            منها {freeQty} مجاناً 🎁
                          </span>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSimLines(prev => prev.filter((_, idx) => idx !== i))}
                      className="text-gray-400 hover:text-red-500 p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="lg:col-span-5 bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-gray-600">المجموع قبل العرض</span>
                <span className="font-bold">{formatEGP(simGross)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>خصم العروض ({simEval.appliedOffers.length > 0 ? 'مُطبَّق' : 'غير مستوفٍ'})</span>
                <span>-{formatEGP(simEval.totalDiscount)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t text-sm font-extrabold text-[#252a31]">
                <span>يدفع العميل (قبل الشحن)</span>
                <span className="text-[#fe9931]">{formatEGP(simNet)}</span>
              </div>
              {simEval.appliedOffers.length > 0 && (
                <div className="pt-1 space-y-1 text-[11px] text-emerald-800">
                  {simEval.appliedOffers.map(ao => (
                    <p key={ao.offer_id}>
                      ✓ {ao.title}: خصم {formatEGP(ao.discount_amount)} ({ao.free_units_count} قطعة مجاناً)
                    </p>
                  ))}
                </div>
              )}
              {simEval.appliedOffers.length === 0 && simEval.progress[0] && (
                <p className="text-[11px] text-amber-700 pt-1">
                  أضف {toArabicDigits(simEval.progress[0].missingUnits)} قطعة إضافية مطابقة لتفعيل "{simEval.progress[0].offer.title}".
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Create / Edit Modal */}
      {editingDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isNewDraft ? 'إنشاء عرض جديد' : 'تعديل العرض'}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={() => !saving && setEditingDraft(null)}
        >
          <form
            onSubmit={handleSaveDraft}
            onClick={e => e.stopPropagation()}
            dir="rtl"
            className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-gray-200 overflow-hidden my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 border-b bg-gray-50 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 font-extrabold text-base text-[#252a31]">
                <Gift className="w-5 h-5 text-[#fe9931]" />
                <span>{isNewDraft ? 'إنشاء عرض جديد' : 'تعديل العرض'}</span>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditingDraft(null)}
                className="w-8 h-8 rounded-full bg-white border border-gray-200 flex items-center justify-center text-gray-500 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1 text-xs">
              {/* Toggle Enable & Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={editingDraft.enabled}
                  onClick={() => setEditingDraft({ ...editingDraft, enabled: !editingDraft.enabled })}
                  className={`p-3.5 rounded-2xl border text-right flex items-center justify-between gap-3 transition ${
                    editingDraft.enabled
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-gray-50 border-gray-200 text-gray-600'
                  }`}
                >
                  <div>
                    <p className="font-extrabold">تفعيل العرض الآن</p>
                    <p className="text-[11px] opacity-80">{editingDraft.enabled ? 'العرض شغال حالياً للعملاء' : 'العرض متوقف ولن يُخصم'}</p>
                  </div>
                  <span
                    className={`w-11 h-6 rounded-full p-0.5 transition flex items-center ${
                      editingDraft.enabled ? 'bg-emerald-600 justify-start' : 'bg-gray-300 justify-end'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={editingDraft.show_banner}
                  onClick={() => setEditingDraft({ ...editingDraft, show_banner: !editingDraft.show_banner })}
                  className={`p-3.5 rounded-2xl border text-right flex items-center justify-between gap-3 transition ${
                    editingDraft.show_banner
                      ? 'bg-amber-50 border-[#fe9931]/50 text-[#252a31]'
                      : 'bg-gray-50 border-gray-200 text-gray-600'
                  }`}
                >
                  <div>
                    <p className="font-extrabold">إظهار بانر بالمتجر</p>
                    <p className="text-[11px] opacity-80">شريط ترويجي أنيق في الرئيسية والمتجر</p>
                  </div>
                  <span
                    className={`w-11 h-6 rounded-full p-0.5 transition flex items-center ${
                      editingDraft.show_banner ? 'bg-[#fe9931] justify-start' : 'bg-gray-300 justify-end'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                  </span>
                </button>
              </div>

              {/* Title & Description */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1 font-bold text-[#252a31]">
                  <span>اسم العرض (اختياري — يتولد تلقائياً)</span>
                  <input
                    type="text"
                    value={editingDraft.title}
                    onChange={e => setEditingDraft({ ...editingDraft, title: e.target.value })}
                    placeholder={getDefaultOfferTitle(
                      editingDraft.buy_quantity,
                      editingDraft.free_quantity,
                      editingDraft.size_scope === 'specific' ? editingDraft.size_labels : undefined
                    )}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 font-normal focus:outline-none focus:border-[#fe9931]"
                  />
                </label>

                <label className="space-y-1 font-bold text-[#252a31]">
                  <span>وصف قصير للعملاء (اختياري)</span>
                  <input
                    type="text"
                    value={editingDraft.description}
                    onChange={e => setEditingDraft({ ...editingDraft, description: e.target.value })}
                    placeholder="مثال: خد أي 3 زجاجات 100ml وحاسب على أغلى 2 فقط"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 font-normal focus:outline-none focus:border-[#fe9931]"
                  />
                </label>
              </div>

              {/* Quantities Rule */}
              <div className="bg-amber-50/50 border border-[#fe9931]/25 rounded-2xl p-4 space-y-3">
                <p className="font-extrabold text-[#252a31]">قاعدة العرض (اشترِ كام وخد كام هدية؟)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1 font-bold">
                    <span>عدد القطع المدفوعة (اشترِ)</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={editingDraft.buy_quantity}
                      onChange={e => setEditingDraft({ ...editingDraft, buy_quantity: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-bold"
                    />
                  </label>
                  <label className="space-y-1 font-bold">
                    <span>عدد القطع المجانية (هدية)</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={editingDraft.free_quantity}
                      onChange={e => setEditingDraft({ ...editingDraft, free_quantity: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-bold"
                    />
                  </label>
                  <label className="space-y-1 font-bold">
                    <span>حد أقصى للتكرار بالطلب (اختياري)</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={editingDraft.max_applications}
                      onChange={e => setEditingDraft({ ...editingDraft, max_applications: e.target.value })}
                      placeholder="فارغ = بلا حدود (مضاعفات)"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-normal"
                    />
                  </label>
                </div>
                {draftPreviewOffer && (
                  <p className="text-[11px] font-bold text-[#92400e] bg-white/80 rounded-xl px-3 py-2 border border-amber-200">
                    📌 ملخص القاعدة: {getOfferRuleExplanation(draftPreviewOffer)}
                  </p>
                )}
              </div>

              {/* Size Scope */}
              <div className="space-y-3 border border-gray-200 rounded-2xl p-4">
                <p className="font-extrabold text-[#252a31]">الأحجام المشمولة بالعرض</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditingDraft({ ...editingDraft, size_scope: 'all' })}
                    className={`p-3 rounded-xl border text-right font-bold transition ${
                      editingDraft.size_scope === 'all'
                        ? 'border-[#fe9931] bg-[#fe9931]/10 text-[#252a31]'
                        : 'border-gray-200 text-gray-600'
                    }`}
                  >
                    كل الأحجام
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingDraft({ ...editingDraft, size_scope: 'specific' })}
                    className={`p-3 rounded-xl border text-right font-bold transition ${
                      editingDraft.size_scope === 'specific'
                        ? 'border-[#fe9931] bg-[#fe9931]/10 text-[#252a31]'
                        : 'border-gray-200 text-gray-600'
                    }`}
                  >
                    أحجام معينة بس (مثلاً 100ml)
                  </button>
                </div>

                {editingDraft.size_scope === 'specific' && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap gap-2">
                      {Array.from(new Set([...catalogSizes, ...editingDraft.size_labels])).map(label => {
                        const token = normalizeSizeToken(label);
                        const selected = editingDraft.size_labels.some(s => normalizeSizeToken(s) === token);
                        return (
                          <button
                            key={token || label}
                            type="button"
                            onClick={() => toggleDraftSize(label)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${
                              selected
                                ? 'bg-[#fe9931] text-white border-[#fe9931] shadow-xs'
                                : 'bg-gray-50 text-[#252a31] border-gray-200 hover:border-[#fe9931]'
                            }`}
                          >
                            {selected ? '✓ ' : ''}{label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customSizeInput}
                        onChange={e => setCustomSizeInput(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomSize();
                          }
                        }}
                        placeholder="إضافة حجم آخر يدوياً (مثلاً 100ml أو 50ml)"
                        className="flex-1 px-3 py-2 rounded-xl border border-gray-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomSize}
                        className="px-4 py-2 rounded-xl bg-[#252a31] text-white text-xs font-bold"
                      >
                        إضافة
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      اختيار <strong dir="ltr">100ml</strong> يطابق تلقائياً <span dir="ltr">100 ml</span> و<strong>100 مل</strong> و<strong>100 مللي</strong>.
                    </p>
                  </div>
                )}
              </div>

              {/* Product Scope */}
              <div className="space-y-3 border border-gray-200 rounded-2xl p-4">
                <p className="font-extrabold text-[#252a31]">الأصناف المشمولة بالعرض</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditingDraft({ ...editingDraft, product_scope: 'all' })}
                    className={`p-3 rounded-xl border text-right font-bold transition ${
                      editingDraft.product_scope === 'all'
                        ? 'border-[#fe9931] bg-[#fe9931]/10 text-[#252a31]'
                        : 'border-gray-200 text-gray-600'
                    }`}
                  >
                    كل الأصناف
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingDraft({ ...editingDraft, product_scope: 'specific' })}
                    className={`p-3 rounded-xl border text-right font-bold transition ${
                      editingDraft.product_scope === 'specific'
                        ? 'border-[#fe9931] bg-[#fe9931]/10 text-[#252a31]'
                        : 'border-gray-200 text-gray-600'
                    }`}
                  >
                    صنف أو أصناف معينة بس
                  </button>
                </div>

                {editingDraft.product_scope === 'specific' && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={productSearch}
                          onChange={e => setProductSearch(e.target.value)}
                          placeholder="ابحث باسم العطر أو البراند..."
                          className="w-full pr-9 pl-3 py-2 rounded-xl border border-gray-200 text-xs focus:outline-none focus:border-[#fe9931]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const visibleIds = filteredProducts.map(p => p.id);
                          setEditingDraft({
                            ...editingDraft,
                            product_ids: Array.from(new Set([...editingDraft.product_ids, ...visibleIds]))
                          });
                        }}
                        className="px-3 py-2 rounded-xl border border-gray-200 text-[11px] font-bold hover:border-[#fe9931]"
                      >
                        تحديد الظاهر
                      </button>
                      {editingDraft.product_ids.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setEditingDraft({ ...editingDraft, product_ids: [] })}
                          className="px-3 py-2 rounded-xl border border-red-200 text-red-600 text-[11px] font-bold"
                        >
                          مسح الكل ({toArabicDigits(editingDraft.product_ids.length)})
                        </button>
                      )}
                    </div>

                    {editingDraft.product_ids.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 bg-amber-50/40 rounded-xl border border-amber-100">
                        {editingDraft.product_ids.map(pid => (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => toggleDraftProduct(pid)}
                            className="px-2.5 py-1 rounded-full bg-white border border-[#fe9931]/40 text-[#252a31] text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <span>{productsById.get(pid)?.name_ar || pid}</span>
                            <X className="w-3 h-3 text-gray-400" />
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="max-h-60 overflow-y-auto border border-gray-200 rounded-2xl divide-y divide-gray-100">
                      {filteredProducts.length === 0 ? (
                        <p className="p-4 text-center text-gray-400">لا توجد منتجات مطابقة للبحث.</p>
                      ) : (
                        filteredProducts.map(prod => {
                          const checked = editingDraft.product_ids.includes(prod.id);
                          return (
                            <label
                              key={prod.id}
                              className={`p-2.5 flex items-center gap-3 cursor-pointer transition ${
                                checked ? 'bg-amber-50/60' : 'hover:bg-gray-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDraftProduct(prod.id)}
                                className="w-4 h-4 accent-[#fe9931] rounded"
                              />
                              <img
                                src={prod.images?.[0] || '/qamar-images/626c06f2fe557fd9.webp'}
                                alt=""
                                className="w-9 h-9 rounded-lg object-cover border border-gray-100 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="font-bold text-[#252a31] truncate">{prod.name_ar}</p>
                                <p className="text-[11px] text-gray-500 truncate">
                                  {prod.brand}
                                  {prod.size_options?.length ? ` · الأحجام: ${prod.size_options.join('، ')}` : ''}
                                </p>
                              </div>
                              <span className="font-bold text-[#b45309] shrink-0">{formatEGP(prod.price, false)}</span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t bg-gray-50 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditingDraft(null)}
                className="px-5 py-2.5 rounded-full border border-gray-300 text-xs font-bold text-[#252a31] bg-white"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                data-testid="btn-save-bundle-offer"
                className="px-6 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white text-xs font-extrabold disabled:opacity-60"
              >
                {saving ? 'جاري الحفظ...' : isNewDraft ? 'حفظ العرض' : 'حفظ التعديلات'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
