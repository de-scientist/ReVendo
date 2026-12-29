import { CommissionRule, CommissionRuleScope } from '@prisma/client';
import { CommissionService } from './commission.service';

function makeRule(overrides: Partial<CommissionRule>): CommissionRule {
  return {
    id: 'rule_default',
    scope: CommissionRuleScope.GLOBAL_DEFAULT,
    sellerProfileId: null,
    categoryId: null,
    rateBps: 1000,
    fixedFeeMinor: 0n,
    applyToDelivery: false,
    currency: 'KES',
    version: 1,
    priority: 0,
    effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    effectiveTo: null,
    isActive: true,
    createdByUserId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('CommissionService', () => {
  const categoryTree: Record<string, string | null> = {
    cat_leaf: 'cat_parent',
    cat_parent: 'cat_root',
    cat_root: null,
  };

  function createService(rules: CommissionRule[]) {
    const prisma = {
      category: {
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          const parentId = categoryTree[where.id];
          return parentId !== undefined ? { parentId } : null;
        }),
      },
      commissionRule: {
        findMany: jest.fn(async () => rules),
      },
    };
    return new CommissionService(prisma as never);
  }

  it('applies strict precedence VENDOR_CATEGORY > VENDOR > CATEGORY > GLOBAL_DEFAULT', async () => {
    const globalRule = makeRule({ id: 'r_global', scope: CommissionRuleScope.GLOBAL_DEFAULT, rateBps: 1000 });
    const catRule = makeRule({ id: 'r_cat', scope: CommissionRuleScope.CATEGORY, categoryId: 'cat_leaf', rateBps: 800 });
    const vendorRule = makeRule({ id: 'r_vendor', scope: CommissionRuleScope.VENDOR, sellerProfileId: 'seller_1', rateBps: 700 });
    const vcRule = makeRule({
      id: 'r_vc',
      scope: CommissionRuleScope.VENDOR_CATEGORY,
      sellerProfileId: 'seller_1',
      categoryId: 'cat_parent',
      rateBps: 500,
    });

    const service = createService([globalRule, catRule, vendorRule, vcRule]);
    const result = await service.calculateItemCommission({
      sellerProfileId: 'seller_1',
      categoryId: 'cat_leaf',
      currency: 'KES',
      baseAmountMinor: 100_000n,
    });

    expect(result?.rule.id).toBe('r_vc');
    expect(result?.commissionMinor).toBe(5_000n);
    expect(result?.vendorProceedsMinor).toBe(95_000n);
  });

  it('prefers nearest category ancestor for CATEGORY rules', async () => {
    const rootRule = makeRule({ id: 'r_root', scope: CommissionRuleScope.CATEGORY, categoryId: 'cat_root', rateBps: 1200 });
    const parentRule = makeRule({ id: 'r_parent', scope: CommissionRuleScope.CATEGORY, categoryId: 'cat_parent', rateBps: 900 });

    const service = createService([rootRule, parentRule]);
    const resolved = await service.resolveApplicableRule({
      sellerProfileId: 'seller_1',
      categoryId: 'cat_leaf',
      currency: 'KES',
    });

    expect(resolved?.id).toBe('r_parent');
  });

  it('uses HALF_UP rounding in BigInt arithmetic', () => {
    const service = createService([]);
    const rule = makeRule({ rateBps: 333 }); // 3.33%

    // 150 * 333 / 10000 = 4.995 -> rounds HALF_UP to 5
    const r1 = service.calculateFromRule(rule, 150n);
    expect(r1.commissionMinor).toBe(5n);
    expect(r1.vendorProceedsMinor).toBe(145n);

    // 100 * 333 / 10000 = 3.33 -> rounds HALF_UP to 3
    const r2 = service.calculateFromRule(rule, 100n);
    expect(r2.commissionMinor).toBe(3n);
    expect(r2.vendorProceedsMinor).toBe(97n);

    // Exact half: 500 * 10 / 10000 = 0.5 -> rounds HALF_UP to 1
    const ruleHalf = makeRule({ rateBps: 10 });
    const r3 = service.calculateFromRule(ruleHalf, 500n);
    expect(r3.commissionMinor).toBe(1n);
  });

  it('returns null instead of inventing a rate when no active rule exists', async () => {
    const service = createService([]);
    const result = await service.calculateItemCommission({
      sellerProfileId: 'seller_1',
      categoryId: 'cat_leaf',
      currency: 'KES',
      baseAmountMinor: 100_000n,
    });
    expect(result).toBeNull();
  });
});
