import { Injectable } from '@nestjs/common';
import type {
  BankTransferAdminVerificationInput,
  BankTransferDeclarationInput,
  BankTransferVerificationAdapter,
  ProviderVerificationResult,
} from './payment-provider.interface';

/**
 * Manual Bank Transfer Verification Adapter.
 * Buyer declaration is NEVER proof of payment; only an authorized admin recording
 * verified bank statement evidence may confirm funds.
 */
@Injectable()
export class ManualBankTransferVerificationAdapter implements BankTransferVerificationAdapter {
  readonly provider = 'BANK_MANUAL' as const;

  createDeclarationMeta(input: BankTransferDeclarationInput): Record<string, unknown> {
    return {
      rail: 'BANK_TRANSFER',
      buyerDeclaredReference: input.buyerDeclaredReference,
      buyerNote: input.buyerNote ?? null,
      declaredAt: new Date().toISOString(),
      requiresAdminVerification: true,
    };
  }

  evaluateAdminVerification(input: BankTransferAdminVerificationInput): ProviderVerificationResult {
    if (input.decision === 'REJECT') {
      return {
        verified: true,
        outcome: 'FAILED',
        reason: `Bank transfer rejected by admin: ${input.reason}`,
        providerTransactionRef: input.bankReference,
        corroboratedByQuery: false,
      };
    }

    if (input.currency !== 'KES') {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: 'Unsupported currency for bank transfer verification.',
        corroboratedByQuery: false,
      };
    }

    if (input.verifiedAmountMinor !== input.expectedAmountMinor) {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: `Verified bank amount (${input.verifiedAmountMinor.toString()}) does not match expected amount (${input.expectedAmountMinor.toString()}).`,
        providerTransactionRef: input.bankReference,
        verifiedAmountMinor: input.verifiedAmountMinor,
        verifiedCurrency: input.currency,
        corroboratedByQuery: false,
      };
    }

    return {
      verified: true,
      outcome: 'SUCCEEDED',
      reason: `Bank transfer verified by finance admin (${input.adminUserId}): ${input.reason}`,
      providerTransactionRef: input.bankReference,
      verifiedAmountMinor: input.verifiedAmountMinor,
      verifiedCurrency: input.currency,
      corroboratedByQuery: false,
    };
  }
}
