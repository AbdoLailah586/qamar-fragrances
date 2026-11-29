import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  egyptianGovernorates,
  normalizeCustomGovernorates,
  normalizeGovernorateShippingRates,
  normalizeLocationMatchText,
  normalizeShippingConditionRules,
  type GovernorateRate,
} from '../../data/governorates';
import type {
  CustomGovernorateEntry,
  GovernorateShippingRatesMap,
  ShippingCityMatchType,
  ShippingConditionRule,
  StoreSettings,
} from '../../types';

export interface ShippingConfigPatch {
  governorate_shipping_rates: GovernorateShippingRatesMap;
  custom_governorates: CustomGovernorateEntry[];
  governorate_shipping_rules: ShippingConditionRule[];
}

interface GovernorateShippingRatesCardProps {
  settings: StoreSettings;
  onFormShippingChange?: (patch: ShippingConfigPatch) => void;
  onSaveShippingConfig: (patch: ShippingConfigPatch) => Promise<void>;
}

interface DraftRateRow {
  shipping_fee: string;
  eta_days: string;
}

function buildDrafts(
  customGovs: GovernorateRate[],
  rates?: GovernorateShippingRatesMap
): Record<string, DraftRateRow> {
  const normalized = normalizeGovernorateShippingRates(rates);
  const out: Record<string, DraftRateRow> = {};
  for (const gov of [...egyptianGovernorates, ...customGovs]) {
    const custom = normalized[gov.name_ar];
    out[gov.name_ar] = {
      shipping_fee: String(custom ? custom.shipping_fee : gov.shipping_fee),
      eta_days: String(custom?.eta_days || gov.eta_days),
    };
  }
  return out;
}

