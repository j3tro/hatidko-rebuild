const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 });
const pesoWhole = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });

/** ₱1,234.00 */
export const peso = (n) => pesoFmt.format(Number(n) || 0);
/** ₱1,234 (for compact cards) */
export const pesoShort = (n) => (Number.isInteger(Number(n)) ? pesoWhole.format(n) : pesoFmt.format(n));

export const dateTime = (ts) => new Date(ts).toLocaleString('en-PH', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export const titleCase = (s) => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;

/** Deterministic 32-bit hash used for stable demo numbers (distance, ratings). */
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const roundTo = (n, step = 5) => Math.round(n / step) * step;
