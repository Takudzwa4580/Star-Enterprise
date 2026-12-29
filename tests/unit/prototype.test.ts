import { expect, it } from 'vitest';
import { formatMoney, products, statusForProduct } from '../../lib/mock-data';

it('loads a catalogue with unique product identifiers', () => {
  expect(products.length).toBeGreaterThan(0);
  expect(new Set(products.map(product => product.id)).size).toBe(products.length);
});

it('displays distinct money labels without converting currency', () => {
  expect(formatMoney(12.5, 'USD')).toBe('$12.50');
  expect(formatMoney(12.5, 'ZiG')).toBe('ZiG 12.50');
});

it('marks empty stock unavailable', () => {
  expect(statusForProduct({ ...products[0], stock: 0 })).toBe('Out of stock');
});
