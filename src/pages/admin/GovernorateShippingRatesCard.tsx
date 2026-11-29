import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, MapPin, RotateCcw, Save, Search, Truck } from 'lucide-react';
import { egyptianGovernorates, normalizeGovernorateShippingRates } from '../../data/governorates';
import type { GovernorateShippingRatesMap, StoreSettings } from '../../types';

interface GovernorateShippingRatesCardProps {
  settings: StoreSettings;
  onFormRatesChange?: (nextRates: GovernorateShippingRatesMap) => void;
  onSaveRates: (nextRates: GovernorateShippingRatesMap) => Promise<void>;
}

interface DraftRateRow {
  shipping_fee: string;
  eta_days: string;
}

function normalizeSearchArabic(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .trim();
}

function buildInitialDrafts(rates?: GovernorateShippingRatesMap): Record<string, DraftRateRow> {
  const normalized = normalizeGovernorateShippingRates(rates);
  const out: Record<string, DraftRateRow> = {};
  for (const gov of egyptianGovernorates) {
    const custom = normalized[gov.name_ar];
    out[gov.name_ar] = {
      shipping_fee: String(custom ? custom.shipping_fee : gov.shipping_fee),
      eta_days: String(custom?.eta_days || gov.eta_days),
    };
  }
  return out;
}

function extractOverridesFromDrafts(
  drafts: Record<string, DraftRateRow>
): { valid: boolean; overrides: GovernorateShippingRatesMap; invalidGov?: string } {
  const overrides: GovernorateShippingRatesMap = {};
  for (const gov of egyptianGovernorates) {
    const row = drafts[gov.name_ar];
    if (!row) continue;
    const rawStr = row.shipping_fee.trim();
    if (rawStr === '') {
      return { valid: false, overrides: {}, invalidGov: gov.name_ar };
    }
    const feeNum = Number(rawStr);
    if (!Number.isFinite(feeNum) || feeNum < 0 || feeNum > 100000) {
      return { valid: false, overrides: {}, invalidGov: gov.name_ar };
    }
    const cleanFee = Math.round(feeNum * 100) / 100;
    const cleanEta = row.eta_days.trim().slice(0, 40) || gov.eta_days;
    if (cleanFee !== gov.shipping_fee || cleanEta !== gov.eta_days) {
      overrides[gov.name_ar] =
        cleanEta !== gov.eta_days
          ? { shipping_fee: cleanFee, eta_days: cleanEta }
          : { shipping_fee: cleanFee };
    }
  }
  return { valid: true, overrides };
}

