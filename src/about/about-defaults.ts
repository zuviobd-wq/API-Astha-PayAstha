export type AboutLedgerTone = 'emerald' | 'blue' | 'amber';
export type AboutPillarMotif = 'none' | 'spark' | 'sunday';
export type AboutPillarIcon =
  | 'ShieldCheck'
  | 'TrendingUp'
  | 'Landmark'
  | 'FileCheck2'
  | 'Lock'
  | 'Users'
  | 'CheckCircle2';

export interface AboutLedgerItem {
  time: string;
  label: string;
  amount: string;
  status: string;
  tone: AboutLedgerTone;
}

export interface AboutStatItem {
  value: string;
  numericTarget: number | null;
  suffix: string;
  label: string;
  accent: boolean;
}

export interface AboutPillarItem {
  icon: AboutPillarIcon;
  motif: AboutPillarMotif;
  title: string;
  description: string;
  badgeText?: string;
}

export interface AboutWorkflowStepItem {
  step: string;
  title: string;
  description: string;
}

export interface AboutPageContent {
  heroBadge: string;
  heroTitleLead: string;
  heroTitleHighlight: string;
  heroTitleEnd: string;
  heroDescription: string;
  heroPrimaryCtaLabel: string;
  heroPrimaryCtaHref: string;
  heroSecondaryCtaLabel: string;
  heroSecondaryCtaHref: string;
  ledgerTitle: string;
  ledgerBadge: string;
  ledgerBalanceLabel: string;
  ledgerCurrency: string;
  ledgerBalanceAmount: number;
  ledgerItems: AboutLedgerItem[];
  stats: AboutStatItem[];
  pillarsLead: string;
  pillarsHighlight: string;
  pillarsSubtitle: string;
  pillars: AboutPillarItem[];
  workflowLead: string;
  workflowHighlight: string;
  workflowSubtitle: string;
  workflowSteps: AboutWorkflowStepItem[];
  governanceBadge: string;
  governanceTitle: string;
  governanceDescription: string;
  governanceChecklist: string[];
  ctaTitle: string;
  ctaDescription: string;
  ctaPrimaryLabel: string;
  ctaPrimaryHref: string;
  ctaSecondaryLabel: string;
  ctaSecondaryHref: string;
}

export interface AboutPageData extends AboutPageContent {
  id: number;
  slug: string;
  updatedById: number | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export const DEFAULT_ABOUT_PAGE_CONTENT: AboutPageContent = {
  heroBadge: 'About Sky Payment Company',
  heroTitleLead: 'A clear way to manage agent',
  heroTitleHighlight: 'cash-in, cash-out',
  heroTitleEnd: 'and service categories.',
  heroDescription:
    'Sky Payment Company helps administrators manage service categories and lets agents track balances, submit cash transactions and review commissions in one portal.',
  heroPrimaryCtaLabel: 'Browse service categories',
  heroPrimaryCtaHref: '/#categories',
  heroSecondaryCtaLabel: 'Talk with our team',
  heroSecondaryCtaHref: '/contact',
  ledgerTitle: 'Sample ledger',
  ledgerBadge: 'Illustrative',
  ledgerBalanceLabel: 'Available balance',
  ledgerCurrency: 'BDT',
  ledgerBalanceAmount: 84250,
  ledgerItems: [
    {
      time: '09:14',
      label: 'Cash-In',
      amount: '15,000',
      status: 'Verified',
      tone: 'emerald',
    },
    {
      time: '11:02',
      label: 'Commission',
      amount: '+180',
      status: 'Credited',
      tone: 'blue',
    },
    {
      time: '13:47',
      label: 'Cash-Out',
      amount: '6,500',
      status: 'Verified',
      tone: 'emerald',
    },
    {
      time: 'Sun 10:00',
      label: 'Withdrawal',
      amount: '4,200',
      status: 'Requested',
      tone: 'amber',
    },
  ],
  stats: [
    {
      value: '100',
      numericTarget: 100,
      suffix: '%',
      label: 'Ledger-Backed Commission Tracking',
      accent: false,
    },
    {
      value: 'Daily',
      numericTarget: null,
      suffix: '',
      label: 'Automated Accrual Schedule',
      accent: true,
    },
    {
      value: 'Sunday',
      numericTarget: null,
      suffix: '',
      label: 'Dedicated Weekly Withdrawal Window',
      accent: false,
    },
    {
      value: '24',
      numericTarget: 24,
      suffix: 'h',
      label: 'Rolling Transaction Limit Protection',
      accent: true,
    },
  ],
  pillarsLead: 'What guides',
  pillarsHighlight: 'the platform',
  pillarsSubtitle:
    'Each part of the experience is built to make responsibilities, request status and published terms easier to understand.',
  pillars: [
    {
      icon: 'ShieldCheck',
      motif: 'none',
      title: 'Verified Security & RBAC',
      description:
        'Role-based account access and administrator-reviewed onboarding help keep responsibilities clear throughout the platform.',
    },
    {
      icon: 'TrendingUp',
      motif: 'spark',
      title: 'Predictable Daily Commissions',
      description:
        'Each published category shows its cash-in and cash-out commission rates. Verified transactions and earned commissions appear in the agent’s account history.',
    },
    {
      icon: 'Landmark',
      motif: 'sunday',
      title: 'Structured Weekly Withdrawals',
      description:
        'Eligible agents can request a withdrawal on Sunday and follow the review and settlement status from their account.',
      badgeText: 'Opens every Sunday',
    },
    {
      icon: 'FileCheck2',
      motif: 'none',
      title: 'Full Transaction Transparency',
      description:
        'Review transaction submissions, verification decisions, balance changes, commission entries and withdrawal progress in one account history.',
    },
  ],
  workflowLead: 'From registration',
  workflowHighlight: 'to settlement',
  workflowSubtitle:
    'Follow the same simple sequence from agent verification through transaction settlement and eligible withdrawals.',
  workflowSteps: [
    {
      step: '01',
      title: 'Agent Registration & Verification',
      description:
        'Register with your details and National ID (NID). Administrators review and approve qualified accounts before granting portal access.',
    },
    {
      step: '02',
      title: 'Choose a Service Category',
      description:
        'Browse published categories, review cash-in and cash-out rates and transaction limits, then select a category when submitting a transaction.',
    },
    {
      step: '03',
      title: 'Verification & Commission',
      description:
        'Once the transaction is verified, the system applies the category’s saved commission rate and updates your balance and transaction history.',
    },
    {
      step: '04',
      title: 'Sunday Payouts & Ledger Tracking',
      description:
        'Monitor daily accruals, 24-hour transaction limits, and submit weekly withdrawal requests every Sunday from your Agent Portal.',
    },
  ],
  governanceBadge: 'Platform Governance',
  governanceTitle: 'Defined access and accountable review',
  governanceDescription:
    'Administrators manage categories, transaction commission rates and withdrawal requests according to their assigned access. Key actions are recorded for operational review.',
  governanceChecklist: [
    'Admin-verified agent onboarding (NID)',
    'Granular employee permission controls',
    'Verified payment method proof checks',
    'Immutable transaction & audit trail',
  ],
  ctaTitle: 'Ready to get started?',
  ctaDescription:
    'Register to request agent access, or sign in to continue to your account.',
  ctaPrimaryLabel: 'Register as an Agent',
  ctaPrimaryHref: '/register',
  ctaSecondaryLabel: 'Sign In to Portal',
  ctaSecondaryHref: '/login',
};
