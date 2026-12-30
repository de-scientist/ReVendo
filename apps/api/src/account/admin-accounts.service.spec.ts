import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import { AdminAccountsService } from './admin-accounts.service';

describe('AdminAccountsService security boundaries', () => {
  const service = new AdminAccountsService({} as PrismaService);

  it('prevents an administrator from suspending their own account', async () => {
    await expect(
      service.suspendAccount('admin_1', 'admin_1', { reason: 'Self-suspension attempt' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents an administrator from modifying their own permissions', async () => {
    await expect(
      service.updateAdminPermissions('admin_1', 'admin_1', {
        adminPermissionScope: 'SCOPED',
        permissions: ['ADMIN_FINANCE_APPROVE'],
        note: 'Attempt self-grant',
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
