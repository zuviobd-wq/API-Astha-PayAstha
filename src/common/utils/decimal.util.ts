import { Decimal } from 'decimal.js';

export function toDecimal(value: string | number | Decimal): Decimal {
  return new Decimal(value);
}

export function formatMoney(value: string | number | Decimal): string {
  return new Decimal(value).toFixed(2);
}

export function calculateDailyCommission(
  investmentAmount: string | number | Decimal,
  ratePercent: string | number | Decimal,
): string {
  return new Decimal(investmentAmount)
    .mul(new Decimal(ratePercent))
    .div(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);
}
