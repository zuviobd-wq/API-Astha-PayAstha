export const REFERRAL_DIRECT_BONUS = '400.00';
export const REFERRAL_SECOND_LEVEL_BONUS = '50.00';
export const MAX_REFERRAL_LEVEL = 2;
export const REFERRAL_CANONICAL_BASE_URL = 'https://asthapay.site/register';
export const REFERRAL_CODE_LENGTH = 8;

export function getBonusForReferralLevel(level: number): string {
  if (level === 1) return REFERRAL_DIRECT_BONUS;
  if (level === 2) return REFERRAL_SECOND_LEVEL_BONUS;
  return '0.00';
}

export function buildReferralLink(referralCode: string): string {
  return `${REFERRAL_CANONICAL_BASE_URL}?ref=${encodeURIComponent(referralCode)}`;
}
