// Exact display and entry of integer minor amounts. The server recomputes every total.
export function parseAmount(value: string, label: string, places = 2) {
  const text = value.trim();
  const [whole, fraction = ''] = text.split('.');
  const n = Number(whole + fraction.padEnd(places, '0'));
  if (!/^\d+(\.\d+)?$/.test(text) || fraction.length > places || !Number.isSafeInteger(n))
    throw new Error(`${label} must be a number with up to ${places} decimal places.`);
  return n;
}
export function money(minor: number, currency = 'USD') {
  const digits = String(Math.abs(minor)).padStart(3, '0');
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',');
  return `${minor < 0 ? '−' : ''}${currency} ${whole}.${digits.slice(-2)}`;
}
export const lineTotal = (minor: number, quantityMilli: number) =>
  Number((BigInt(minor) * BigInt(quantityMilli) + 500n) / 1000n);
export function exchange(minor: number, zigPerUsd: string, to: 'USD' | 'ZiG') {
  const [whole, fraction = ''] = zigPerUsd.split('.');
  const rate = BigInt(whole + fraction.padEnd(6, '0'));
  const [multiplier, divisor] = to === 'USD' ? [1000000n, rate] : [rate, 1000000n];
  return Number((BigInt(minor) * multiplier + divisor / 2n) / divisor);
}
/** Mirrors completeSale: round lines, then convert the foreign subtotal once. */
export function quoteTotal(
  lines: { minor: number; currency: string; quantityMilli: number }[],
  currency: 'USD' | 'ZiG',
  zigPerUsd?: string,
) {
  let usd = 0,
    zig = 0;
  for (const l of lines) {
    if (l.currency === 'USD') usd += lineTotal(l.minor, l.quantityMilli);
    else zig += lineTotal(l.minor, l.quantityMilli);
  }
  if ((zig || currency === 'ZiG') && !zigPerUsd) return null;
  return currency === 'USD'
    ? usd + (zig ? exchange(zig, zigPerUsd!, 'USD') : 0)
    : zig + (usd ? exchange(usd, zigPerUsd!, 'ZiG') : 0);
}
/** Business day in Harare (UTC+2 all year), matching the server's reports. */
export const businessDay = (offset = 0) =>
  new Date(Date.now() + 2 * 3600_000 + offset * 86400_000).toISOString().slice(0, 10);
export const accountName = (id?: string) => (id === 'USD_CASH' ? 'USD Cash' : id === 'USD_ONLINE' ? 'USD Online' : '—');