function extractOverridesFromDrafts(
  drafts: Record<string, DraftRateRow>,
  allGovs: GovernorateRate[]
): { valid: boolean; overrides: GovernorateShippingRatesMap; invalidGov?: string } {
  const overrides: GovernorateShippingRatesMap = {};
  for (const gov of allGovs) {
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
  onFormShippingChange,
  onSaveShippingConfig,
}) => {
  const [customGovs, setCustomGovs] = useState<GovernorateRate[]>(() =>
    normalizeCustomGovernorates(settings.custom_governorates)
  );
  const [rules, setRules] = useState<ShippingConditionRule[]>(() =>
    normalizeShippingConditionRules(settings.governorate_shipping_rules)
  );
  const [drafts, setDrafts] = useState<Record<string, DraftRateRow>>(() =>
    buildDrafts(
      normalizeCustomGovernorates(settings.custom_governorates),
      settings.governorate_shipping_rates
    )
  );

  // Add new governorate form state
  const [showAddGov, setShowAddGov] = useState(false);
  const [newGovAr, setNewGovAr] = useState('');
  const [newGovEn, setNewGovEn] = useState('');
  const [newGovFee, setNewGovFee] = useState('70');
  const [newGovEta, setNewGovEta] = useState('2-4 أيام');

  // Add city condition rule form state
  const [ruleGov, setRuleGov] = useState('الدقهلية - المنصورة');
  const [ruleType, setRuleType] = useState<ShippingCityMatchType>('equals');
  const [ruleCities, setRuleCities] = useState('');
  const [ruleFee, setRuleFee] = useState('');
  const [ruleEta, setRuleEta] = useState('');
  const [ruleLabel, setRuleLabel] = useState('');

  // Filters & feedback
  const [search, setSearch] = useState('');
  const [onlyCustomized, setOnlyCustomized] = useState(false);
  const [bulkFeeInput, setBulkFeeInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const savedSignature = useMemo(
    () =>
      JSON.stringify({
        r: normalizeGovernorateShippingRates(settings.governorate_shipping_rates),
        c: normalizeCustomGovernorates(settings.custom_governorates),
        l: normalizeShippingConditionRules(settings.governorate_shipping_rules),
      }),
    [
      settings.governorate_shipping_rates,
      settings.custom_governorates,
      settings.governorate_shipping_rules,
    ]
  );

  useEffect(() => {
    const nextCustom = normalizeCustomGovernorates(settings.custom_governorates);
    const nextRules = normalizeShippingConditionRules(settings.governorate_shipping_rules);
    setCustomGovs(nextCustom);
    setRules(nextRules);
    setDrafts(buildDrafts(nextCustom, settings.governorate_shipping_rates));
    setDirty(false);
  }, [savedSignature]);

  const allGovs = useMemo<GovernorateRate[]>(
    () => [...egyptianGovernorates, ...customGovs],
    [customGovs]
  );

  const customizedCount = useMemo(() => {
    const parsed = extractOverridesFromDrafts(drafts, allGovs);
    return parsed.valid ? Object.keys(parsed.overrides).length : 0;
  }, [drafts, allGovs]);

  const filteredGovernorates = useMemo(() => {
    const q = normalizeLocationMatchText(search);
    return allGovs.filter(gov => {
      if (onlyCustomized) {
        const row = drafts[gov.name_ar];
        const isCustom =
          Boolean(gov.is_custom) ||
          Boolean(
            row &&
              (Number(row.shipping_fee) !== gov.shipping_fee ||
                (row.eta_days.trim() || gov.eta_days) !== gov.eta_days)
          );
        if (!isCustom) return false;
      }
      if (!q) return true;
      return (
        normalizeLocationMatchText(gov.name_ar).includes(q) ||
        gov.name_en.toLowerCase().includes(q)
      );
    });
  }, [allGovs, search, onlyCustomized, drafts]);

  const syncPatchToParent = (
    nextDrafts: Record<string, DraftRateRow>,
    nextCustom: GovernorateRate[],
    nextRules: ShippingConditionRule[]
  ) => {
    const nextAll = [...egyptianGovernorates, ...nextCustom];
    const parsed = extractOverridesFromDrafts(nextDrafts, nextAll);
    if (parsed.valid && onFormShippingChange) {
      onFormShippingChange({
        governorate_shipping_rates: parsed.overrides,
        custom_governorates: nextCustom,
        governorate_shipping_rules: nextRules,
      });
    }
  };

  const applyDraftsUpdate = (nextDrafts: Record<string, DraftRateRow>) => {
    setDrafts(nextDrafts);
    setDirty(true);
    setBanner(null);
    syncPatchToParent(nextDrafts, customGovs, rules);
  };

  const persistSnapshot = async (
    nextDrafts: Record<string, DraftRateRow>,
    nextCustom: GovernorateRate[],
    nextRules: ShippingConditionRule[],
    successMsg: string
  ) => {
    const nextAll = [...egyptianGovernorates, ...nextCustom];
    const parsed = extractOverridesFromDrafts(nextDrafts, nextAll);
    if (!parsed.valid) {
      setBanner({
        ok: false,
        text: `راجع سعر التوصيل لمحافظة «${parsed.invalidGov}» — أدخل رقماً صحيحاً (0 أو أكثر).`,
      });
      return false;
    }

    setSaving(true);
    setBanner(null);
    try {
      const patch: ShippingConfigPatch = {
        governorate_shipping_rates: parsed.overrides,
        custom_governorates: nextCustom,
        governorate_shipping_rules: nextRules,
      };
      await onSaveShippingConfig(patch);
      setDirty(false);
      setBanner({ ok: true, text: successMsg });
      return true;
    } catch (err: any) {
      setBanner({
        ok: false,
        text: err?.message || 'تعذر حفظ إعدادات التوصيل. تأكد من صلاحية الحساب والمحاولة مرة أخرى.',
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddGovernorate = async () => {
    const nameAr = newGovAr.trim().slice(0, 80);
    const nameEn = newGovEn.trim().slice(0, 80) || nameAr;
    const fee = Number(newGovFee.trim());
    const eta = newGovEta.trim().slice(0, 40) || '2-4 أيام';

    if (!nameAr) {
      setBanner({ ok: false, text: 'أدخل اسم المحافظة أو المنطقة الجديدة بالعربية.' });
      return;
    }
    const normNew = normalizeLocationMatchText(nameAr);
    if (allGovs.some(g => normalizeLocationMatchText(g.name_ar) === normNew)) {
      setBanner({ ok: false, text: `المحافظة أو المنطقة «${nameAr}» موجودة بالفعل في القائمة.` });
      return;
    }
    if (newGovFee.trim() === '' || !Number.isFinite(fee) || fee < 0 || fee > 100000) {
      setBanner({ ok: false, text: 'أدخل سعر توصيل صحيح (0 أو أكثر) للمحافظة الجديدة.' });
      return;
    }

    const newEntry: GovernorateRate = {
      name_ar: nameAr,
      name_en: nameEn,
      shipping_fee: Math.round(fee * 100) / 100,
      eta_days: eta,
      is_custom: true,
    };
    const nextCustom = [...customGovs, newEntry];
    const nextDrafts = {
      ...drafts,
      [nameAr]: { shipping_fee: String(newEntry.shipping_fee), eta_days: newEntry.eta_days },
    };
    setCustomGovs(nextCustom);
    setDrafts(nextDrafts);
    const ok = await persistSnapshot(
      nextDrafts,
      nextCustom,
      rules,
      `تمت إضافة وحفظ «${nameAr}» بسعر توصيل ${newEntry.shipping_fee} ج.م وتفعيلها في صفحة الدفع.`
    );
    if (ok) {
      setNewGovAr('');
      setNewGovEn('');
      setNewGovFee('70');
      setNewGovEta('2-4 أيام');
      setShowAddGov(false);
      setRuleGov(nameAr);
    }
  };

  const handleDeleteCustomGovernorate = async (govName: string) => {
    const nextCustom = customGovs.filter(g => g.name_ar !== govName);
    const nextDrafts = { ...drafts };
    delete nextDrafts[govName];
    const nextRules = rules.filter(
      r => normalizeLocationMatchText(r.governorate) !== normalizeLocationMatchText(govName)
    );
    setCustomGovs(nextCustom);
    setDrafts(nextDrafts);
    setRules(nextRules);
    await persistSnapshot(
      nextDrafts,
      nextCustom,
      nextRules,
      `تم حذف المنطقة المضافة «${govName}» وتحديث قائمة التوصيل.`
    );
  };

  const handleAddShippingRule = async () => {
    const cities = ruleCities.trim().slice(0, 160);
    const fee = Number(ruleFee.trim());
    if (!ruleGov.trim() || !cities) {
      setBanner({ ok: false, text: 'اختر المحافظة وأدخل اسم المدينة / المركز للشرط (مثل: المنصورة).' });
      return;
    }
    if (ruleFee.trim() === '' || !Number.isFinite(fee) || fee < 0 || fee > 100000) {
      setBanner({ ok: false, text: 'أدخل سعر توصيل صحيح (0 أو أكثر) للشرط.' });
      return;
    }

    const cleanFee = Math.round(fee * 100) / 100;
    const newRule: ShippingConditionRule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      governorate: ruleGov.trim(),
      match_type: ruleType,
      city_keywords: cities,
      shipping_fee: cleanFee,
      ...(ruleEta.trim() ? { eta_days: ruleEta.trim().slice(0, 40) } : {}),
      ...(ruleLabel.trim() ? { label: ruleLabel.trim().slice(0, 100) } : {}),
      is_active: true,
    };

    const nextRules = [...rules, newRule];
    setRules(nextRules);
    const ok = await persistSnapshot(
      drafts,
      customGovs,
      nextRules,
      `تمت إضافة وحفظ شرط التوصيل لمحافظة «${newRule.governorate}» (${cleanFee} ج.م).`
    );
    if (ok) {
      setRuleCities('');
      setRuleFee('');
      setRuleEta('');
      setRuleLabel('');
    }
  };

  const handleToggleRuleActive = async (ruleId: string) => {
    const nextRules = rules.map(r => (r.id === ruleId ? { ...r, is_active: !r.is_active } : r));
    setRules(nextRules);
    await persistSnapshot(drafts, customGovs, nextRules, 'تم تحديث حالة شرط التوصيل.');
  };

  const handleDeleteRule = async (ruleId: string) => {
    const nextRules = rules.filter(r => r.id !== ruleId);
    setRules(nextRules);
    await persistSnapshot(drafts, customGovs, nextRules, 'تم حذف شرط التوصيل.');
  };

  const handleRuleFeeInlineChange = (ruleId: string, val: string) => {
    const num = Number(val);
    if (val.trim() === '' || !Number.isFinite(num) || num < 0) return;
    const nextRules = rules.map(r =>
      r.id === ruleId ? { ...r, shipping_fee: Math.round(num * 100) / 100 } : r
    );
    setRules(nextRules);
    setDirty(true);
    syncPatchToParent(drafts, customGovs, nextRules);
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
    const def = allGovs.find(g => g.name_ar === govName);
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
    const next = buildDrafts(customGovs, undefined);
    applyDraftsUpdate(next);
    setBanner({
      ok: true,
      text: 'تمت استعادة الأسعار الافتراضية في الجدول — اضغط "حفظ أسعار التوصيل للمحافظات" للتأكيد.',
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
      text: `تم تعديل سعر التوصيل لـ ${filteredGovernorates.length} محافظة إلى ${cleanFee} ج.م — اضغط "حفظ أسعار التوصيل للمحافظات" للاعتماد.`,
    });
  };

  const handleSaveAll = async () => {
    const parsed = extractOverridesFromDrafts(drafts, allGovs);
    await persistSnapshot(
      drafts,
      customGovs,
      rules,
      `تم حفظ أسعار التوصيل (${allGovs.length} محافظة، ${Object.keys(parsed.overrides).length} معدّلة، ${rules.filter(r => r.is_active).length} شروط مدن نشطة).`
    );
  };

  return (
    <div id="governorate-shipping-rates" className="bg-white border rounded-2xl p-6 space-y-5 text-xs scroll-mt-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <h3 className="font-extrabold text-sm text-[#252a31] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#fe9931]" />
            <span>أسعار التوصيل حسب المحافظة والشروط المخصصة ({allGovs.length} محافظة)</span>
          </h3>
          <p className="text-[11px] text-gray-500 mt-1">
            عدّل أسعار التوصيل لكل محافظة، أضف محافظات أو مناطق جديدة، أو أنشئ شروط تسعير مخصصة حسب المدينة/المركز (مثل سعر للمنصورة وسعر مختلف لباقي مدن الدقهلية).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="btn-toggle-add-governorate"
            onClick={() => setShowAddGov(v => !v)}
            className="px-3.5 py-1.5 rounded-full bg-[#fe9931] hover:bg-[#e58422] text-white font-bold text-[11px] flex items-center gap-1 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddGov ? 'إغلاق نموذج الإضافة' : 'إضافة محافظة جديدة'}</span>
          </button>
          <span
            className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
              customizedCount > 0 || customGovs.length > 0 || rules.length > 0
                ? 'bg-amber-50 text-[#d97706] border-amber-200'
                : 'bg-gray-50 text-gray-600 border-gray-200'
            }`}
          >
            {customGovs.length > 0 ? `${customGovs.length} مضافة · ` : ''}
            {rules.filter(r => r.is_active).length} شروط مدن · {customizedCount} سعر معدّل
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

      {/* 1. Add Custom Governorate Panel */}
      {showAddGov && (
        <div className="bg-orange-50/50 border border-orange-200 rounded-2xl p-4 space-y-3">
          <p className="font-extrabold text-[#252a31] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#fe9931]" />
            <span>إضافة محافظة أو منطقة توصيل جديدة</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <input
              type="text"
              data-testid="input-new-gov-name-ar"
              value={newGovAr}
              onChange={e => setNewGovAr(e.target.value)}
              placeholder="الاسم بالعربية * (مثل: الساحل الشمالي)"
              className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold focus:outline-none focus:border-[#fe9931]"
            />
            <input
              type="text"
              value={newGovEn}
              onChange={e => setNewGovEn(e.target.value)}
              placeholder="الاسم بالإنجليزية (اختياري)"
              className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs focus:outline-none focus:border-[#fe9931]"
              dir="ltr"
            />
            <input
              type="number"
              min={0}
              max={100000}
              step="1"
              data-testid="input-new-gov-fee"
              value={newGovFee}
              onChange={e => setNewGovFee(e.target.value)}
              placeholder="سعر التوصيل ج.م *"
              className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold focus:outline-none focus:border-[#fe9931]"
            />
            <input
              type="text"
              value={newGovEta}
              onChange={e => setNewGovEta(e.target.value)}
              placeholder="مدة التوصيل (مثل: 2-4 أيام)"
              className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs focus:outline-none focus:border-[#fe9931]"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddGov(false)}
              className="px-4 py-2 rounded-full border border-gray-200 bg-white text-gray-600 font-bold text-xs"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={saving}
              data-testid="btn-add-governorate"
              onClick={handleAddGovernorate}
              className="px-5 py-2 rounded-full bg-[#fe9931] hover:bg-[#e58422] disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة وحفظ المحافظة</span>
            </button>
          </div>
        </div>
      )}

      {/* 2. City Condition Rules Engine */}
      <div data-testid="shipping-conditions-section" className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="font-extrabold text-[#252a31] flex items-center gap-1.5 text-xs">
              <GitBranch className="w-4 h-4 text-[#fe9931]" />
              <span>شروط التسعير حسب المدينة / المركز داخل المحافظة (Conditions)</span>
            </h4>
            <p className="text-[11px] text-gray-500 mt-0.5">
              مثال: في <strong>الدقهلية - المنصورة</strong> يمكنك جعل «إذا كانت المدينة هي: المنصورة» بسعر <span dir="ltr">35</span> ج.م، وإضافة شرط ثانٍ «إذا كانت المدينة غير: المنصورة» بسعر <span dir="ltr">55</span> ج.م لباقي مراكز المحافظة.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end bg-white border border-gray-200 rounded-xl p-3">
          <label className="md:col-span-3 space-y-1">
            <span className="text-[11px] font-bold text-gray-600">المحافظة</span>
            <select
              data-testid="select-rule-gov"
              value={ruleGov}
              onChange={e => setRuleGov(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold focus:outline-none focus:border-[#fe9931]"
            >
              {allGovs.map(g => (
                <option key={g.name_ar} value={g.name_ar}>
                  {g.name_ar}
                </option>
              ))}
            </select>
          </label>

          <label className="md:col-span-3 space-y-1">
            <span className="text-[11px] font-bold text-gray-600">الشرط على المدينة</span>
            <select
              data-testid="select-rule-type"
              value={ruleType}
              onChange={e => setRuleType(e.target.value as ShippingCityMatchType)}
              className="w-full px-2.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold focus:outline-none focus:border-[#fe9931]"
            >
              <option value="equals">إذا كانت المدينة هي (يساوي)</option>
              <option value="not_equals">إذا كانت المدينة غير (لا يساوي)</option>
            </select>
          </label>

          <label className="md:col-span-3 space-y-1">
            <span className="text-[11px] font-bold text-gray-600">اسم المدينة (أو مدن مفصولة بفاصلة)</span>
            <input
              type="text"
              data-testid="input-rule-city"
              value={ruleCities}
              onChange={e => setRuleCities(e.target.value)}
              placeholder="مثال: المنصورة، طلخا"
              className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs focus:outline-none focus:border-[#fe9931]"
            />
          </label>

          <label className="md:col-span-1 space-y-1">
            <span className="text-[11px] font-bold text-gray-600">السعر</span>
            <input
              type="number"
              min={0}
              max={100000}
              step="1"
              data-testid="input-rule-fee"
              value={ruleFee}
              onChange={e => setRuleFee(e.target.value)}
              placeholder="ج.م"
              className="w-full px-2.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold focus:outline-none focus:border-[#fe9931]"
            />
          </label>

          <div className="md:col-span-2 flex gap-1.5">
            <button
              type="button"
              disabled={saving}
              data-testid="btn-add-shipping-rule"
              onClick={handleAddShippingRule}
              className="w-full px-3 py-2 rounded-xl bg-[#252a31] hover:bg-black disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة الشرط</span>
            </button>
          </div>

          <div className="md:col-span-6">
            <input
              type="text"
              value={ruleLabel}
              onChange={e => setRuleLabel(e.target.value)}
              placeholder="وصف يظهر للعميل عند التطابق (اختياري — مثل: توصيل داخل مدينة المنصورة)"
              className="w-full px-3 py-1.5 rounded-xl border border-gray-100 bg-gray-50 text-[11px] focus:outline-none focus:border-[#fe9931]"
            />
          </div>
          <div className="md:col-span-6">
            <input
              type="text"
              value={ruleEta}
              onChange={e => setRuleEta(e.target.value)}
              placeholder="مدة توصيل مخصصة لهذا الشرط (اختياري — مثل: نفس اليوم أو 1-2 يوم)"
              className="w-full px-3 py-1.5 rounded-xl border border-gray-100 bg-gray-50 text-[11px] focus:outline-none focus:border-[#fe9931]"
            />
          </div>
        </div>

        {rules.length > 0 && (
          <div className="space-y-2">
            {rules.map(rule => (
              <div
                key={rule.id}
                data-rule-id={rule.id}
                className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-xs ${
                  rule.is_active ? 'bg-white border-gray-200' : 'bg-gray-100/70 border-gray-200 opacity-65'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-extrabold text-[#252a31]">{rule.governorate}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      rule.match_type === 'equals'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                    }`}
                  >
                    {rule.match_type === 'equals' ? 'المدينة هي:' : 'المدينة غير:'} «{rule.city_keywords}»
                  </span>
                  {rule.label && <span className="text-[11px] text-gray-500">({rule.label})</span>}
                  {rule.eta_days && <span className="text-[11px] text-gray-400">· {rule.eta_days}</span>}
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={rule.shipping_fee}
                      onChange={e => handleRuleFeeInlineChange(rule.id, e.target.value)}
                      className="w-20 px-2 py-1 rounded-lg border border-gray-200 font-bold text-xs text-center"
                    />
                    <span className="text-[11px] text-gray-400 font-bold">ج.م</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleRuleActive(rule.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${
                      rule.is_active
                        ? 'bg-green-50 text-green-700 border-green-200'
                        : 'bg-gray-100 text-gray-500 border-gray-200'
                    }`}
                  >
                    {rule.is_active ? 'مفعّل' : 'متوقف'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(rule.id)}
                    title="حذف هذا الشرط"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Search, filter & bulk quick action bar */}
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
            {onlyCustomized ? 'المعدّلة والمضافة فقط ✓' : 'عرض الكل / المعدّلة'}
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

      {/* 4. Governorates editable table */}
      <div className="border rounded-2xl overflow-hidden">
        <div className="max-h-[430px] overflow-y-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-gray-50 text-gray-500 font-bold sticky top-0 z-10 border-b">
              <tr>
                <th className="p-3">المحافظة / المنطقة</th>
                <th className="p-3 w-40">سعر التوصيل (ج.م)</th>
                <th className="p-3 w-44">مدة التوصيل</th>
                <th className="p-3 w-36 text-center">الحالة / إجراء</th>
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
                  const isCustomRate =
                    numFee !== gov.shipping_fee ||
                    (row.eta_days.trim() || gov.eta_days) !== gov.eta_days;
                  const govRuleCount = rules.filter(
                    r =>
                      r.is_active &&
                      normalizeLocationMatchText(r.governorate) === normalizeLocationMatchText(gov.name_ar)
                  ).length;

                  return (
                    <tr
                      key={gov.name_ar}
                      data-governorate={gov.name_ar}
                      className={gov.is_custom || isCustomRate ? 'bg-amber-50/40' : 'hover:bg-gray-50/60'}
                    >
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-[#fe9931] shrink-0" />
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-bold text-[#252a31]">{gov.name_ar}</p>
                              {govRuleCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[9px] font-bold">
                                  {govRuleCount} شرط مدن
                                </span>
                              )}
                            </div>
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
                              isCustomRate ? 'border-amber-300 bg-white text-[#252a31]' : 'border-gray-200 bg-white'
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
                          ) : gov.is_custom ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                              مضافة
                            </span>
                          ) : isCustomRate ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                              معدّل (كان {gov.shipping_fee})
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 font-semibold text-[10px]">
                              افتراضي
                            </span>
                          )}
                          {isCustomRate && !gov.is_custom && (
                            <button
                              type="button"
                              onClick={() => handleResetSingle(gov.name_ar)}
                              title={`إرجاع ${gov.name_ar} للسعر الافتراضي (${gov.shipping_fee} ج.م)`}
                              className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {gov.is_custom && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomGovernorate(gov.name_ar)}
                              title={`حذف المنطقة ${gov.name_ar}`}
                              className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
          onClick={handleSaveAll}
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
