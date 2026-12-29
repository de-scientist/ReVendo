import crypto from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import {
  PaymentAllocationStatus,
  PaymentAttemptStatus,
  PaymentEnvironment,
  PaymentEventProcessingStatus,
  PaymentEventVerificationStatus,
  PaymentIntentStatus,
  PaymentProvider,
  PaymentReconciliationIssueType,
  PaymentReconciliationStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { FinancialPostingService } from '../finance/financial-posting.service';
import type {
  NormalizedProviderEvent,
  PaymentProviderAdapter,
} from './adapters/payment-provider.interface';
import { MpesaDarajaSandboxProvider } from './adapters/mpesa-daraja-sandbox.provider';
import { SimulationPaymentProvider } from './adapters/simulation-payment.provider';
import { PaymentAllocationService } from './payment-allocation.service';

export interface EventProcessResult {
  paymentEventId: string;
  duplicate: boolean;
  matched: boolean;
  processingStatus: PaymentEventProcessingStatus;
  verificationStatus: PaymentEventVerificationStatus;
  resultMessage: string;
}

@Injectable()
export class PaymentEventProcessorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly simulationProvider: SimulationPaymentProvider,
    private readonly darajaSandboxProvider: MpesaDarajaSandboxProvider,
    private readonly allocationService: PaymentAllocationService,
    @Optional() private readonly financialPosting?: FinancialPostingService,
  ) {}

  private getAdapter(provider: PaymentProvider): PaymentProviderAdapter {
    if (provider === PaymentProvider.SIMULATION) {
      return this.simulationProvider;
    }
    return this.darajaSandboxProvider;
  }

  private computePayloadDigest(payload: Record<string, unknown>): string {
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  /**
   * Persist-first durable event ingestion and verification pipeline.
   * Never overwrites existing PaymentEvent evidence.
   */
  async ingestAndProcessEvent(
    event: NormalizedProviderEvent,
    environment: PaymentEnvironment,
    options?: { corroborateWithProvider?: boolean; actorUserId?: string },
  ): Promise<EventProcessResult> {
    const digest = this.computePayloadDigest(event.sanitizedPayload);

    // 1. Persist immutable PaymentEvent BEFORE business processing
    let persistedEventId: string;
    try {
      const created = await this.prisma.paymentEvent.create({
        data: {
          environment,
          provider: event.provider as PaymentProvider,
          providerEventId: event.providerEventId,
          providerTransactionRef: event.providerTransactionRef ?? null,
          providerRequestId: event.providerRequestId ?? null,
          merchantReference: event.merchantReference ?? null,
          eventType: event.eventType,
          verificationStatus: PaymentEventVerificationStatus.UNVERIFIED,
          processingStatus: PaymentEventProcessingStatus.RECEIVED,
          amountMinor: event.amountMinor ?? null,
          currency: event.currency ?? null,
          sanitizedPayload: event.sanitizedPayload as Prisma.InputJsonValue,
          payloadDigest: digest,
          providerTimestamp: event.providerTimestamp ?? null,
        },
        select: { id: true },
      });
      persistedEventId = created.id;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const existing = await this.prisma.paymentEvent.findUnique({
          where: {
            provider_providerEventId: {
              provider: event.provider as PaymentProvider,
              providerEventId: event.providerEventId,
            },
          },
          select: { id: true, processingStatus: true, verificationStatus: true },
        });
        return {
          paymentEventId: existing?.id ?? 'duplicate',
          duplicate: true,
          matched: true,
          processingStatus: PaymentEventProcessingStatus.IGNORED_DUPLICATE,
          verificationStatus:
            existing?.verificationStatus ?? PaymentEventVerificationStatus.UNVERIFIED,
          resultMessage: 'Duplicate provider event safely ignored.',
        };
      }
      throw err;
    }

    // 2. Correlate PaymentAttempt / PaymentIntent
    const attempt = await this.correlateAttempt(event);
    if (!attempt) {
      // Paybill or unmatched callback: retain evidence, never allocate, expose to admin.
      const intentByRef = event.accountReference
        ? await this.prisma.paymentIntent.findFirst({
            where: {
              OR: [
                { referenceCode: event.accountReference },
                { checkoutGroup: { orderNumber: event.accountReference } },
              ],
            },
            select: { id: true, checkoutGroupId: true },
          })
        : null;

      await this.prisma.$transaction(async (tx) => {
        await tx.paymentEvent.update({
          where: { id: persistedEventId },
          data: {
            paymentIntentId: intentByRef?.id ?? null,
            verificationStatus: PaymentEventVerificationStatus.UNMATCHED,
            processingStatus: PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
            processingResult: 'No matching PaymentAttempt found; retained for admin reconciliation.',
            processedAt: new Date(),
          },
        });

        await tx.paymentReconciliationRecord.create({
          data: {
            environment,
            issueType: PaymentReconciliationIssueType.UNMATCHED_PAYMENT,
            status: PaymentReconciliationStatus.OPEN,
            provider: event.provider as PaymentProvider,
            paymentIntentId: intentByRef?.id ?? null,
            paymentEventId: persistedEventId,
            checkoutGroupId: intentByRef?.checkoutGroupId ?? null,
            providerTransactionRef: event.providerTransactionRef ?? null,
            observedAmountMinor: event.amountMinor ?? null,
            currency: event.currency ?? 'KES',
            summary: `Unmatched ${event.provider} event (${event.eventType}) ref=${event.providerTransactionRef ?? event.accountReference ?? 'none'}.`,
            details: event.sanitizedPayload as Prisma.InputJsonValue,
          },
        });
      });

      return {
        paymentEventId: persistedEventId,
        duplicate: false,
        matched: false,
        processingStatus: PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
        verificationStatus: PaymentEventVerificationStatus.UNMATCHED,
        resultMessage: 'Unmatched payment evidence persisted for administrator investigation.',
      };
    }

    // Link event to correlated intent + attempt immediately
    await this.prisma.paymentEvent.update({
      where: { id: persistedEventId },
      data: {
        paymentIntentId: attempt.paymentIntentId,
        paymentAttemptId: attempt.id,
      },
    });

    // 3. Verify provider evidence outside DB transaction (may call stkpushquery)
    const adapter = this.getAdapter(event.provider as PaymentProvider);
    const verification = await adapter.verifyPayment({
      environment: environment as never,
      merchantReference: attempt.merchantReference,
      providerRequestId: attempt.providerRequestId,
      providerTransactionRef: event.providerTransactionRef ?? attempt.providerTransactionRef,
      expectedAmountMinor: attempt.amountMinor,
      expectedCurrency: 'KES',
      eventAmountMinor: event.amountMinor ?? null,
      eventCurrency: event.currency ?? null,
      eventOutcome: event.outcome,
      corroborateWithProvider: options?.corroborateWithProvider ?? false,
    });

    // 4. Apply state transitions transactionally
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedIntents = await tx.$queryRaw<
        Array<{ id: string; status: string; checkoutGroupId: string; amountMinor: bigint }>
      >`
        SELECT "id", "status"::text AS "status", "checkoutGroupId", "amountMinor"
        FROM "PaymentIntent"
        WHERE "id" = ${attempt.paymentIntentId}
        FOR UPDATE
      `;
      const intent = lockedIntents[0];
      if (!intent) {
        throw new Error('Correlated PaymentIntent missing');
      }

      // Check duplicate providerTransactionRef on another attempt
      if (event.providerTransactionRef) {
        const refConflict = await tx.paymentAttempt.findFirst({
          where: {
            provider: event.provider as PaymentProvider,
            providerTransactionRef: event.providerTransactionRef,
            id: { not: attempt.id },
          },
          select: { id: true },
        });
        if (refConflict) {
          await tx.paymentEvent.update({
            where: { id: persistedEventId },
            data: {
              verificationStatus: PaymentEventVerificationStatus.REJECTED,
              processingStatus: PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
              processingResult: 'Duplicate providerTransactionRef detected across attempts.',
              processedAt: now,
            },
          });
          await tx.paymentReconciliationRecord.create({
            data: {
              environment,
              issueType: PaymentReconciliationIssueType.DUPLICATE_PAYMENT,
              status: PaymentReconciliationStatus.OPEN,
              provider: event.provider as PaymentProvider,
              paymentIntentId: intent.id,
              paymentAttemptId: attempt.id,
              paymentEventId: persistedEventId,
              checkoutGroupId: intent.checkoutGroupId,
              providerTransactionRef: event.providerTransactionRef,
              expectedAmountMinor: intent.amountMinor,
              observedAmountMinor: event.amountMinor ?? null,
              currency: event.currency ?? 'KES',
              summary: `Duplicate providerTransactionRef ${event.providerTransactionRef} detected.`,
            },
          });
          return {
            paymentEventId: persistedEventId,
            duplicate: false,
            matched: true,
            processingStatus: PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
            verificationStatus: PaymentEventVerificationStatus.REJECTED,
            resultMessage: 'Duplicate provider transaction reference flagged for reconciliation.',
          };
        }
      }

      // Out-of-order / duplicate protection when PaymentIntent is already SUCCEEDED
      if (intent.status === PaymentIntentStatus.SUCCEEDED) {
        if (verification.outcome === 'REVERSED') {
          await tx.paymentIntent.update({
            where: { id: intent.id },
            data: { status: PaymentIntentStatus.REVERSED },
          });
          await tx.checkoutGroup.update({
            where: { id: intent.checkoutGroupId },
            data: { paymentStatus: 'REVERSED' },
          });
          await tx.paymentAllocation.updateMany({
            where: { paymentIntentId: intent.id, status: PaymentAllocationStatus.ALLOCATED },
            data: { status: PaymentAllocationStatus.REVERSED, reversedAt: now },
          });
          await tx.paymentReconciliationRecord.create({
            data: {
              environment,
              issueType: PaymentReconciliationIssueType.REVERSAL_RECEIVED,
              status: PaymentReconciliationStatus.OPEN,
              provider: event.provider as PaymentProvider,
              paymentIntentId: intent.id,
              paymentAttemptId: attempt.id,
              paymentEventId: persistedEventId,
              checkoutGroupId: intent.checkoutGroupId,
              providerTransactionRef: event.providerTransactionRef ?? null,
              expectedAmountMinor: intent.amountMinor,
              observedAmountMinor: event.amountMinor ?? null,
              currency: event.currency ?? 'KES',
              summary: 'Provider reversal received for previously SUCCEEDED payment.',
            },
          });
          await tx.paymentEvent.update({
            where: { id: persistedEventId },
            data: {
              verificationStatus: PaymentEventVerificationStatus.VERIFIED,
              processingStatus: PaymentEventProcessingStatus.PROCESSED,
              processingResult: 'Reversal applied; allocations marked REVERSED and flagged for review.',
              processedAt: now,
            },
          });
          await tx.auditLog.create({
            data: {
              actorId: options?.actorUserId ?? null,
              action: 'PAYMENT_REVERSAL_RECORDED',
              entityType: 'PaymentIntent',
              entityId: intent.id,
              after: {
                checkoutGroupId: intent.checkoutGroupId,
                providerTransactionRef: event.providerTransactionRef ?? null,
                inventoryReleased: false,
              },
            },
          });

          if (this.financialPosting) {
            await this.financialPosting.recordPaymentReversal(tx, {
              paymentIntentId: intent.id,
              currency: event.currency ?? 'KES',
              expectedAmountMinor: intent.amountMinor,
              observedAmountMinor: event.amountMinor ?? null,
              providerTransactionRef: event.providerTransactionRef ?? null,
              actorUserId: options?.actorUserId ?? null,
              actorRole: 'PROVIDER_WEBHOOK',
            });
          }

          return {
            paymentEventId: persistedEventId,
            duplicate: false,
            matched: true,
            processingStatus: PaymentEventProcessingStatus.PROCESSED,
            verificationStatus: PaymentEventVerificationStatus.VERIFIED,
            resultMessage: 'Payment reversal recorded.',
          };
        }

        const isDifferentSuccessRef =
          verification.outcome === 'SUCCEEDED' &&
          event.providerTransactionRef &&
          attempt.providerTransactionRef &&
          event.providerTransactionRef !== attempt.providerTransactionRef;

        if (isDifferentSuccessRef || (verification.outcome === 'SUCCEEDED' && attempt.status !== PaymentAttemptStatus.SUCCEEDED)) {
          await tx.paymentReconciliationRecord.create({
            data: {
              environment,
              issueType: PaymentReconciliationIssueType.DUPLICATE_PAYMENT,
              status: PaymentReconciliationStatus.OPEN,
              provider: event.provider as PaymentProvider,
              paymentIntentId: intent.id,
              paymentAttemptId: attempt.id,
              paymentEventId: persistedEventId,
              checkoutGroupId: intent.checkoutGroupId,
              providerTransactionRef: event.providerTransactionRef ?? null,
              expectedAmountMinor: intent.amountMinor,
              observedAmountMinor: event.amountMinor ?? null,
              currency: event.currency ?? 'KES',
              summary: 'Additional successful payment received for already-paid CheckoutGroup.',
            },
          });
        }

        await tx.paymentEvent.update({
          where: { id: persistedEventId },
          data: {
            verificationStatus: verification.verified
              ? PaymentEventVerificationStatus.VERIFIED
              : PaymentEventVerificationStatus.REJECTED,
            processingStatus: PaymentEventProcessingStatus.IGNORED_DUPLICATE,
            processingResult:
              'PaymentIntent already SUCCEEDED; stale or duplicate event did not double-allocate.',
            processedAt: now,
          },
        });

        return {
          paymentEventId: persistedEventId,
          duplicate: true,
          matched: true,
          processingStatus: PaymentEventProcessingStatus.IGNORED_DUPLICATE,
          verificationStatus: verification.verified
            ? PaymentEventVerificationStatus.VERIFIED
            : PaymentEventVerificationStatus.REJECTED,
          resultMessage: 'PaymentIntent already SUCCEEDED; duplicate/stale event ignored.',
        };
      }

      // Verification rejected (e.g. amount mismatch or STK Query contradiction)
      if (!verification.verified || verification.outcome === 'REJECTED') {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: PaymentAttemptStatus.REQUIRES_RECONCILIATION,
            lastProviderUpdateAt: now,
            failureCode: 'VERIFICATION_REJECTED',
            failureDescription: verification.reason.slice(0, 255),
          },
        });
        await tx.paymentIntent.update({
          where: { id: intent.id },
          data: { status: PaymentIntentStatus.REQUIRES_RECONCILIATION },
        });
        await tx.checkoutGroup.update({
          where: { id: intent.checkoutGroupId },
          data: { paymentStatus: 'REQUIRES_RECONCILIATION' },
        });
        await tx.paymentReconciliationRecord.create({
          data: {
            environment,
            issueType: PaymentReconciliationIssueType.AMOUNT_MISMATCH,
            status: PaymentReconciliationStatus.OPEN,
            provider: event.provider as PaymentProvider,
            paymentIntentId: intent.id,
            paymentAttemptId: attempt.id,
            paymentEventId: persistedEventId,
            checkoutGroupId: intent.checkoutGroupId,
            providerTransactionRef: event.providerTransactionRef ?? null,
            expectedAmountMinor: attempt.amountMinor,
            observedAmountMinor: event.amountMinor ?? null,
            currency: event.currency ?? 'KES',
            summary: verification.reason.slice(0, 255),
          },
        });
        await tx.paymentEvent.update({
          where: { id: persistedEventId },
          data: {
            verificationStatus: PaymentEventVerificationStatus.REJECTED,
            processingStatus: PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
            processingResult: verification.reason.slice(0, 255),
            processedAt: now,
          },
        });

        return {
          paymentEventId: persistedEventId,
          duplicate: false,
          matched: true,
          processingStatus: PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
          verificationStatus: PaymentEventVerificationStatus.REJECTED,
          resultMessage: verification.reason,
        };
      }

      // Verified FAILED outcome
      if (verification.outcome === 'FAILED') {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: PaymentAttemptStatus.FAILED,
            lastProviderUpdateAt: now,
            failureCode: event.failureCode ?? 'PROVIDER_FAILED',
            failureDescription: (event.failureDescription ?? verification.reason).slice(0, 255),
          },
        });
        await tx.paymentIntent.update({
          where: { id: intent.id },
          data: { status: PaymentIntentStatus.FAILED },
        });
        await tx.checkoutGroup.update({
          where: { id: intent.checkoutGroupId },
          data: { paymentStatus: 'FAILED' },
        });
        await tx.paymentEvent.update({
          where: { id: persistedEventId },
          data: {
            verificationStatus: PaymentEventVerificationStatus.VERIFIED,
            processingStatus: PaymentEventProcessingStatus.PROCESSED,
            processingResult: 'Verified payment failure recorded.',
            processedAt: now,
          },
        });

        return {
          paymentEventId: persistedEventId,
          duplicate: false,
          matched: true,
          processingStatus: PaymentEventProcessingStatus.PROCESSED,
          verificationStatus: PaymentEventVerificationStatus.VERIFIED,
          resultMessage: 'Payment failure verified and recorded.',
        };
      }

      // Verified SUCCEEDED outcome -> allocate atomically
      const alloc = await this.allocationService.allocateVerifiedPayment(tx, {
        paymentIntentId: intent.id,
        paymentAttemptId: attempt.id,
        paymentEventId: persistedEventId,
        providerTransactionRef: verification.providerTransactionRef ?? event.providerTransactionRef,
        verifiedAmountMinor: verification.verifiedAmountMinor ?? attempt.amountMinor,
        verifiedCurrency: verification.verifiedCurrency ?? attempt.currency,
        actorType: event.provider === PaymentProvider.SIMULATION ? 'SIMULATION' : 'PROVIDER_WEBHOOK',
        actorUserId: options?.actorUserId,
        now,
      });

      await tx.paymentEvent.update({
        where: { id: persistedEventId },
        data: {
          verificationStatus: PaymentEventVerificationStatus.VERIFIED,
          processingStatus: alloc.allocated
            ? PaymentEventProcessingStatus.PROCESSED
            : PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
          processingResult: alloc.reason.slice(0, 255),
          processedAt: now,
        },
      });

      return {
        paymentEventId: persistedEventId,
        duplicate: false,
        matched: true,
        processingStatus: alloc.allocated
          ? PaymentEventProcessingStatus.PROCESSED
          : PaymentEventProcessingStatus.REQUIRES_RECONCILIATION,
        verificationStatus: PaymentEventVerificationStatus.VERIFIED,
        resultMessage: alloc.reason,
      };
    });
  }

  private async correlateAttempt(event: NormalizedProviderEvent) {
    if (event.providerRequestId) {
      const byReq = await this.prisma.paymentAttempt.findUnique({
        where: { providerRequestId: event.providerRequestId },
      });
      if (byReq) return byReq;
    }
    if (event.merchantReference) {
      const byMerchant = await this.prisma.paymentAttempt.findUnique({
        where: { merchantReference: event.merchantReference },
      });
      if (byMerchant) return byMerchant;
    }
    if (event.providerTransactionRef) {
      const byTxn = await this.prisma.paymentAttempt.findFirst({
        where: {
          provider: event.provider as PaymentProvider,
          providerTransactionRef: event.providerTransactionRef,
        },
      });
      if (byTxn) return byTxn;
    }
    if (event.accountReference) {
      const intent = await this.prisma.paymentIntent.findFirst({
        where: {
          OR: [
            { referenceCode: event.accountReference },
            { checkoutGroup: { orderNumber: event.accountReference } },
          ],
        },
        include: {
          attempts: {
            where: { paymentMethod: 'MPESA_PAYBILL' },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      });
      if (intent?.attempts[0]) {
        return intent.attempts[0];
      }
    }
    return null;
  }
}
