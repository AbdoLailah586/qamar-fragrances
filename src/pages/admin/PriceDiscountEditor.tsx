import React, { useEffect, useState } from 'react';
import { Percent, RotateCcw, Tag, X } from 'lucide-react';
import {
  calcDiscountPercentage,
  calcDiscountValue,
  calcPriceFromDiscount,
  type DiscountInputMode
} from '../../utils/pricing';
import { formatEGP } from '../../utils/arabicNumbers';

interface Props {
  label: string;
  price: number;
  compareAtPrice?: number | null;
  testIdPrefix: string;
  priceTestId?: string;
  variantMode?: boolean;
  onChange: (next: { price: number; compareAtPrice: number | null }) => void;
  onRemove?: () => void;
  disableRemove?: boolean;
  removeTitle?: string;
}

export const PriceDiscountEditor: React.FC<Props> = ({
  label,
  price,
  compareAtPrice,
  testIdPrefix,
  priceTestId,
  variantMode = false,
  onChange,
  onRemove,
  disableRemove = false,
  removeTitle
}) => {
  const resolvedPriceTestId =
    priceTestId || (variantMode ? `input-variant-price-${testIdPrefix}` : `input-${testIdPrefix}-price`);
  const hasSavedDiscount = Boolean(compareAtPrice && Number(compareAtPrice) > Number(price));
  const [isOpen, setIsOpen] = useState<boolean>(hasSavedDiscount);
  const [mode, setMode] = useState<DiscountInputMode>('pct');
  const [draftDiscount, setDraftDiscount] = useState<string | null>(null);

  useEffect(() => {
    if (compareAtPrice && Number(compareAtPrice) > Number(price)) {
      setIsOpen(true);
    }
  }, [compareAtPrice, price]);

  const orig = Number(compareAtPrice || 0);
  const curr = Number(price || 0);
  const discountPct = calcDiscountPercentage(orig, curr);
  const savings = discountPct && orig > curr ? Math.round(orig - curr) : 0;
  const derivedVal = orig > curr && curr > 0 ? calcDiscountValue(orig, curr, mode) : 0;
  const displayedDiscount = draftDiscount !== null ? draftDiscount : derivedVal > 0 ? String(derivedVal) : '';

  const handleOpenDiscount = () => {
    const baseOrig = curr > 0 ? curr : orig > 0 ? orig : 0;
    setDraftDiscount(null);
    setIsOpen(true);
    if (baseOrig > 0 && (!compareAtPrice || compareAtPrice < baseOrig)) {
      onChange({ price: curr > 0 ? curr : baseOrig, compareAtPrice: baseOrig });
    }
  };

  const handleClearDiscount = () => {
    const restoredPrice = orig > 0 ? orig : curr;
    setDraftDiscount(null);
    setIsOpen(false);
    onChange({ price: restoredPrice, compareAtPrice: null });
  };

  const handleOrigChange = (raw: string) => {
    const nextOrig = Math.max(0, Number(raw || 0));
    if (draftDiscount !== null && draftDiscount !== '') {
      const val = Number(draftDiscount);
      if (Number.isFinite(val) && val > 0 && nextOrig > 0) {
        onChange({
          price: calcPriceFromDiscount(nextOrig, mode, val),
          compareAtPrice: nextOrig
        });
        return;
      }
    }
    const nextPrice = curr > 0 ? curr : nextOrig;
    setDraftDiscount(null);
    onChange({
      price: nextPrice,
      compareAtPrice: nextOrig > 0 ? nextOrig : null
    });
  };

  const handleDiscountInput = (raw: string) => {
    setDraftDiscount(raw);
    const baseOrig = orig > 0 ? orig : curr;
    if (!baseOrig) return;
    const val = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(val) || val <= 0) {
      onChange({ price: baseOrig, compareAtPrice: baseOrig });
      return;
    }
    const nextPrice = calcPriceFromDiscount(baseOrig, mode, val);
    onChange({ price: nextPrice, compareAtPrice: baseOrig });
  };

  const handleFinalPriceChange = (raw: string) => {
    setDraftDiscount(null);
    const nextPrice = Math.max(0, Number(raw || 0));
    const baseOrig = orig > 0 ? orig : nextPrice;
    onChange({
      price: nextPrice,
      compareAtPrice: baseOrig > 0 ? baseOrig : null
    });
  };

  if (!isOpen) {
    if (!variantMode) {
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#252a31] text-xs">{label}</span>
            <button
              type="button"
              data-testid={`btn-open-discount-${testIdPrefix}`}
              onClick={handleOpenDiscount}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-dashed border-[#fe9931]/70 text-[11px] font-bold text-[#b45309] hover:bg-amber-50 transition"
            >
              <Percent className="w-3 h-3" />
              <span>إضافة خصم</span>
            </button>
          </div>
          <input
            type="number"
            min={1}
            data-testid={resolvedPriceTestId}
            value={curr || ''}
            onChange={e => onChange({ price: Number(e.target.value || 0), compareAtPrice: null })}
            placeholder="أدخل سعر المنتج (مثال: 850)"
            className="w-full px-3 py-2 border-2 border-[#fe9931]/60 rounded-xl font-bold text-xs"
          />
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 text-xs bg-[#f8f9fb]">
        <span className="font-bold text-[#252a31]">{label}:</span>
        <input
          type="number"
          min={0}
          data-testid={`input-variant-price-${testIdPrefix}`}
          value={curr === 0 ? '' : curr}
          onChange={e => onChange({ price: Number(e.target.value || 0), compareAtPrice: null })}
          className="w-16 px-1.5 py-0.5 border rounded bg-white"
        />
        <span className="text-[10px] text-gray-400">ج.م</span>
        <button
          type="button"
          data-testid={`btn-open-discount-${testIdPrefix}`}
          onClick={handleOpenDiscount}
          title={`إضافة خصم لسعر ${label}`}
          className="px-1.5 py-0.5 rounded-md border border-dashed border-[#fe9931]/70 text-[10px] font-bold text-[#b45309] hover:bg-amber-50 transition"
        >
          % خصم
        </button>
        {onRemove && (
          <button
            type="button"
            data-testid={`btn-remove-variant-${testIdPrefix}`}
            disabled={disableRemove}
            onClick={onRemove}
            title={removeTitle}
            className="p-0.5 text-gray-400 hover:text-red-500 disabled:opacity-30"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid={`discount-panel-${testIdPrefix}`}
      className={`rounded-xl border border-[#fe9931]/45 bg-amber-50/35 p-3 space-y-2.5 text-xs ${
        variantMode ? 'w-full sm:min-w-[340px] sm:flex-1' : 'sm:col-span-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-extrabold text-[#252a31] flex items-center gap-1">
            <Tag className="w-3.5 h-3.5 text-[#fe9931]" />
            <span>{label}</span>
          </span>
          {discountPct ? (
            <span
              data-testid={`discount-badge-${testIdPrefix}`}
              className="px-2 py-0.5 rounded-full bg-white border border-[#fe9931]/40 text-[#b45309] text-[11px] font-bold"
            >
              خصم {discountPct}% · توفير {formatEGP(savings, false)}
            </span>
          ) : (
            <span className="text-[11px] text-gray-500">
              عدّل السعر بنسبة % أو برقم ليظهر الخصم تلقائياً
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`btn-clear-discount-${testIdPrefix}`}
            onClick={handleClearDiscount}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-gray-200 text-[11px] font-bold text-gray-600 hover:text-red-600 hover:border-red-200 transition"
          >
            <RotateCcw className="w-3 h-3" />
            <span>إلغاء الخصم</span>
          </button>
          {onRemove && (
            <button
              type="button"
              data-testid={`btn-remove-variant-${testIdPrefix}`}
              disabled={disableRemove}
              onClick={onRemove}
              title={removeTitle}
              className="p-1 rounded-lg text-gray-400 hover:text-red-500 hover:bg-white disabled:opacity-30"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] font-bold text-gray-600">السعر قبل الخصم (ج.م)</span>
          <input
            type="number"
            min={0}
            data-testid={`input-orig-price-${testIdPrefix}`}
            value={orig > 0 ? orig : ''}
            onChange={e => handleOrigChange(e.target.value)}
            placeholder="مثال: 650"
            className="w-full px-2.5 py-1.5 border rounded-lg bg-white font-semibold"
          />
        </label>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-bold text-gray-600">الخصم</span>
            <div className="inline-flex rounded-md border border-gray-200 bg-white overflow-hidden text-[10px] font-bold">
              <button
                type="button"
                data-testid={`btn-mode-pct-${testIdPrefix}`}
                onClick={() => { setMode('pct'); setDraftDiscount(null); }}
                className={`px-2 py-0.5 transition ${mode === 'pct' ? 'bg-[#fe9931] text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                % نسبة
              </button>
              <button
                type="button"
                data-testid={`btn-mode-amount-${testIdPrefix}`}
                onClick={() => { setMode('amount'); setDraftDiscount(null); }}
                className={`px-2 py-0.5 transition ${mode === 'amount' ? 'bg-[#fe9931] text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                ج.م رقم
              </button>
            </div>
          </div>
          <input
            type="number"
            min={0}
            max={mode === 'pct' ? 99 : undefined}
            data-testid={`input-discount-value-${testIdPrefix}`}
            value={displayedDiscount}
            onChange={e => handleDiscountInput(e.target.value)}
            placeholder={mode === 'pct' ? 'مثال: 20' : 'مثال: 100'}
            className="w-full px-2.5 py-1.5 border rounded-lg bg-white font-semibold"
          />
        </div>

        <label className="space-y-1">
          <span className="block text-[11px] font-bold text-[#252a31]">السعر بعد الخصم (ج.م)</span>
          <input
            type="number"
            min={1}
            data-testid={resolvedPriceTestId}
            value={curr > 0 ? curr : ''}
            onChange={e => handleFinalPriceChange(e.target.value)}
            placeholder="السعر النهائي"
            className="w-full px-2.5 py-1.5 border-2 border-[#fe9931]/60 rounded-lg bg-white font-extrabold text-[#252a31]"
          />
        </label>
      </div>
    </div>
  );
};
