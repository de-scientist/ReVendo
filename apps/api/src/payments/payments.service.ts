import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CheckoutGroupStatus,
  InventoryReservationStatus,
  PaymentAttemptStatus,
  PaymentIntent,
  PaymentIntentStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentReconciliationIssueType,
  PaymentReconciliationStatus,
  Prisma,
} from '@prisma/client';
import {
  bigIntToMinorUnits,
  BuyerPaymentHistoryResponse,
  CheckoutGroupPaymentStatusResponse,
  InitiatePaymentRequest,
  InitiatePaymentRequestSchema,
  InitiatePaymentResponse,
  normalizeKenyaPhone,
  PaginationInputSchema,
  PaymentAttemptSummary,
  PaymentIntentSummary,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import { ManualBankTransferVerificationAdapter } from './adapters/bank-transfer-verification.adapter';
import { MpesaDarajaSandboxProvider } from './adapters/mpesa-daraja-sandbox.provider';
import { SimulationPaymentProvider } from './adapters/simulation-payment.provider';
import { PaymentConfigService } from './payment-config.service';
import { PaymentEventProcessorService } from './payment-event-processor.service';
import {
  mapPaymentAllocation,
  mapPaymentAttempt,
  mapPaymentIntent,
} from './payments.mapper';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly paymentConfig: PaymentConfigService,
    private readonly simulationProvider: SimulationPaymentProvider,
    private readonly darajaSandbox: MpesaDarajaSandboxProvider,
    private readonly bankAdapter: ManualBankTransferVerificationAdapter,
    private readonly eventProcessor: PaymentEventProcessorService,
  ) {}

  private buildStatusMessage(
    orderStatus: string,
    paymentStatus: string,
    intent: { status: PaymentIntentStatus; selectedMethod: PaymentMethod } | null,
    latestAttempt: { status: PaymentAttemptStatus; paymentMethod: PaymentMethod } | null,
  ): string {
    if (paymentStatus === 'PAID' || intent?.status === PaymentIntentStatus.SUCCEEDED) {
      return 'Payment confirmed and allocated.';
    }
    if (
      paymentStatus === 'REQUIRES_RECONCILIATION' ||
      intent?.status === PaymentIntentStatus.REQUIRES_RECONCILIATION
    ) {
      return 'Payment requires reconciliation. Our finance team will review the recorded evidence.';
    }
    if (paymentStatus === 'REVERSED' || intent?.status === PaymentIntentStatus.REVERSED) {
      return 'Payment reversal recorded. Order is held for administrative review.';
    }
    if (orderStatus === CheckoutGroupStatus.EXPIRED) {
      return 'Inventory reservation expired before payment confirmation.';
    }
    if (orderStatus === CheckoutGroupStatus.CANCELLED) {
      return 'Order was cancelled.';
    }
    if (latestAttempt?.status === PaymentAttemptStatus.AWAITING_PROVIDER) {
      if (latestAttempt.paymentMethod === PaymentMethod.MPESA_STK) {
        return 'Payment request sent. Awaiting M-Pesa confirmation on your phone.';
      }
      if (latestAttempt.paymentMethod === PaymentMethod.BANK_TRANSFER) {
        return 'Bank transfer reference recorded. Awaiting authorized finance verification.';
      }
      if (latestAttempt.paymentMethod === PaymentMethod.MPESA_PAYBILL) {
        return 'Awaiting Paybill transfer confirmation.';
      }
    }
    if (latestAttempt?.status === PaymentAttemptStatus.UNKNOWN) {
      return 'Payment verification in progress. Please refresh status before retrying.';
    }
    if (latestAttempt?.status === PaymentAttemptStatus.FAILED) {
      return 'Payment could not be completed. You may initiate a new attempt if your reservation is still active.';
    }
    return 'Awaiting payment initiation.';
  }

  async getCheckoutGroupPaymentStatus(
    buyerUserId: string,
    checkoutGroupId: string,
  ): Promise<CheckoutGroupPaymentStatusResponse> {
    const group = await this.prisma.checkoutGroup.findUnique({
      where: { id: checkoutGroupId },
      include: {
        paymentIntent: {
          include: {
            attempts: { orderBy: { createdAt: 'desc' } },
            allocations: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });

    if (!group) {
      throw new NotFoundException('Checkout group not found');
    }
    if (group.buyerUserId !== buyerUserId) {
      throw new ForbiddenException('You do not have access to this checkout group');
    }

    const activeEnvironment = this.paymentConfig.getActiveEnvironment();
    const commercialReadiness = this.paymentConfig.evaluateCommercialReadiness(group);
    const availableMethods = this.paymentConfig.getAvailableMethods(activeEnvironment);
    const intent = group.paymentIntent;
    const attempts = intent?.attempts ?? [];
    const allocations = intent?.allocations ?? [];

    return {
      checkoutGroupId: group.id,
      orderNumber: group.orderNumber,
      orderStatus: group.status,
      paymentStatus: group.paymentStatus,
      currency: group.currency as 'KES',
      payableAmountMinor: bigIntToMinorUnits(
        group.merchandiseSubtotalMinor,
      ) as CheckoutGroupPaymentStatusResponse['payableAmountMinor'],
      reservationExpiresAt: group.reservationExpiresAt.toISOString(),
      activeEnvironment,
      commercialReadiness,
      availableMethods,
      paymentIntent: intent ? mapPaymentIntent(intent) : null,
      attempts: attempts.map(mapPaymentAttempt),
      allocations: allocations.map(mapPaymentAllocation),
      statusMessage: this.buildStatusMessage(
        group.status,
        group.paymentStatus,
        intent,
        attempts[0] ?? null,
      ),
    };
  }

  async initiatePayment(
    buyerUserId: string,
    rawBody: unknown,
    idempotencyKeyHeader?: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ): Promise<InitiatePaymentResponse> {
    const parsed = InitiatePaymentRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid payment initiation request',
      );
    }
    const dto: InitiatePaymentRequest = parsed.data;

    const idempotencyKey = idempotencyKeyHeader?.trim();
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 80) {
      throw new BadRequestException('Idempotency-Key header (8-80 chars) is required');
    }

    const scopedKey = `pay:${crypto
      .createHash('sha256')
      .update(`${buyerUserId}:${dto.checkoutGroupId}:${idempotencyKey}`)
      .digest('hex')
      .slice(0, 64)}`;

    // Check idempotency key
    const existingIdem = await this.prisma.idempotencyKey.findUnique({
      where: { key: scopedKey },
    });
    if (existingIdem) {
      if (existingIdem.statusCode && existingIdem.response) {
        return existingIdem.response as unknown as InitiatePaymentResponse;
      }
      throw new ConflictException('A payment initiation with this Idempotency-Key is in progress.');
    }

    await this.prisma.idempotencyKey.create({
      data: {
        key: scopedKey,
        ownerType: 'PAYMENT_INIT',
        ownerId: buyerUserId,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    try {
      const activeEnvironment = this.paymentConfig.getActiveEnvironment();
      const availableMethods = this.paymentConfig.getAvailableMethods(activeEnvironment);
      const methodConfig = availableMethods.find((m) => m.method === dto.paymentMethod);
      if (!methodConfig || !methodConfig.enabled) {
        throw new BadRequestException(
          methodConfig?.disabledReason ?? `Payment method ${dto.paymentMethod} is unavailable.`,
        );
      }

      let normalizedPhone: string | undefined;
      let maskedPayerRef: string | undefined;
      if (dto.paymentMethod === 'MPESA_STK') {
        const norm = normalizeKenyaPhone(dto.phoneNumber ?? '');
        if (!norm) {
          throw new BadRequestException('Invalid Kenyan M-Pesa phone number.');
        }
        normalizedPhone = norm;
        maskedPayerRef = this.darajaSandbox.maskKenyanPhone(norm);
      }

      const now = new Date();
      const provider: PaymentProvider =
        dto.paymentMethod === 'SIMULATION'
          ? PaymentProvider.SIMULATION
          : dto.paymentMethod === 'BANK_TRANSFER'
            ? PaymentProvider.BANK_MANUAL
            : PaymentProvider.MPESA_DARAJA;

      // 1. Validate CheckoutGroup, ownership, readiness, reservation & persist PaymentIntent + PaymentAttempt BEFORE calling provider
      const prepared = await this.prisma.$transaction(async (tx) => {
        const group = await tx.checkoutGroup.findUnique({
          where: { id: dto.checkoutGroupId },
          include: {
            reservations: true,
            paymentIntent: {
              include: { attempts: { orderBy: { createdAt: 'desc' } } },
            },
          },
        });

        if (!group) {
          throw new NotFoundException('Checkout group not found');
        }
        if (group.buyerUserId !== buyerUserId) {
          throw new ForbiddenException('You do not own this checkout group');
        }
        if (
          group.status !== CheckoutGroupStatus.AWAITING_PAYMENT &&
          group.status !== CheckoutGroupStatus.PAYMENT_PENDING
        ) {
          throw new ConflictException(
            `Checkout group cannot accept payment in status ${group.status}.`,
          );
        }
        if (group.reservationExpiresAt <= now) {
          throw new ConflictException(
            'Inventory reservation has expired. Please create a new checkout order.',
          );
        }
        if (
          group.reservations.length === 0 ||
          group.reservations.some(
            (r) => r.status !== InventoryReservationStatus.ACTIVE || r.expiresAt <= now,
          )
        ) {
          throw new ConflictException('Inventory reservations are no longer active.');
        }

        const readiness = this.paymentConfig.evaluateCommercialReadiness(group);
        if (!readiness.readyForSandboxTest) {
          throw new ConflictException('Order is not eligible for payment initiation.');
        }

        let intent = group.paymentIntent;
        if (intent) {
          if (intent.status === PaymentIntentStatus.SUCCEEDED) {
            throw new ConflictException('Checkout group has already been paid.');
          }
          if (intent.status === PaymentIntentStatus.REQUIRES_RECONCILIATION) {
            throw new ConflictException(
              'Payment intent requires reconciliation before initiating another attempt.',
            );
          }
          const blockingAttempt = intent.attempts.find(
            (a) =>
              a.status === PaymentAttemptStatus.UNKNOWN ||
              a.status === PaymentAttemptStatus.AWAITING_PROVIDER,
          );
          if (blockingAttempt) {
            throw new ConflictException(
              `An existing attempt (${blockingAttempt.attemptNumber}) is ${blockingAttempt.status}. Check its status before retrying.`,
            );
          }
          intent = await tx.paymentIntent.update({
            where: { id: intent.id },
            data: { selectedMethod: dto.paymentMethod as PaymentMethod },
            include: { attempts: { orderBy: { createdAt: 'desc' } } },
          });
        } else {
          const suffix = crypto.randomBytes(5).toString('hex').toUpperCase();
          const refCode = `RV${group.orderNumber.replace(/[^A-Z0-9]/gi, '').slice(-8)}${suffix.slice(0, 4)}`;
          intent = await tx.paymentIntent.create({
            data: {
              intentNumber: `PAY-${now.getUTCFullYear()}-${suffix}`,
              checkoutGroupId: group.id,
              buyerUserId,
              environment: activeEnvironment,
              amountMinor: group.merchandiseSubtotalMinor,
              currency: group.currency,
              status: PaymentIntentStatus.CREATED,
              selectedMethod: dto.paymentMethod as PaymentMethod,
              referenceCode: refCode.slice(0, 32),
              metadata: {
                orderNumber: group.orderNumber,
                merchandiseOnlyTestScenario: readiness.merchandiseOnlyTestScenario,
              },
              expiresAt: group.reservationExpiresAt,
            },
            include: { attempts: { orderBy: { createdAt: 'desc' } } },
          });
        }

        const attemptSuffix = crypto.randomBytes(5).toString('hex').toUpperCase();
        const attemptNumber = `ATT-${now.getUTCFullYear()}-${attemptSuffix}`;
        const merchantReference = `RV_${intent.referenceCode}_${attemptSuffix}`;

        const attempt = await tx.paymentAttempt.create({
          data: {
            attemptNumber,
            paymentIntentId: intent.id,
            checkoutGroupId: group.id,
            environment: activeEnvironment,
            provider,
            paymentMethod: dto.paymentMethod as PaymentMethod,
            merchantReference,
            amountMinor: intent.amountMinor,
            currency: intent.currency,
            status: PaymentAttemptStatus.CREATED,
            maskedPayerRef: maskedPayerRef ?? null,
            expiresAt: group.reservationExpiresAt,
          },
        });

        await tx.checkoutGroup.update({
          where: { id: group.id },
          data: {
            status: CheckoutGroupStatus.PAYMENT_PENDING,
            paymentStatus: 'PENDING',
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: buyerUserId,
            action: 'PAYMENT_ATTEMPT_CREATED',
            entityType: 'PaymentAttempt',
            entityId: attempt.id,
            after: {
              paymentIntentId: intent.id,
              checkoutGroupId: group.id,
              method: dto.paymentMethod,
              environment: activeEnvironment,
              amountMinor: intent.amountMinor.toString(),
              maskedPayerRef: maskedPayerRef ?? null,
            },
            ip: requestMeta?.ip ?? null,
            userAgent: requestMeta?.userAgent ?? null,
          },
        });

        return { group, intent, attempt };
      });

      // 2. Execute provider initiation outside DB transaction
      let finalAttempt = prepared.attempt;
      let finalIntent: PaymentIntent = prepared.intent;
      let nextAction: InitiatePaymentResponse['nextAction'];

      if (dto.paymentMethod === 'SIMULATION') {
        const simRes = await this.simulationProvider.initiatePayment({
          environment: activeEnvironment,
          paymentIntentId: prepared.intent.id,
          paymentAttemptId: prepared.attempt.id,
          checkoutGroupId: prepared.group.id,
          orderNumber: prepared.group.orderNumber,
          referenceCode: prepared.intent.referenceCode,
          merchantReference: prepared.attempt.merchantReference,
          amountMinor: prepared.attempt.amountMinor,
          currency: 'KES',
          paymentMethod: 'SIMULATION',
          simulateOutcome: dto.simulateOutcome,
        });

        finalAttempt = await this.prisma.paymentAttempt.update({
          where: { id: prepared.attempt.id },
          data: {
            status: simRes.attemptStatus as PaymentAttemptStatus,
            providerRequestId: simRes.providerRequestId ?? null,
            initiatedAt: new Date(),
            lastProviderUpdateAt: new Date(),
            sanitizedProviderMeta: (simRes.sanitizedMeta ?? null) as Prisma.InputJsonValue,
          },
        });

        finalIntent = await this.prisma.paymentIntent.update({
          where: { id: prepared.intent.id },
          data: { status: PaymentIntentStatus.PENDING },
        });

        if (simRes.immediateEvent) {
          await this.eventProcessor.ingestAndProcessEvent(
            simRes.immediateEvent,
            activeEnvironment,
            { actorUserId: buyerUserId },
          );
          finalAttempt = await this.prisma.paymentAttempt.findUniqueOrThrow({
            where: { id: prepared.attempt.id },
          });
          finalIntent = await this.prisma.paymentIntent.findUniqueOrThrow({
            where: { id: prepared.intent.id },
          });
        }

        nextAction = {
          type:
            finalIntent.status === PaymentIntentStatus.SUCCEEDED
              ? 'NONE'
              : 'CHECK_STATUS',
          instructions:
            finalIntent.status === PaymentIntentStatus.SUCCEEDED
              ? 'Simulated payment verified and allocated.'
              : 'Simulated payment recorded; check status for updates.',
          referenceCode: finalIntent.referenceCode,
        };
      } else if (dto.paymentMethod === 'MPESA_STK') {
        const stkRes = await this.darajaSandbox.initiatePayment({
          environment: activeEnvironment,
          paymentIntentId: prepared.intent.id,
          paymentAttemptId: prepared.attempt.id,
          checkoutGroupId: prepared.group.id,
          orderNumber: prepared.group.orderNumber,
          referenceCode: prepared.intent.referenceCode,
          merchantReference: prepared.attempt.merchantReference,
          amountMinor: prepared.attempt.amountMinor,
          currency: 'KES',
          paymentMethod: 'MPESA_STK',
          normalizedPhone,
          maskedPayerRef,
        });

        finalAttempt = await this.prisma.paymentAttempt.update({
          where: { id: prepared.attempt.id },
          data: {
            status: stkRes.attemptStatus as PaymentAttemptStatus,
            providerRequestId: stkRes.providerRequestId ?? null,
            providerMerchantRequestId: stkRes.providerMerchantRequestId ?? null,
            initiatedAt: new Date(),
            lastProviderUpdateAt: new Date(),
            failureCode: stkRes.failureCode ?? null,
            failureDescription: stkRes.failureDescription ?? null,
            sanitizedProviderMeta: (stkRes.sanitizedMeta ?? null) as Prisma.InputJsonValue,
          },
        });

        finalIntent = await this.prisma.paymentIntent.update({
          where: { id: prepared.intent.id },
          data: {
            status:
              stkRes.attemptStatus === 'FAILED'
                ? PaymentIntentStatus.FAILED
                : PaymentIntentStatus.PENDING,
          },
        });

        nextAction = {
          type: stkRes.accepted ? 'AWAIT_STK_PROMPT' : 'CHECK_STATUS',
          instructions: stkRes.accepted
            ? 'STK Push sent to your phone. Enter your M-Pesa PIN, then refresh payment status.'
            : stkRes.failureDescription ?? 'STK Push could not be completed.',
          referenceCode: finalIntent.referenceCode,
        };
      } else if (dto.paymentMethod === 'MPESA_PAYBILL') {
        finalAttempt = await this.prisma.paymentAttempt.update({
          where: { id: prepared.attempt.id },
          data: {
            status: PaymentAttemptStatus.AWAITING_PROVIDER,
            initiatedAt: new Date(),
            sanitizedProviderMeta: {
              rail: 'MPESA_PAYBILL',
              accountReference: prepared.intent.referenceCode,
              note: 'Sandbox/manual Paybill reconciliation intake.',
            },
          },
        });
        finalIntent = await this.prisma.paymentIntent.update({
          where: { id: prepared.intent.id },
          data: { status: PaymentIntentStatus.PENDING },
        });
        nextAction = {
          type: 'AWAIT_PAYBILL_TRANSFER',
          instructions: `Use Account Reference ${finalIntent.referenceCode} when submitting sandbox Paybill reconciliation.`,
          referenceCode: finalIntent.referenceCode,
        };
      } else {
        // BANK_TRANSFER
        const declRef = dto.buyerDeclaredReference?.trim();
        const meta = declRef
          ? this.bankAdapter.createDeclarationMeta({
              paymentIntentId: prepared.intent.id,
              paymentAttemptId: prepared.attempt.id,
              merchantReference: prepared.attempt.merchantReference,
              buyerDeclaredReference: declRef,
              amountMinor: prepared.attempt.amountMinor,
              currency: 'KES',
              buyerNote: dto.buyerNote,
            })
          : {
              rail: 'BANK_TRANSFER',
              awaitingBuyerDeclaration: true,
            };

        finalAttempt = await this.prisma.paymentAttempt.update({
          where: { id: prepared.attempt.id },
          data: {
            status: PaymentAttemptStatus.AWAITING_PROVIDER,
            initiatedAt: new Date(),
            sanitizedProviderMeta: meta as Prisma.InputJsonValue,
          },
        });
        finalIntent = await this.prisma.paymentIntent.update({
          where: { id: prepared.intent.id },
          data: { status: PaymentIntentStatus.PENDING },
        });

        if (declRef) {
          await this.prisma.paymentReconciliationRecord.create({
            data: {
              environment: activeEnvironment,
              issueType: PaymentReconciliationIssueType.MANUAL_BANK_VERIFICATION,
              status: PaymentReconciliationStatus.OPEN,
              provider: PaymentProvider.BANK_MANUAL,
              paymentIntentId: finalIntent.id,
              paymentAttemptId: finalAttempt.id,
              checkoutGroupId: prepared.group.id,
              providerTransactionRef: declRef,
              expectedAmountMinor: finalAttempt.amountMinor,
              currency: 'KES',
              summary: `Buyer declared bank transfer reference ${declRef}; awaiting finance admin verification.`,
              details: meta as Prisma.InputJsonValue,
            },
          });
        }

        nextAction = {
          type: 'AWAIT_BANK_VERIFICATION',
          instructions: declRef
            ? `Bank transfer reference ${declRef} recorded. Payment will only confirm after finance admin verification.`
            : `Transfer exact amount with reference ${finalIntent.referenceCode} and submit your bank reference for admin verification.`,
          referenceCode: finalIntent.referenceCode,
        };
      }

      const response: InitiatePaymentResponse = {
        paymentIntent: mapPaymentIntent(finalIntent),
        attempt: mapPaymentAttempt(finalAttempt),
        nextAction,
      };

      await this.prisma.idempotencyKey.update({
        where: { key: scopedKey },
        data: {
          statusCode: 201,
          response: response as unknown as Prisma.InputJsonValue,
        },
      });

      return response;
    } catch (err) {
      await this.prisma.idempotencyKey.delete({ where: { key: scopedKey } }).catch(() => undefined);
      throw err;
    }
  }

  async getPaymentIntentForBuyer(
    buyerUserId: string,
    paymentIntentId: string,
    isAdmin = false,
  ): Promise<PaymentIntentSummary> {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: paymentIntentId },
    });
    if (!intent) {
      throw new NotFoundException('Payment intent not found');
    }
    if (!isAdmin && intent.buyerUserId !== buyerUserId) {
      throw new ForbiddenException('You do not have access to this payment intent');
    }
    return mapPaymentIntent(intent);
  }

  async getPaymentAttemptsForBuyer(
    buyerUserId: string,
    paymentIntentId: string,
    isAdmin = false,
  ): Promise<PaymentAttemptSummary[]> {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: paymentIntentId },
      include: { attempts: { orderBy: { createdAt: 'desc' } } },
    });
    if (!intent) {
      throw new NotFoundException('Payment intent not found');
    }
    if (!isAdmin && intent.buyerUserId !== buyerUserId) {
      throw new ForbiddenException('You do not have access to this payment intent');
    }
    return intent.attempts.map(mapPaymentAttempt);
  }

  async listBuyerPaymentHistory(
    buyerUserId: string,
    queryInput: unknown,
  ): Promise<BuyerPaymentHistoryResponse> {
    const parsed = PaginationInputSchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid pagination parameters');
    }
    const { page, pageSize } = parsed.data;

    const where: Prisma.PaymentAttemptWhereInput = {
      paymentIntent: { buyerUserId },
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.paymentAttempt.count({ where }),
      this.prisma.paymentAttempt.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map((row) => ({
        attemptId: row.id,
        attemptNumber: row.attemptNumber,
        paymentIntentId: row.paymentIntentId,
        checkoutGroupId: row.checkoutGroupId,
        method: row.paymentMethod,
        amountMinor: bigIntToMinorUnits(row.amountMinor) as BuyerPaymentHistoryResponse['data'][number]['amountMinor'],
        currency: row.currency as 'KES',
        status: row.status,
        maskedPayerRef: row.maskedPayerRef,
        providerTransactionRef: row.providerTransactionRef,
        createdAt: row.createdAt.toISOString(),
      })),
      page,
      pageSize,
      total,
    };
  }
}
