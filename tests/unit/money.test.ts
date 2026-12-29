import { describe, expect, it } from 'vitest';
import { exchange, lineTotal, money, parseAmount, quoteTotal } from '../../components/retailos/money';
describe('till arithmetic matches the server', () => {
  it('parses exactly and rejects ambiguous input', () => {
    expect(parseAmount('19.99', 'x')).toBe(1999);
    expect(parseAmount('0.5', 'x', 3)).toBe(500);
    for (const bad of ['', '-1', '1.234', '1e3', '1,000', '.5']) expect(() => parseAmount(bad, 'x')).toThrow();
  });
  it('rounds half up and formats losses', () => {
    expect(lineTotal(101, 500)).toBe(51);
    expect(exchange(16331, '25.125', 'USD')).toBe(650);
    expect(money(-123456)).toBe('−USD 1,234.56');
  });
  it('converts the foreign subtotal once and needs a rate for it', () => {
    const lines = [
      { minor: 650, currency: 'USD', quantityMilli: 1000 },
      { minor: 2500, currency: 'ZiG', quantityMilli: 1000 },
    ];
    expect(quoteTotal(lines, 'USD', '25')).toBe(750);
    expect(quoteTotal(lines, 'ZiG', '25')).toBe(18750);
    expect(quoteTotal(lines, 'USD')).toBeNull();
  });
});
