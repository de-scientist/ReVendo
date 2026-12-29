import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  it('lists audit logs with safe sanitized summary and omits ip/userAgent', async () => {
    const now = new Date('2026-12-29T10:00:00.000Z');
    const mockPrisma = {
      auditLog: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'aud_1',
            actorId: 'usr_admin',
            action: 'VENDOR_APPROVED',
            entityType: 'VendorApplication',
            entityId: 'app_1',
            before: { status: 'SUBMITTED', secretToken: 'should_not_leak' },
            after: { status: 'APPROVED', shopName: 'Nairobi Tech' },
            createdAt: now,
            actor: { email: 'admin@revendo.ke', displayName: 'Admin User' },
          },
        ]),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    } as unknown as PrismaService;

    const service = new AuditService(mockPrisma);
    const res = await service.listAuditLogsAdmin({ page: 1, pageSize: 20 });

    expect(res.total).toBe(1);
    expect(res.data[0]).toEqual({
      id: 'aud_1',
      actorId: 'usr_admin',
      actorEmail: 'admin@revendo.ke',
      actorName: 'Admin User',
      action: 'VENDOR_APPROVED',
      entityType: 'VendorApplication',
      entityId: 'app_1',
      summary: {
        before_status: 'SUBMITTED',
        status: 'APPROVED',
        shopName: 'Nairobi Tech',
      },
      createdAt: now.toISOString(),
    });
  });

  it('rejects invalid query params', async () => {
    const mockPrisma = {} as PrismaService;
    const service = new AuditService(mockPrisma);
    await expect(service.listAuditLogsAdmin({ page: 0 })).rejects.toThrow(BadRequestException);
  });
});
