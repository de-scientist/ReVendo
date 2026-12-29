import { Injectable } from '@nestjs/common';
import { CommissionRule, CommissionRuleScope, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export type DbClient = Prisma.TransactionClient | PrismaService;

export interface CommissionCalculationResult {
  rule: CommissionRule;
  baseAmountMinor: bigint;
  commissionMinor: bigint;
  vendorProceedsMinor: bigint;
  roundingMode: 'HALF_UP';
  calculatedAt: Date;
}

@Injectable()
export class CommissionService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves the highest-precedence active CommissionRule at timestamp `now`
   * per ADR-007: VENDOR_CATEGORY > VENDOR > CATEGORY (nearest ancestor) > GLOBAL_DEFAULT.
   * Tie-breakers: priority DESC, effectiveFrom DESC, version DESC, id ASC.
   */
  async resolveApplicableRule(
    params: {
      sellerProfileId: string;
      categoryId: string;
      currency: string;
      now?: Date;
    },
    db: DbClient = this.prisma,
  ): Promise<CommissionRule | null> {
    const now = params.now ?? new Date();
    const categoryDepthMap = await this.buildCategoryAncestorDepthMap(params.categoryId, db);
    const categoryIds = Array.from(categoryDepthMap.keys());

    const candidates = await db.commissionRule.findMany({
      where: {
        isActive: true,
        currency: params.currency,
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        AND: [
          {
            OR: [
              {
                scope: CommissionRuleScope.VENDOR_CATEGORY,
                sellerProfileId: params.sellerProfileId,
                categoryId: { in: categoryIds },
              },
              {
                scope: CommissionRuleScope.VENDOR,
                sellerProfileId: params.sellerProfileId,
              },
              {
                scope: CommissionRuleScope.CATEGORY,
                categoryId: { in: categoryIds },
              },
              {
                scope: CommissionRuleScope.GLOBAL_DEFAULT,
              },
            ],
          },
        ],
      },
    });

    if (candidates.length === 0) {
      return null;
    }

    const scopeRank: Record<CommissionRuleScope, number> = {
      VENDOR_CATEGORY: 0,
      VENDOR: 1,
      CATEGORY: 2,
      GLOBAL_DEFAULT: 3,
    };

    candidates.sort((a, b) => {
      const rankDiff = scopeRank[a.scope] - scopeRank[b.scope];
      if (rankDiff !== 0) return rankDiff;

      if (
        a.scope === CommissionRuleScope.VENDOR_CATEGORY ||
        a.scope === CommissionRuleScope.CATEGORY
      ) {
        const depthA = a.categoryId ? (categoryDepthMap.get(a.categoryId) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
        const depthB = b.categoryId ? (categoryDepthMap.get(b.categoryId) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
        if (depthA !== depthB) return depthA - depthB;
      }

      if (b.priority !== a.priority) return b.priority - a.priority;
      const effDiff = b.effectiveFrom.getTime() - a.effectiveFrom.getTime();
      if (effDiff !== 0) return effDiff;
      if (b.version !== a.version) return b.version - a.version;
      return a.id.localeCompare(b.id);
    });

    return candidates[0] ?? null;
  }

  /**
   * Computes deterministic BigInt commission using HALF_UP rounding.
   */
  calculateFromRule(
    rule: CommissionRule,
    baseAmountMinor: bigint,
    calculatedAt: Date = new Date(),
  ): CommissionCalculationResult {
    const percentageCommissionMinor =
      (baseAmountMinor * BigInt(rule.rateBps) + 5000n) / 10000n;
    const rawCommission = percentageCommissionMinor + rule.fixedFeeMinor;
    const commissionMinor = rawCommission > baseAmountMinor ? baseAmountMinor : rawCommission;
    const vendorProceedsMinor = baseAmountMinor - commissionMinor;

    return {
      rule,
      baseAmountMinor,
      commissionMinor,
      vendorProceedsMinor,
      roundingMode: 'HALF_UP',
      calculatedAt,
    };
  }

  async calculateItemCommission(
    params: {
      sellerProfileId: string;
      categoryId: string;
      currency: string;
      baseAmountMinor: bigint;
      now?: Date;
    },
    db: DbClient = this.prisma,
  ): Promise<CommissionCalculationResult | null> {
    const now = params.now ?? new Date();
    const rule = await this.resolveApplicableRule(
      {
        sellerProfileId: params.sellerProfileId,
        categoryId: params.categoryId,
        currency: params.currency,
        now,
      },
      db,
    );
    if (!rule) {
      return null;
    }
    return this.calculateFromRule(rule, params.baseAmountMinor, now);
  }

  private async buildCategoryAncestorDepthMap(
    categoryId: string,
    db: DbClient,
  ): Promise<Map<string, number>> {
    const depthMap = new Map<string, number>();
    let currentId: string | null = categoryId;
    let depth = 0;

    while (currentId && !depthMap.has(currentId) && depth < 32) {
      depthMap.set(currentId, depth);
      const row: { parentId: string | null } | null = await db.category.findUnique({
        where: { id: currentId },
        select: { parentId: true },
      });
      currentId = row?.parentId ?? null;
      depth += 1;
    }

    return depthMap;
  }
}