export const GovernorateShippingRatesCard: React.FC<GovernorateShippingRatesCardProps> = ({
  settings,
  onFormRatesChange,
  onSaveRates,
}) => {
  const [drafts, setDrafts] = useState<Record<string, DraftRateRow>>(() =>
    buildInitialDrafts(settings.governorate_shipping_rates)
  );
  const [search, setSearch] = useState('');
  const [onlyCustomized, setOnlyCustomized] = useState(false);
  const [bulkFeeInput, setBulkFeeInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const savedSignature = useMemo(
    () => JSON.stringify(normalizeGovernorateShippingRates(settings.governorate_shipping_rates)),
    [settings.governorate_shipping_rates]
  );

  useEffect(() => {
    setDrafts(buildInitialDrafts(settings.governorate_shipping_rates));
    setDirty(false);
  }, [savedSignature]);

  const customizedCount = useMemo(() => {
    const parsed = extractOverridesFromDrafts(drafts);
    return parsed.valid ? Object.keys(parsed.overrides).length : 0;
  }, [drafts]);

  const filteredGovernorates = useMemo(() => {
    const q = normalizeSearchArabic(search);
    return egyptianGovernorates.filter(gov => {
      if (onlyCustomized) {
        const row = drafts[gov.name_ar];
        const isCustom =
          row &&
          (Number(row.shipping_fee) !== gov.shipping_fee ||
            (row.eta_days.trim() || gov.eta_days) !== gov.eta_days);
        if (!isCustom) return false;
      }
      if (!q) return true;
      return (
        normalizeSearchArabic(gov.name_ar).includes(q) ||
        gov.name_en.toLowerCase().includes(q)
      );
    });
  }, [search, onlyCustomized, drafts]);

  const applyDraftsUpdate = (next: Record<string, DraftRateRow>) => {
    setDrafts(next);
    setDirty(true);
    setBanner(null);
    const parsed = extractOverridesFromDrafts(next);
    if (parsed.valid && onFormRatesChange) {
      onFormRatesChange(parsed.overrides);
    }
  };

  const handleFeeChange = (govName: string, value: string) => {
    applyDraftsUpdate({
      ...drafts,
      [govName]: { ...drafts[govName], shipping_fee: value },
    });
  };

  const handleEtaChange = (govName: string, value: string) => {
    applyDraftsUpdate({
      ...drafts,
      [govName]: { ...drafts[govName], eta_days: value },
    });
  };

  const handleResetSingle = (govName: string) => {
    const def = egyptianGovernorates.find(g => g.name_ar === govName);
    if (!def) return;
    applyDraftsUpdate({
      ...drafts,
      [govName]: {
        shipping_fee: String(def.shipping_fee),
        eta_days: def.eta_days,
      },
    });
  };

  const handleResetAllDrafts = () => {
    const next = buildInitialDrafts(undefined);
    applyDraftsUpdate(next);
    setBanner({
      ok: true,
      text: 'تمت استعادة الأسعار الافتراضية في الجدول — اضغط "حفظ أسعار التوصيل" لتأكيد الحفظ.',
    });
  };

  const handleApplyBulkToVisible = () => {
    const fee = Number(bulkFeeInput.trim());
    if (bulkFeeInput.trim() === '' || !Number.isFinite(fee) || fee < 0 || fee > 100000) {
      setBanner({ ok: false, text: 'أدخل سعر شحن صحيح (0 أو أكثر) قبل التطبيق الجماعي.' });
      return;
    }
    const cleanFee = String(Math.round(fee * 100) / 100);
    const next = { ...drafts };
    for (const gov of filteredGovernorates) {
      next[gov.name_ar] = { ...next[gov.name_ar], shipping_fee: cleanFee };
    }
    applyDraftsUpdate(next);
    setBulkFeeInput('');
    setBanner({
      ok: true,
      text: `تم تعديل سعر التوصيل لـ ${filteredGovernorates.length} محافظة إلى ${cleanFee} ج.م — اضغط "حفظ أسعار التوصيل" للاعتماد.`,
    });
  };

  const handleSave = async () => {
    const parsed = extractOverridesFromDrafts(drafts);
    if (!parsed.valid) {
      setBanner({
        ok: false,
        text: `راجع سعر التوصيل لمحافظة «${parsed.invalidGov}» — أدخل رقماً صحيحاً (0 أو أكثر).`,
      });
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      await onSaveRates(parsed.overrides);
      setDirty(false);
      setBanner({
        ok: true,
        text: `تم حفظ أسعار التوصيل لـ ${egyptianGovernorates.length} محافظة (${Object.keys(parsed.overrides).length} محافظة مخصصة) وتطبيقها فوراً على صفحة الدفع.`,
      });
    } catch (err: any) {
      setBanner({
        ok: false,
        text: err?.message || 'تعذر حفظ أسعار التوصيل للمحافظات. تأكد من صلاحية الحساب والمحاولة مرة أخرى.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div id="governorate-shipping-rates" className="bg-white border rounded-2xl p-6 space-y-4 text-xs scroll-mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <h3 className="font-extrabold text-sm text-[#252a31] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#fe9931]" />
            <span>أسعار التوصيل حسب المحافظة ({egyptianGovernorates.length} محافظة)</span>
          </h3>
          <p className="text-[11px] text-gray-500 mt-1">
            عدّل تكلفة التوصيل أو مدة الشحن المتوقعة لأي محافظة (أدخل 0 للشحن المجاني لمحافظة معينة). التعديلات تنعكس فوراً في صفحة إتمام الطلب.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
              customizedCount > 0
                ? 'bg-amber-50 text-[#d97706] border-amber-200'
                : 'bg-gray-50 text-gray-600 border-gray-200'
            }`}
          >
            {customizedCount > 0 ? `${customizedCount} محافظة بأسعار مخصصة` : 'الأسعار الافتراضية مفعّلة'}
          </span>
          {dirty && (
            <span className="px-2.5 py-1 rounded-full bg-orange-100 text-[#c2410c] font-bold text-[10px]">
              تعديلات غير محفوظة
            </span>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl font-bold flex items-center gap-2 ${
            banner.ok ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner.text}</span>
        </div>
      )}

      {/* Search, filter & bulk quick action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-gray-50 border border-gray-100 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="ابحث عن محافظة (القاهرة، الإسكندرية...)"
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-gray-200 bg-white text-xs focus:outline-none focus:border-[#fe9931]"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyCustomized(v => !v)}
            className={`px-3 py-2 rounded-xl border font-bold text-[11px] transition ${
              onlyCustomized
                ? 'bg-[#fe9931] text-white border-[#fe9931]'
                : 'bg-white text-gray-700 border-gray-200 hover:border-[#fe9931]'
            }`}
          >
            {onlyCustomized ? 'المعدّلة فقط ✓' : 'عرض الكل / المعدّلة'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white border border-gray-200 rounded-xl px-2 py-1">
            <input
              type="number"
              min={0}
              max={100000}
              step="1"
              value={bulkFeeInput}
              onChange={e => setBulkFeeInput(e.target.value)}
              placeholder="سعر موحد للمعروض"
              className="w-32 px-2 py-1 text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={handleApplyBulkToVisible}
              className="px-3 py-1 rounded-lg bg-[#252a31] text-white font-bold text-[11px] hover:bg-black transition"
            >
              تطبيق
            </button>
          </div>
          <button
            type="button"
            onClick={handleResetAllDrafts}
            className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-gray-700 hover:border-red-300 hover:text-red-600 font-bold text-[11px] flex items-center gap-1 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>
      </div>

      {/* Governorates editable table */}
      <div className="border rounded-2xl overflow-hidden">
        <div className="max-h-[430px] overflow-y-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-gray-50 text-gray-500 font-bold sticky top-0 z-10 border-b">
              <tr>
                <th className="p-3">المحافظة</th>
                <th className="p-3 w-40">سعر التوصيل (ج.م)</th>
                <th className="p-3 w-44">مدة التوصيل</th>
                <th className="p-3 w-28 text-center">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredGovernorates.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-6 text-center text-gray-400 font-medium">
                    لا توجد محافظات مطابقة لبحثك.
                  </td>
                </tr>
              ) : (
                filteredGovernorates.map(gov => {
                  const row = drafts[gov.name_ar] || {
                    shipping_fee: String(gov.shipping_fee),
                    eta_days: gov.eta_days,
                  };
                  const numFee = Number(row.shipping_fee);
                  const isZero = row.shipping_fee.trim() !== '' && numFee === 0;
                  const isCustom =
                    numFee !== gov.shipping_fee ||
                    (row.eta_days.trim() || gov.eta_days) !== gov.eta_days;
                  return (
                    <tr
                      key={gov.name_ar}
                      data-governorate={gov.name_ar}
                      className={isCustom ? 'bg-amber-50/40' : 'hover:bg-gray-50/60'}
                    >
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-[#fe9931] shrink-0" />
                          <div>
                            <p className="font-bold text-[#252a31]">{gov.name_ar}</p>
                            <p className="text-[10px] text-gray-400" dir="ltr">{gov.name_en}</p>
                          </div>
                        </div>
                      </td>
                      <td className="p-2.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={100000}
                            step="1"
                            aria-label={`سعر التوصيل لمحافظة ${gov.name_ar}`}
                            value={row.shipping_fee}
                            onChange={e => handleFeeChange(gov.name_ar, e.target.value)}
                            className={`w-24 px-2.5 py-1.5 rounded-xl border text-xs font-bold focus:outline-none focus:border-[#fe9931] ${
                              isCustom ? 'border-amber-300 bg-white text-[#252a31]' : 'border-gray-200 bg-white'
                            }`}
                          />
                          <span className="text-[11px] text-gray-400 font-semibold">ج.م</span>
                        </div>
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          maxLength={40}
                          aria-label={`مدة التوصيل لمحافظة ${gov.name_ar}`}
                          value={row.eta_days}
                          onChange={e => handleEtaChange(gov.name_ar, e.target.value)}
                          placeholder={gov.eta_days}
                          className="w-full px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs focus:outline-none focus:border-[#fe9931]"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {isZero ? (
                            <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-bold text-[10px]">
                              مجاني
                            </span>
                          ) : isCustom ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                              معدّل (كان {gov.shipping_fee})
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 font-semibold text-[10px]">
                              افتراضي
                            </span>
                          )}
                          {isCustom && (
                            <button
                              type="button"
                              onClick={() => handleResetSingle(gov.name_ar)}
                              title={`إرجاع ${gov.name_ar} للسعر الافتراضي (${gov.shipping_fee} ج.م)`}
                              className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-[11px] text-gray-500">
          ملاحظة: يظل الشحن مجانياً تلقائياً للطلبات التي تصل إلى حد الشحن المجاني ({Number(settings.free_shipping_threshold || 1500).toLocaleString()} ج.م).
        </p>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          data-testid="save-governorate-shipping-btn"
          className="px-6 py-2.5 rounded-full bg-[#fe9931] hover:bg-[#e58422] disabled:opacity-60 text-white font-bold flex items-center gap-2 transition"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'جاري حفظ الأسعار...' : 'حفظ أسعار التوصيل للمحافظات'}</span>
        </button>
      </div>
    </div>
  );
};
