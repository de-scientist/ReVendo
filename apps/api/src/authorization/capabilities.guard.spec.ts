import 'reflect-metadata';
import { ExecutionContext, ForbiddenException, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PublicUser } from '@revendo/contracts';
import { RequireAdminPermissions } from './admin-permissions.decorator';
import { RequireCapabilities } from './capabilities.decorator';
import { CapabilitiesGuard } from './capabilities.guard';

function makeUser(capabilities: PublicUser['capabilities']): PublicUser {
  const now = new Date().toISOString();
  return {
    id: 'user_123',
    email: 'amina@revendo.co.ke',
    phone: '+254712345678',
    displayName: 'Amina Hassan',
    role: 'USER',
    status: capabilities.length > 0 ? 'ACTIVE' : 'SUSPENDED',
    capabilities,
    emailVerifiedAt: now,
    phoneVerifiedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeContext(
  targetClass: object,
  handler: (...args: unknown[]) => unknown,
  auth?: { sessionId: string; user: PublicUser },
): ExecutionContext {
  return {
    getClass: () => targetClass,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'GET',
        path: '/api/v1/test',
        headers: { cookie: 'revendo_sid=secret-do-not-log', 'x-csrf-token': 'csrf-secret' },
        auth,
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('CapabilitiesGuard', () => {
  let guard: CapabilitiesGuard;

  beforeEach(() => {
    guard = new CapabilitiesGuard(new Reflector());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('throws 401 when authentication context is missing', () => {
    @RequireCapabilities('BUYER')
    class TestController {
      handle() {}
    }

    const ctx = makeContext(TestController, TestController.prototype.handle, undefined);
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('fails closed with 403 when CapabilitiesGuard is used without @RequireCapabilities metadata', () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    class UnannotatedController {
      handle() {}
    }

    const ctx = makeContext(UnannotatedController, UnannotatedController.prototype.handle, {
      sessionId: 'sess_1',
      user: makeUser(['BUYER']),
    });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = String(warnSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('AUTHORIZATION_POLICY_MISSING');
    expect(logged).not.toContain('secret-do-not-log');
    expect(logged).not.toContain('csrf-secret');
  });

  it('allows any authenticated active user when @RequireCapabilities() is empty', () => {
    class AuthenticatedOnlyController {
      @RequireCapabilities()
      handle() {}
    }

    const ctx = makeContext(
      AuthenticatedOnlyController,
      AuthenticatedOnlyController.prototype.handle,
      { sessionId: 'sess_1', user: makeUser(['BUYER']) },
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('applies controller-level metadata and allows handler-level override', () => {
    @RequireCapabilities('BUYER')
    class AccountAreaController {
      buyerEndpoint() {}

      @RequireCapabilities('ADMIN')
      adminEndpoint() {}
    }

    const buyerAuth = { sessionId: 'sess_1', user: makeUser(['BUYER']) };
    const adminAuth = { sessionId: 'sess_2', user: makeUser(['BUYER', 'ADMIN']) };

    expect(
      guard.canActivate(
        makeContext(AccountAreaController, AccountAreaController.prototype.buyerEndpoint, buyerAuth),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        makeContext(AccountAreaController, AccountAreaController.prototype.adminEndpoint, buyerAuth),
      ),
    ).toThrow(ForbiddenException);

    expect(
      guard.canActivate(
        makeContext(AccountAreaController, AccountAreaController.prototype.adminEndpoint, adminAuth),
      ),
    ).toBe(true);
  });

  it('enforces ALL (AND) semantics when multiple capabilities are required', () => {
    class VendorMarketplaceController {
      @RequireCapabilities('BUYER', 'VENDOR')
      createListing() {}
    }

    const buyerOnly = { sessionId: 'sess_1', user: makeUser(['BUYER']) };
    const approvedVendor = { sessionId: 'sess_2', user: makeUser(['BUYER', 'VENDOR']) };

    expect(() =>
      guard.canActivate(
        makeContext(
          VendorMarketplaceController,
          VendorMarketplaceController.prototype.createListing,
          buyerOnly,
        ),
      ),
    ).toThrow(ForbiddenException);

    expect(
      guard.canActivate(
        makeContext(
          VendorMarketplaceController,
          VendorMarketplaceController.prototype.createListing,
          approvedVendor,
        ),
      ),
    ).toBe(true);
  });

  it('rejects inactive users with empty capabilities on BUYER routes and logs safely', () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    class BuyerController {
      @RequireCapabilities('BUYER')
      handle() {}
    }

    const ctx = makeContext(BuyerController, BuyerController.prototype.handle, {
      sessionId: 'sess_1',
      user: makeUser([]),
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = String(warnSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('AUTHORIZATION_DENIED');
    expect(logged).not.toContain('secret-do-not-log');
    expect(logged).not.toContain('amina@revendo.co.ke');
  });

  it('enforces granular @RequireAdminPermissions for SCOPED administrators and blocks privilege creep', () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    @RequireCapabilities('ADMIN')
    @RequireAdminPermissions('ADMIN_VENDOR_READ')
    class ScopedAdminController {
      @RequireAdminPermissions('ADMIN_VENDOR_REVIEW')
      reviewVendor() {}

      @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
      approveSettlement() {}
    }

    const vendorReviewer: PublicUser = {
      ...makeUser(['BUYER', 'ADMIN']),
      role: 'ADMIN',
      adminPermissionScope: 'SCOPED',
      adminPermissions: ['ADMIN_VENDOR_READ', 'ADMIN_VENDOR_REVIEW'],
    };

    const legacyAdmin: PublicUser = {
      ...makeUser(['BUYER', 'ADMIN']),
      role: 'ADMIN',
      adminPermissionScope: 'UNSCOPED_LEGACY',
      adminPermissions: [],
    };

    expect(
      guard.canActivate(
        makeContext(ScopedAdminController, ScopedAdminController.prototype.reviewVendor, {
          sessionId: 'sess_rev',
          user: vendorReviewer,
        }),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        makeContext(ScopedAdminController, ScopedAdminController.prototype.approveSettlement, {
          sessionId: 'sess_rev',
          user: vendorReviewer,
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]?.[0] ?? '')).toContain('ADMIN_PERMISSION_DENIED');

    expect(
      guard.canActivate(
        makeContext(ScopedAdminController, ScopedAdminController.prototype.approveSettlement, {
          sessionId: 'sess_legacy',
          user: legacyAdmin,
        }),
      ),
    ).toBe(true);
  });

  it('enforces read-only, governance, finance, and revoked permission boundaries for SCOPED admins', () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    @RequireCapabilities('ADMIN')
    class GranularController {
      @RequireAdminPermissions('ADMIN_PLATFORM_READ')
      readPlatform() {}

      @RequireAdminPermissions('ADMIN_ACCOUNT_MANAGE')
      manageAccount() {}

      @RequireAdminPermissions('ADMIN_FINANCE_PREPARE')
      prepareSettlement() {}

      @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
      approveSettlement() {}

      @RequireAdminPermissions('ADMIN_PERMISSION_MANAGE')
      managePermissions() {}
    }

    const readOnlyAdmin: PublicUser = {
      ...makeUser(['BUYER', 'ADMIN']),
      role: 'ADMIN',
      adminPermissionScope: 'SCOPED',
      adminPermissions: ['ADMIN_PLATFORM_READ', 'ADMIN_AUDIT_READ'],
    };

    const governanceAdmin: PublicUser = {
      ...makeUser(['BUYER', 'ADMIN']),
      role: 'ADMIN',
      adminPermissionScope: 'SCOPED',
      adminPermissions: ['ADMIN_ACCOUNT_READ', 'ADMIN_ACCOUNT_MANAGE', 'ADMIN_VENDOR_REVIEW'],
    };

    const financePreparer: PublicUser = {
      ...makeUser(['BUYER', 'ADMIN']),
      role: 'ADMIN',
      adminPermissionScope: 'SCOPED',
      adminPermissions: ['ADMIN_FINANCE_READ', 'ADMIN_FINANCE_PREPARE'],
    };

    // Read-only can read platform, cannot manage accounts or finance
    expect(
      guard.canActivate(
        makeContext(GranularController, GranularController.prototype.readPlatform, {
          sessionId: 's_ro',
          user: readOnlyAdmin,
        }),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        makeContext(GranularController, GranularController.prototype.manageAccount, {
          sessionId: 's_ro',
          user: readOnlyAdmin,
        }),
      ),
    ).toThrow(ForbiddenException);

    // Governance admin can manage accounts, cannot approve finance or manage permissions
    expect(
      guard.canActivate(
        makeContext(GranularController, GranularController.prototype.manageAccount, {
          sessionId: 's_gov',
          user: governanceAdmin,
        }),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        makeContext(GranularController, GranularController.prototype.managePermissions, {
          sessionId: 's_gov',
          user: governanceAdmin,
        }),
      ),
    ).toThrow(ForbiddenException);

    // Finance preparer can prepare, cannot approve (maker/checker separation)
    expect(
      guard.canActivate(
        makeContext(GranularController, GranularController.prototype.prepareSettlement, {
          sessionId: 's_fin',
          user: financePreparer,
        }),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        makeContext(GranularController, GranularController.prototype.approveSettlement, {
          sessionId: 's_fin',
          user: financePreparer,
        }),
      ),
    ).toThrow(ForbiddenException);

    // Revoked permission enforcement (immediate effect when DB-backed session returns updated grants)
    const revokedAdmin: PublicUser = {
      ...financePreparer,
      adminPermissions: ['ADMIN_FINANCE_READ'],
    };
    expect(() =>
      guard.canActivate(
        makeContext(GranularController, GranularController.prototype.prepareSettlement, {
          sessionId: 's_fin',
          user: revokedAdmin,
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
