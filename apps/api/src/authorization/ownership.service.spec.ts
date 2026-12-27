import { NotFoundException } from '@nestjs/common';
import { OwnershipService } from './ownership.service';

describe('OwnershipService', () => {
  const service = new OwnershipService();

  it('allows matching ownerId and actorId', () => {
    expect(() => service.assertOwnedBy('user_1', 'user_1', 'Session')).not.toThrow();
  });

  it('throws 404 NotFoundException when ownerId does not match actorId or is missing', () => {
    expect(() => service.assertOwnedBy('user_2', 'user_1', 'Session')).toThrow(NotFoundException);
    expect(() => service.assertOwnedBy(null, 'user_1', 'Session')).toThrow(NotFoundException);
    expect(() => service.assertOwnedBy(undefined, 'user_1', 'Session')).toThrow(NotFoundException);
  });

  it('enforces atomic mutation count >= 1', () => {
    expect(() => service.assertMutationCount(1, 'Session')).not.toThrow();
    expect(() => service.assertMutationCount(0, 'Session')).toThrow(NotFoundException);
  });
});
