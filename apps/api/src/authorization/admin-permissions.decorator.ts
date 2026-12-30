import { SetMetadata } from '@nestjs/common';
import type { AdminPermission } from '@revendo/contracts';

export const REQUIRED_ADMIN_PERMISSIONS_KEY = 'revendo:required_admin_permissions';

/**
 * Declares granular administrative permissions required for an admin route handler
 * or controller when the authenticated administrator uses `SCOPED` permission mode.
 *
 * Multiple permissions use ALL (AND) semantics.
 * Handler-level metadata overrides controller-level metadata.
 */
export const RequireAdminPermissions = (...permissions: AdminPermission[]) =>
  SetMetadata(REQUIRED_ADMIN_PERMISSIONS_KEY, permissions);
