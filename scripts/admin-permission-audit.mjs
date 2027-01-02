#!/usr/bin/env node
/**
 * Phase 7.4 Administrator Permission Audit & Dry-Run Migration Utility.
 *
 * Safety invariants:
 * - Read-only audit by default (and --dry-run by default for any plan).
 * - Refuses NODE_ENV=production or non-local/production-named databases.
 * - Never assigns broad privileges automatically; requires an explicit least-privilege plan.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient, AdminPermissionScope, UserRole } from '@prisma/client';

function loadDotEnvIfNeeded() {
  if (process.env.DATABASE_URL) return;
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function assertNonProdDatabase(dbUrl) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing admin permission utility when NODE_ENV=production.');
  }
  const parsed = new URL(dbUrl);
  const host = parsed.hostname.toLowerCase();
  if (host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error(`Refusing non-local database host "${host}".`);
  }
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName || /prod/i.test(dbName)) {
    throw new Error(`Refusing production-like database name "${dbName}".`);
  }
}

async function main() {
  loadDotEnvIfNeeded();
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const confirmNonProd = args.includes('--confirm-non-prod');
  const planIdx = args.indexOf('--plan');
  const actorIdx = args.indexOf('--actor-id');
  const dbUrlIdx = args.indexOf('--database-url');

  const dbUrl = dbUrlIdx >= 0 ? args[dbUrlIdx + 1] : process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error('DATABASE_URL or --database-url is required.');
  }
  assertNonProdDatabase(dbUrl);

  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

  try {
    const admins = await prisma.user.findMany({
      where: { role: UserRole.ADMIN },
      select: {
        id: true,
        email: true,
        status: true,
        adminPermissionScope: true,
        adminPermissionGrants: { select: { permission: true, createdAt: true, note: true } },
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const unscopedLegacy = admins.filter(
      (a) => a.adminPermissionScope === AdminPermissionScope.UNSCOPED_LEGACY,
    );

    console.log(
      JSON.stringify(
        {
          mode: apply ? 'APPLY' : 'DRY_RUN_AUDIT',
          totalAdmins: admins.length,
          unscopedLegacyCount: unscopedLegacy.length,
          scopedCount: admins.length - unscopedLegacy.length,
          admins: admins.map((a) => ({
            id: a.id,
            status: a.status,
            scope: a.adminPermissionScope,
            permissions: a.adminPermissionGrants.map((g) => g.permission),
          })),
        },
        null,
        2,
      ),
    );

    if (planIdx >= 0) {
      const planPath = path.resolve(process.cwd(), args[planIdx + 1]);
      const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
      const actorId = actorIdx >= 0 ? args[actorIdx + 1] : null;

      if (!Array.isArray(plan.migrations)) {
        throw new Error('Plan JSON must contain a "migrations" array.');
      }

      for (const entry of plan.migrations) {
        if (!entry.userId || !Array.isArray(entry.permissions) || !entry.note) {
          throw new Error('Each plan entry requires userId, permissions[], and note.');
        }
        if (actorId && entry.userId === actorId) {
          throw new Error(`Self-grant blocked for actorId=${actorId}`);
        }
        console.log(
          `[PLAN] userId=${entry.userId} -> scope=SCOPED permissions=${JSON.stringify(entry.permissions)}`,
        );
      }

      if (apply) {
        if (!confirmNonProd || !actorId) {
          throw new Error('--apply requires both --confirm-non-prod and --actor-id <adminId>.');
        }
        for (const entry of plan.migrations) {
          await prisma.$transaction(async (tx) => {
            const target = await tx.user.findUnique({
              where: { id: entry.userId },
              select: { id: true, role: true, adminPermissionScope: true },
            });
            if (!target || target.role !== UserRole.ADMIN) {
              throw new Error(`Target ${entry.userId} is not an ADMIN account.`);
            }
            await tx.user.update({
              where: { id: entry.userId },
              data: { adminPermissionScope: AdminPermissionScope.SCOPED },
            });
            await tx.adminPermissionGrant.deleteMany({ where: { userId: entry.userId } });
            if (entry.permissions.length > 0) {
              await tx.adminPermissionGrant.createMany({
                data: entry.permissions.map((permission) => ({
                  userId: entry.userId,
                  permission,
                  grantedById: actorId,
                  note: entry.note,
                })),
              });
            }
            await tx.auditLog.create({
              data: {
                actorId,
                action: 'ADMIN_PERMISSIONS_UPDATED',
                entityType: 'User',
                entityId: entry.userId,
                before: { adminPermissionScope: target.adminPermissionScope },
                after: {
                  adminPermissionScope: 'SCOPED',
                  permissions: entry.permissions,
                  reason: entry.note,
                },
              },
            });
          });
        }
        console.log('Plan applied with AuditLog records.');
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
