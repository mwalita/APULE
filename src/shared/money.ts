/** All money is stored and transferred as whole Malawi Kwacha (integers). */

/** Parse a number or a string such as "200,000.00" / "MK 1,500" into whole kwacha. Returns null if not a plain amount. */
export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null;
  if (typeof value !== 'string') return null;
  const s = value.trim().replace(/^MK\s*/i, '');
  // Thousands separators must be in groups of three: "80,000,00" or "195.000.00" are typos, not amounts.
  if (!/^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s.replace(/,/g, '')));
}

export function formatMK(amount: number): string {
  return 'MK ' + amount.toLocaleString('en-US');
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function under1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (r) {
    const words = r < 20 ? ONES[r]! : TENS[Math.floor(r / 10)]! + (r % 10 ? `-${ONES[r % 10]}` : '');
    parts.push(h ? `and ${words}` : words);
  }
  return parts.join(' ');
}

/** "153000" -> "One hundred and fifty-three thousand kwacha only" (as written on official receipts). */
export function amountInWords(amount: number): string {
  let n = Math.round(Math.abs(amount));
  if (n === 0) return 'Zero kwacha only';
  const scales = ['', 'thousand', 'million', 'billion'];
  const groups: string[] = [];
  for (let i = 0; n > 0 && i < scales.length; i++) {
    const g = n % 1000;
    if (g) groups.unshift(under1000(g) + (scales[i] ? ` ${scales[i]}` : ''));
    n = Math.floor(n / 1000);
  }
  // British style: "one thousand and fifty" when the last group is below one hundred
  const last = Math.round(Math.abs(amount)) % 1000;
  if (groups.length > 1 && last > 0 && last < 100) groups[groups.length - 1] = `and ${groups[groups.length - 1]}`;
  const text = groups.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1) + ' kwacha only';
}
