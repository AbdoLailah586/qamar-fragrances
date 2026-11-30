const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicDigits(input: string | number): string {
  return String(input).replace(/\d/g, d => ARABIC_DIGITS[Number(d)]);
}

export function formatEGP(amount: number, useArabicDigits = true): string {
  const num = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = num.toLocaleString('en-US');
  const display = useArabicDigits ? toArabicDigits(formatted) : formatted;
  return `${display} ج.م.`;
}

export function formatPhoneDisplay(rawPhone?: string): string {
  const raw = String(rawPhone || '').trim();
  if (!raw) return '';
  const ascii = raw.replace(/[٠-٩]/g, d => String(ARABIC_DIGITS.indexOf(d)));
  const digits = ascii.replace(/\D/g, '');
  const hasIntl = ascii.startsWith('+') || digits.startsWith('0020') || (digits.startsWith('201') && digits.length === 12);

  let national10 = '';
  if (digits.startsWith('00201') && digits.length === 14) national10 = digits.slice(4);
  else if (digits.startsWith('201') && digits.length === 12) national10 = digits.slice(2);
  else if (digits.startsWith('01') && digits.length === 11) national10 = digits.slice(1);

  if (national10.length === 10) {
    const grouped = `${national10.slice(0, 3)} ${national10.slice(3, 6)} ${national10.slice(6)}`;
    return hasIntl ? `+20 ${grouped}` : `0${grouped}`;
  }
  return ascii;
}

export function toTelHref(rawPhone?: string): string {
  const ascii = String(rawPhone || '').replace(/[٠-٩]/g, d => String(ARABIC_DIGITS.indexOf(d)));
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return `tel:+${digits.slice(2)}`;
  if (digits.startsWith('201') && digits.length === 12) return `tel:+${digits}`;
  if (digits.startsWith('01') && digits.length === 11) return `tel:+2${digits}`;
  return `tel:${ascii.startsWith('+') ? '+' : ''}${digits}`;
}
