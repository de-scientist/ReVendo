import { SetMetadata } from '@nestjs/common';
import type { AccountCapability } from '@revendo/contracts';

export const REQUIRED_CAPABILITIES_KEY = 'revendo:required_capabilities';

/**
 * Declares the server-derived capabilities required to access a controller or route handler.
 *
 * Semantics:
 * - Multiple capabilities use ALL (AND) semantics: the authenticated user must possess
 *   every listed capability.
 * - Handler-level metadata overrides controller-level metadata (`Reflector.getAllAndOverride`).
 * - Calling `@RequireCapabilities()` with no arguments requires an authenticated ACTIVE user
 *   with no additional elevated capability.
 * - Omitting `@RequireCapabilities` on a `CapabilitiesGuard`-protected route fails closed (403).
 */
export const RequireCapabilities = (...capabilities: AccountCapability[]) =>
  SetMetadata(REQUIRED_CAPABILITIES_KEY, capabilities);
