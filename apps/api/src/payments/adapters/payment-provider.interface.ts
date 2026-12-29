import type {
  PaymentEnvironment,
  PaymentMethod,
  PaymentProvider,
} from '@revendo/contracts';

export interface ProviderInitiateInput {
  environment: PaymentEnvironment;
  paymentIntentId: string;
  paymentAttemptId: string;
  checkoutGroupId: string;
  orderNumber: string;
  referenceCode: string;
  merchantReference: string;
  amountMinor: bigint;
  currency: 'KES';
  paymentMethod: PaymentMethod;
  normalizedPhone?: string;
  maskedPayerRef?: string;
  buyerDeclaredReference?: string;
  simulateOutcome?: 'SUCCEED' | 'FAIL' | 'PENDING';
}

export interface ProviderInitiateResult {
  accepted: boolean;
  attemptStatus: 'INITIATED' | 'AWAITING_PROVIDER' | 'FAILED' | 'UNKNOWN';
  providerRequestId?: string;
  providerMerchantRequestId?: string;
  providerTransactionRef?: string;
  failureCode?: string;
  failureDescription?: string;
  sanitizedMeta?: Record<string, unknown>;
  /**
   * Simulation provider may produce immediate deterministic provider evidence
   * that still flows through the PaymentEvent + verification pipeline.
   */
  immediateEvent?: NormalizedProviderEvent;
}

export interface ProviderVerifyInput {
  environment: PaymentEnvironment;
  merchantReference: string;
  providerRequestId?: string | null;
  providerTransactionRef?: string | null;
  expectedAmountMinor: bigint;
  expectedCurrency: 'KES';
  eventAmountMinor?: bigint | null;
  eventCurrency?: string | null;
  eventOutcome: 'SUCCEEDED' | 'FAILED' | 'REVERSED' | 'UNKNOWN';
  corroborateWithProvider?: boolean;
}

export interface ProviderVerificationResult {
  verified: boolean;
  outcome: 'SUCCEEDED' | 'FAILED' | 'REVERSED' | 'UNKNOWN' | 'REJECTED';
  reason: string;
  providerTransactionRef?: string;
  verifiedAmountMinor?: bigint;
  verifiedCurrency?: string;
  corroboratedByQuery: boolean;
}

export interface ProviderQueryInput {
  environment: PaymentEnvironment;
  merchantReference: string;
  providerRequestId: string;
}

export interface ProviderQueryResult {
  reachable: boolean;
  outcome: 'SUCCEEDED' | 'FAILED' | 'PENDING' | 'UNKNOWN';
  resultCode?: string;
  resultDesc?: string;
  providerTransactionRef?: string;
  amountMinor?: bigint;
  currency?: string;
}

export interface ProviderEventParseInput {
  environment: PaymentEnvironment;
  rawBody: unknown;
}

export interface NormalizedProviderEvent {
  provider: PaymentProvider;
  providerEventId: string;
  eventType: string;
  outcome: 'SUCCEEDED' | 'FAILED' | 'REVERSED' | 'UNKNOWN';
  providerRequestId?: string;
  providerMerchantRequestId?: string;
  providerTransactionRef?: string;
  merchantReference?: string;
  accountReference?: string;
  amountMinor?: bigint;
  currency?: string;
  maskedPayerRef?: string;
  providerTimestamp?: Date;
  failureCode?: string;
  failureDescription?: string;
  sanitizedPayload: Record<string, unknown>;
}

export interface ProviderReconcileInput {
  environment: PaymentEnvironment;
  providerRequestId?: string | null;
  providerTransactionRef?: string | null;
  merchantReference: string;
  expectedAmountMinor: bigint;
  expectedCurrency: 'KES';
}

export interface ProviderReconcileResult {
  status: 'MATCHED_SUCCEEDED' | 'MATCHED_FAILED' | 'PENDING' | 'MISMATCH' | 'UNREACHABLE';
  summary: string;
  observedAmountMinor?: bigint;
  providerTransactionRef?: string;
}

export interface PaymentProviderAdapter {
  readonly provider: PaymentProvider;
  readonly supportedMethods: readonly PaymentMethod[];

  initiatePayment(input: ProviderInitiateInput): Promise<ProviderInitiateResult>;
  verifyPayment(input: ProviderVerifyInput): Promise<ProviderVerificationResult>;
  queryTransaction(input: ProviderQueryInput): Promise<ProviderQueryResult>;
  processProviderEvent(input: ProviderEventParseInput): Promise<NormalizedProviderEvent>;
  reconcileTransaction(input: ProviderReconcileInput): Promise<ProviderReconcileResult>;
}

export interface PaybillIntakeInput {
  providerTransactionRef: string;
  accountReference: string;
  amountMinor: bigint;
  currency: 'KES';
  receivingShortcode: string;
  transactionTimestamp: Date;
  maskedPayerRef?: string;
}

export interface PaybillReconciliationAdapter {
  readonly provider: PaymentProvider;
  normalizePaybillNotification(input: PaybillIntakeInput): NormalizedProviderEvent;
}

export interface BankTransferDeclarationInput {
  paymentIntentId: string;
  paymentAttemptId: string;
  merchantReference: string;
  buyerDeclaredReference: string;
  amountMinor: bigint;
  currency: 'KES';
  buyerNote?: string;
}

export interface BankTransferAdminVerificationInput {
  decision: 'VERIFY' | 'REJECT';
  bankReference: string;
  verifiedAmountMinor: bigint;
  currency: 'KES';
  expectedAmountMinor: bigint;
  adminUserId: string;
  reason: string;
}

export interface BankTransferVerificationAdapter {
  readonly provider: PaymentProvider;
  createDeclarationMeta(input: BankTransferDeclarationInput): Record<string, unknown>;
  evaluateAdminVerification(input: BankTransferAdminVerificationInput): ProviderVerificationResult;
}
