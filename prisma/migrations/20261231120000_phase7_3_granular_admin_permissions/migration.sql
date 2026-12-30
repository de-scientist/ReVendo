-- Phase 7.3: Granular Administrative Permissions & Least-Privilege Governance
-- Preserves backward compatibility for existing ADMIN accounts via UNSCOPED_LEGACY default
-- while enabling strict SCOPED per-user permission grants.

CREATE TYPE "AdminPermissionScope" AS ENUM ('UNSCOPED_LEGACY', 'SCOPED');

ALTER TABLE "User"
ADD COLUMN "adminPermissionScope" "AdminPermissionScope" NOT NULL DEFAULT 'UNSCOPED_LEGACY';

CREATE TABLE "AdminPermissionGrant" (
    "id" VARCHAR(30) NOT NULL,
    "userId" VARCHAR(30) NOT NULL,
    "permission" VARCHAR(80) NOT NULL,
    "grantedById" VARCHAR(30),
    "note" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminPermissionGrant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdminPermissionGrant_userId_permission_key" ON "AdminPermissionGrant"("userId", "permission");
CREATE INDEX "AdminPermissionGrant_userId_idx" ON "AdminPermissionGrant"("userId");
CREATE INDEX "AdminPermissionGrant_permission_idx" ON "AdminPermissionGrant"("permission");

ALTER TABLE "AdminPermissionGrant"
ADD CONSTRAINT "AdminPermissionGrant_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AdminPermissionGrant"
ADD CONSTRAINT "AdminPermissionGrant_grantedById_fkey"
FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
