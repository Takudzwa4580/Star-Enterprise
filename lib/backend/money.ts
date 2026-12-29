import { err, int } from './core';
/** Carts are limited so the security rules can check every line. */
export const MAX_LINES = 25;
/** Keeps one mistaken price from overflowing the account balances. The rules enforce it too. */
export const MAX_SALE = 100_000_000_000;
export const roundedRatio = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator;
export const totalMinor = (unitMinor: number, quantityMilli: number) =>
  int(Number((BigInt(unitMinor) * BigInt(quantityMilli) + 500n) / 1000n));
export function rateMicros(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,9}(\.\d{1,6})?$/.test(value))
    err('invalid-argument', 'Enter a positive ZiG per USD rate with up to six decimal places');
  const [whole, fraction = ''] = value.split('.');
  const rate = BigInt(whole + fraction.padEnd(6, '0'));
  if (rate <= 0n) err('invalid-argument', 'Rate must be positive');
  return rate;
}
export function exchange(minor: number, zigPerUsd: string, to: 'USD' | 'ZiG') {
  const rate = rateMicros(zigPerUsd);
  const [multiplier, divisor] = to === 'USD' ? [1000000n, rate] : [rate, 1000000n];
  return int(Number(roundedRatio(BigInt(int(minor)) * multiplier, divisor)));
}
