import { Injectable, NotFoundException } from '@nestjs/common';

/**
 * Reusable resource-ownership enforcement helpers.
 *
 * Returns `404 Not Found` when a private resource does not exist or belongs to another
 * user so unauthorized callers cannot probe or enumerate resource IDs.
 */
@Injectable()
export class OwnershipService {
  /**
   * Verifies that `ownerId` matches the server-derived `actorId`.
   * Prefer ownership-scoped database queries (`where: { id, userId: actorId }`)
   * paired with `assertMutationCount` to avoid TOCTOU gaps.
   */
  assertOwnedBy(
    ownerId: string | null | undefined,
    actorId: string,
    resourceName = 'Resource',
  ): void {
    if (!ownerId || ownerId !== actorId) {
      throw new NotFoundException(`${resourceName} not found`);
    }
  }

  /**
   * Confirms an ownership-scoped conditional update/delete affected at least one row.
   */
  assertMutationCount(affectedRows: number, resourceName = 'Resource'): void {
    if (affectedRows < 1) {
      throw new NotFoundException(`${resourceName} not found`);
    }
  }
}
