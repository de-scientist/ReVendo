import {
  CreateReturnRequestSchema,
  DisputeDetailSchema,
  DisputeEvidenceVisibilitySchema,
  InventoryAdjustmentSummarySchema,
  RefundDetailSchema,
  RefundStatusSchema,
  ReturnInspectionOutcomeSchema,
  ReturnReasonSchema,
  ReturnRequestStatusSchema,
} from './index';

describe('Phase 6.7 contracts', () => {
  it('validates CreateReturnRequestSchema', () => {
    const valid = CreateReturnRequestSchema.parse({
      reason: 'DEFECTIVE_PRODUCT',
      explanation: 'Laptop screen flickers continuously after boot.',
      requestedResolution: 'FULL_REFUND',
      items: [{ orderItemId: 'oi_123', quantity: 1 }],
    });
    expect(valid.items).toHaveLength(1);

    expect(() =>
      CreateReturnRequestSchema.parse({
        reason: 'DEFECTIVE_PRODUCT',
        explanation: 'short',
        requestedResolution: 'FULL_REFUND',
        items: [],
      }),
    ).toThrow();
  });

  it('includes all required return reasons and inspection outcomes', () => {
    expect(ReturnReasonSchema.options).toEqual([
      'WRONG_ITEM_RECEIVED',
      'ITEM_NOT_AS_DESCRIBED',
      'DAMAGED_ON_ARRIVAL',
      'DEFECTIVE_PRODUCT',
      'MISSING_COMPONENTS',
      'INCOMPLETE_ORDER',
      'DUPLICATE_ORDER',
      'BUYER_CHANGED_MIND',
      'DELIVERY_PROBLEM',
      'OTHER',
    ]);
    expect(ReturnInspectionOutcomeSchema.options).toEqual([
      'APPROVED_FOR_RESTOCK',
      'REQUIRES_REPAIR',
      'QUARANTINED',
      'REJECTED_FOR_RESTOCK',
      'DISPOSED',
    ]);
    expect(ReturnRequestStatusSchema.options).toContain('AWAITING_DISPATCH');
    expect(ReturnRequestStatusSchema.options).toContain('INSPECTION_PENDING');
  });

  it('validates RefundStatusSchema and RefundDetailSchema minor units', () => {
    expect(RefundStatusSchema.options).toContain('RECONCILIATION_REQUIRED');
    const detail = RefundDetailSchema.parse({
      id: 'ref_1',
      refundNumber: 'RF-001',
      checkoutGroupId: 'cg_1',
      vendorOrderId: 'vo_1',
      paymentIntentId: 'pi_1',
      paymentAllocationId: 'pa_1',
      returnRequestId: 'ret_1',
      buyerUserId: 'u_1',
      sellerProfileId: 'sp_1',
      shopId: 'sh_1',
      reason: 'APPROVED_RETURN',
      explanation: null,
      status: 'AUTHORIZED',
      currency: 'KES',
      merchandiseAmountMinor: '125000',
      deliveryAmountMinor: '0',
      totalAmountMinor: '125000',
      commissionTreatment: 'PENDING_POLICY_DECISION',
      commissionImpactMinor: null,
      calculationSnapshot: { source: 'OrderItem' },
      initiatingActorId: 'u_admin',
      initiatingActorRole: 'ADMIN',
      approvedByUserId: 'u_admin',
      approvedAt: '2026-12-29T17:00:00Z',
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionReason: null,
      succeededAt: null,
      failedAt: null,
      cancelledAt: null,
      createdAt: '2026-12-29T17:00:00Z',
      updatedAt: '2026-12-29T17:00:00Z',
      liveExecutionEnabled: false,
      items: [],
      authorization: null,
      attempts: [],
      events: [],
    });
    expect(detail.liveExecutionEnabled).toBe(false);
    expect(detail.totalAmountMinor).toBe('125000');
  });

  it('validates DisputeDetailSchema and InventoryAdjustmentSummarySchema', () => {
    expect(DisputeEvidenceVisibilitySchema.options).toContain('ADMIN_ONLY');
    const dispute = DisputeDetailSchema.parse({
      id: 'dsp_1',
      disputeNumber: 'DSP-001',
      checkoutGroupId: 'cg_1',
      vendorOrderId: 'vo_1',
      fulfillmentId: null,
      returnRequestId: 'ret_1',
      refundId: null,
      openedByUserId: 'u_1',
      openedByRole: 'BUYER',
      buyerUserId: 'u_1',
      sellerProfileId: 'sp_1',
      shopId: 'sh_1',
      category: 'RETURN_DISPUTE',
      status: 'OPEN',
      title: 'Vendor rejected damaged arrival claim',
      description: 'Package arrived with cracked bezel.',
      assignedAdminUserId: null,
      escalatedAt: null,
      resolvedAt: null,
      closedAt: null,
      withdrawnAt: null,
      createdAt: '2026-12-29T17:00:00Z',
      updatedAt: '2026-12-29T17:00:00Z',
      evidence: [],
      events: [],
      resolution: null,
    });
    expect(dispute.status).toBe('OPEN');

    const adj = InventoryAdjustmentSummarySchema.parse({
      id: 'adj_1',
      adjustmentNumber: 'ADJ-001',
      type: 'RETURN_RESTOCK',
      status: 'AUTHORIZED_APPLIED',
      productOfferId: 'po_1',
      returnRequestId: 'ret_1',
      returnItemId: 'ri_1',
      quantityDelta: 1,
      stockBefore: 4,
      stockAfter: 5,
      inspectionOutcome: 'APPROVED_FOR_RESTOCK',
      authorizedByUserId: 'u_admin',
      authorizationNote: 'Verified sealed unopened unit',
      idempotencyKey: 'restock-ri_1-1',
      createdAt: '2026-12-29T17:00:00Z',
    });
    expect(adj.stockAfter).toBe(5);
  });
});
