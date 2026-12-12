import { describe, expect, it } from 'vitest';
import {
  addDecimal,
  calculateSoldQuantity,
  formatDecimal,
  subtractDecimal,
} from '../../src/common/utils/decimal';

describe('Decimal precision calculations', () => {
  it('avoids IEEE-754 floating-point drift on decimal addition and subtraction', () => {
    // 0.1 + 0.2 in JS float is 0.30000000000000004
    const sum = addDecimal('0.1', '0.2');
    expect(sum.toFixed(3)).toBe('0.300');

    const diff = subtractDecimal('100.3', '0.1');
    expect(diff.toFixed(3)).toBe('100.200');
  });

  it('calculates sold quantity accurately: cooked - remaining - wastage', () => {
    const sold = calculateSoldQuantity(100, 20, 5);
    expect(formatDecimal(sold, 3)).toBe('75.000');

    const decimalSold = calculateSoldQuantity('125.750', '15.250', '2.500');
    expect(decimalSold.toFixed(3)).toBe('108.000');
  });
});
