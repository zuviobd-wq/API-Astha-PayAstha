import { randomInt } from 'node:crypto';
import { MfsLimitResetPolicy } from '../../common/enums/investment.enum.js';

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export function getDhakaDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function getDhakaDayStart(now: Date = new Date()): Date {
  const dateStr = getDhakaDateString(now);
  return new Date(`${dateStr}T00:00:00.000+06:00`);
}

export function getWindowStart(
  policy: MfsLimitResetPolicy,
  now: Date = new Date(),
): Date {
  if (policy === MfsLimitResetPolicy.ROLLING_24H) {
    return new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);
  }
  return getDhakaDayStart(now);
}

export function generateMfsTransactionCode(): string {
  return String(randomInt(100_000, 1_000_000));
}
