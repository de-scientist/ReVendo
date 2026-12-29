import crypto from 'node:crypto';
import {
  AccountManagementType,
  FinancialAccountType,
  NormalBalance,
  Prisma,
} from '@prisma/client';
import type { PrismaService } from '../database/prisma.service';

export type FinanceDbClient = Prisma.TransactionClient | PrismaService;

export const SYSTEM_ACCOUNT_CODES = {
  PAYMENT_CLEARING: '1010',
  MPESA_CLEARING: '1020',
  BANK_CLEARING: '1030',
  REFUND_RECEIVABLE: '1040',
  VENDOR_PAYABLES: '2010',
  VENDOR_PENDING_PAYABLES: '2020',
  CUSTOMER_REFUND_PAYABLES: '2030',
  PAYMENT_PROVIDER_PAYABLES: '2040',
  MARKETPLACE_COMMISSION_REVENUE: '4010',
  PAYMENT_PROCESSING_EXPENSE: '5010',
  REFUND_PROCESSING_EXPENSE: '5020',
} as const;

export interface SystemAccountSeed {
  code: string;
  name: string;
  accountType: FinancialAccountType;
  normalBalance: NormalBalance;
  currency: string;
  managementType: AccountManagementType;
  description: string;
}

export const INITIAL_CHART_OF_ACCOUNTS: readonly SystemAccountSeed[] = [
  {
    code: SYSTEM_ACCOUNT_CODES.PAYMENT_CLEARING,
    name: 'Payment Clearing',
    accountType: FinancialAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Verified captured buyer funds awaiting bank/M-Pesa settlement.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.MPESA_CLEARING,
    name: 'M-Pesa Clearing',
    accountType: FinancialAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'M-Pesa clearing asset account.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.BANK_CLEARING,
    name: 'Bank Clearing',
    accountType: FinancialAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Bank transfer clearing asset account.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.REFUND_RECEIVABLE,
    name: 'Refund Receivable',
    accountType: FinancialAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Recoverable refund amounts from vendors or providers pending policy resolution.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.VENDOR_PAYABLES,
    name: 'Vendor Payables',
    accountType: FinancialAccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Cleared vendor payables eligible for settlement.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.VENDOR_PENDING_PAYABLES,
    name: 'Vendor Pending Payables',
    accountType: FinancialAccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Earned vendor proceeds held pending fulfillment and settlement eligibility.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.CUSTOMER_REFUND_PAYABLES,
    name: 'Customer Refund Payables',
    accountType: FinancialAccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Approved/confirmed customer refund liabilities.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.PAYMENT_PROVIDER_PAYABLES,
    name: 'Payment Provider Payables',
    accountType: FinancialAccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Unallocated or pending-classification payment/provider liabilities.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.MARKETPLACE_COMMISSION_REVENUE,
    name: 'Marketplace Commission Revenue',
    accountType: FinancialAccountType.REVENUE,
    normalBalance: NormalBalance.CREDIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Recognized marketplace commission revenue from order commission snapshots.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.PAYMENT_PROCESSING_EXPENSE,
    name: 'Payment Processing Expense',
    accountType: FinancialAccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Payment provider processing fees absorbed by the marketplace.',
  },
  {
    code: SYSTEM_ACCOUNT_CODES.REFUND_PROCESSING_EXPENSE,
    name: 'Refund Processing Expense',
    accountType: FinancialAccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    currency: 'KES',
    managementType: AccountManagementType.SYSTEM_MANAGED,
    description: 'Refund processing fees absorbed by the marketplace.',
  },
];

export function generateFinanceRef(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

/**
 * Fail-closed payout live execution check.
 * In Phase 6.8, live payouts are strictly disabled regardless of runtime mutations.
 */
export function isLivePayoutsEnabled(): boolean {
  return false;
}
