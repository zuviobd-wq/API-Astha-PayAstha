export enum InvestmentStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum PlanStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum PaymentMethodType {
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  ROCKET = 'ROCKET',
  BANK_TRANSFER = 'BANK_TRANSFER',
  BANK_CARD = 'BANK_CARD',
  CASH_PAYMENT = 'CASH_PAYMENT',
}

export enum CommissionStatus {
  PENDING = 'PENDING',
  AVAILABLE = 'AVAILABLE',
  WITHDRAWN = 'WITHDRAWN',
  REVERSED = 'REVERSED',
}

export enum CommissionModelType {
  FIXED = 'FIXED',
  TRANSACTION = 'TRANSACTION',
}

export enum LedgerEntryType {
  COMMISSION_CREDIT = 'COMMISSION_CREDIT',
  WITHDRAWAL_HOLD = 'WITHDRAWAL_HOLD',
  WITHDRAWAL_RELEASE = 'WITHDRAWAL_RELEASE',
  WITHDRAWAL_DEBIT = 'WITHDRAWAL_DEBIT',
  REVERSAL_DEBIT = 'REVERSAL_DEBIT',
}

export enum WithdrawalStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
}

export enum AgentTransactionStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  REVERSED = 'REVERSED',
}

export enum AgentTransactionType {
  SEND_MONEY = 'SEND_MONEY',
  CASH_OUT = 'CASH_OUT',
}

export enum AgentPayoutMethod {
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  ROCKET = 'ROCKET',
  BANK_TRANSFER = 'BANK_TRANSFER',
}

export enum MfsChannelCode {
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  ROCKET = 'ROCKET',
}

export enum MfsTransactionType {
  CASH_IN = 'CASH_IN',
  CASH_OUT = 'CASH_OUT',
}

export enum MfsTransactionStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  REJECTED = 'REJECTED',
  REVERSED = 'REVERSED',
  REFUNDED = 'REFUNDED',
}

export enum MfsVerificationStatus {
  UNVERIFIED = 'UNVERIFIED',
  VERIFIED = 'VERIFIED',
  FAILED = 'FAILED',
  REVERSED = 'REVERSED',
}

export enum MfsLimitMode {
  COMBINED = 'COMBINED',
  SEPARATE = 'SEPARATE',
}

export enum MfsLimitResetPolicy {
  CALENDAR_DAY = 'CALENDAR_DAY',
  ROLLING_24H = 'ROLLING_24H',
}
