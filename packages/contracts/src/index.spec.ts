import {
  AdminListShopsQuerySchema,
  AdminListVendorApplicationsQuerySchema,
  CloseShopRequestSchema,
  CreateShopRequestSchema,
  CreateVendorApplicationRequestSchema,
  MediaReferenceIdSchema,
  PublicListShopsQuerySchema,
  PublicShopDetailSchema,
  PublicShopProductsResponseSchema,
  PublicShopSummarySchema,
  ReactivateShopRequestSchema,
  ReinstateVendorRequestSchema,
  RejectVendorApplicationRequestSchema,
  ShopSlugSchema,
  ShopStatusSchema,
  SuspendShopRequestSchema,
  SuspendVendorRequestSchema,
  UpdateShopRequestSchema,
  UpdateVendorApplicationRequestSchema,
  VendorApplicationStatusSchema,
  WithdrawVendorApplicationRequestSchema,
  isReservedShopSlug,
  normalizeShopSlug,
  AccountCapabilitySchema,
  AccountSessionSummarySchema,
  AccountSessionsResponseSchema,
  AuthMessageResponseSchema,
  CsrfTokenResponseSchema,
  LoginRequestSchema,
  PasswordResetCompleteRequestSchema,
  PasswordResetRequestSchema,
  RecoveryMessageResponseSchema,
  RegisterRequestSchema,
  VerificationEmailResendRequestSchema,
  VerifyEmailRequestSchema,
  ApiErrorSchema,
  CurrencySchema,
  DisplayNameSchema,
  EmailSchema,
  HealthResponseSchema,
  MinorUnitsSchema,
  PaginationInputSchema,
  PasswordSchema,
  PositiveMinorUnitsSchema,
  PublicUserSchema,
  ReadinessResponseSchema,
  SellerStatusSchema,
  UpdateAccountProfileRequestSchema,
  UserRoleSchema,
  UserStatusSchema,
  bigIntToMinorUnits,
  formatKes,
  normalizeEmail,
  normalizeKenyaPhone,
} from './index';

describe('CurrencySchema', () => {
  it('accepts KES and rejects anything else', () => {
    expect(CurrencySchema.safeParse('KES').success).toBe(true);
    expect(CurrencySchema.safeParse('USD').success).toBe(false);
    expect(CurrencySchema.safeParse('kes').success).toBe(false);
    expect(CurrencySchema.safeParse('').success).toBe(false);
  });
});

describe('MinorUnitsSchema', () => {
  it.each(['0', '1', '125000', '9000000000000000'])('accepts %s', (v) => {
    expect(MinorUnitsSchema.safeParse(v).success).toBe(true);
  });

  it.each(['-1', '12.5', '1,000', '', ' 100', '100 ', '00', '01', 'abc', '1e3'])(
    'rejects %s',
    (v) => {
      expect(MinorUnitsSchema.safeParse(v).success).toBe(false);
    },
  );

  it('rejects values above the supported maximum', () => {
    expect(MinorUnitsSchema.safeParse('9000000000000001').success).toBe(false);
  });

  it('rejects non-string JSON numbers (precision trap)', () => {
    expect(MinorUnitsSchema.safeParse(125000).success).toBe(false);
  });
});

describe('PositiveMinorUnitsSchema', () => {
  it('requires strictly positive amounts', () => {
    expect(PositiveMinorUnitsSchema.safeParse('1').success).toBe(true);
    expect(PositiveMinorUnitsSchema.safeParse('0').success).toBe(false);
  });
});

describe('minor-unit helpers', () => {
  it('round-trips BigInt without precision loss', () => {
    expect(bigIntToMinorUnits(125000n)).toBe('125000');
    expect(() => bigIntToMinorUnits(-1n)).toThrow(RangeError);
  });

  it('formats KES for display only', () => {
    expect(formatKes('125000')).toBe('KSh 1,250.00');
    expect(formatKes(0n)).toBe('KSh 0.00');
  });
});

describe('normalizeKenyaPhone', () => {
  it.each([
    ['+254712345678', '+254712345678'],
    ['0712345678', '+254712345678'],
    ['712345678', '+254712345678'],
    ['254712345678', '+254712345678'],
    ['+254 712 345 678', '+254712345678'],
    ['0712-345-678', '+254712345678'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizeKenyaPhone(input)).toBe(expected);
  });

  it.each(['', '123', '+255712345678', '+254012345678', '071234567', '+2547123456789'])(
    'rejects %s',
    (input) => {
      expect(normalizeKenyaPhone(input)).toBeNull();
    },
  );
});

describe('PaginationInputSchema', () => {
  it('applies defaults and coerces strings', () => {
    expect(PaginationInputSchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(PaginationInputSchema.parse({ page: '2', pageSize: '10' })).toEqual({
      page: 2,
      pageSize: 10,
    });
  });

  it('rejects out-of-range values', () => {
    expect(PaginationInputSchema.safeParse({ page: 0 }).success).toBe(false);
    expect(PaginationInputSchema.safeParse({ pageSize: 101 }).success).toBe(false);
  });
});

describe('ApiErrorSchema + HealthResponseSchema', () => {
  it('accepts a standard error envelope', () => {
    expect(ApiErrorSchema.safeParse({ statusCode: 400, message: 'Bad' }).success).toBe(true);
  });

  it('accepts a valid health payload', () => {
    expect(
      HealthResponseSchema.safeParse({
        status: 'ok',
        service: 'revendo-api',
        version: '0.1.0',
        timestamp: new Date().toISOString(),
      }).success,
    ).toBe(true);
  });

  it('accepts healthy and unhealthy readiness payloads', () => {
    expect(
      ReadinessResponseSchema.safeParse({
        status: 'ok',
        service: 'revendo-api',
        version: '0.1.0',
        timestamp: new Date().toISOString(),
        checks: { application: 'ok', database: 'ok' },
      }).success,
    ).toBe(true);

    expect(
      ReadinessResponseSchema.safeParse({
        status: 'error',
        service: 'revendo-api',
        version: '0.1.0',
        timestamp: new Date().toISOString(),
        checks: { application: 'ok', database: 'error' },
      }).success,
    ).toBe(true);
  });
});

describe('Identity contracts (Phase 2.1)', () => {
  it('validates UserRole, UserStatus, SellerStatus, and AccountCapability enums', () => {
    expect(UserRoleSchema.options).toEqual(['USER', 'SUPPORT', 'ADMIN']);
    expect(UserStatusSchema.options).toEqual([
      'PENDING_VERIFICATION',
      'ACTIVE',
      'SUSPENDED',
      'DEACTIVATED',
    ]);
    expect(SellerStatusSchema.options).toEqual(['PENDING', 'APPROVED', 'SUSPENDED']);
    expect(AccountCapabilitySchema.options).toEqual(['BUYER', 'VENDOR', 'SUPPORT', 'ADMIN']);
  });

  it('normalizes and validates emails', () => {
    expect(normalizeEmail('  Buyer@ReVendo.CO.KE ')).toBe('buyer@revendo.co.ke');
    expect(EmailSchema.parse('  Buyer@ReVendo.CO.KE ')).toBe('buyer@revendo.co.ke');
    expect(EmailSchema.safeParse('not-an-email').success).toBe(false);
  });

  it('validates display names and password policy bounds', () => {
    expect(DisplayNameSchema.parse('  Wanjiku Kamau  ')).toBe('Wanjiku Kamau');
    expect(DisplayNameSchema.safeParse('A').success).toBe(false);
    expect(PasswordSchema.safeParse('short').success).toBe(false);
    expect(PasswordSchema.safeParse('correct-horse-battery-staple').success).toBe(true);
    expect(PasswordSchema.safeParse('x'.repeat(129)).success).toBe(false);
  });

  it('validates PublicUserSchema without credential fields', () => {
    const now = new Date().toISOString();
    const parsed = PublicUserSchema.safeParse({
      id: 'c123456789012345678901234',
      email: 'wanjiku@revendo.co.ke',
      phone: '+254712345678',
      displayName: 'Wanjiku Kamau',
      role: 'USER',
      status: 'ACTIVE',
      capabilities: ['BUYER', 'VENDOR'],
      emailVerifiedAt: now,
      phoneVerifiedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    expect(parsed.success).toBe(true);
    expect('passwordHash' in PublicUserSchema.shape).toBe(false);
  });
});

describe('Auth contracts (Phase 2.2)', () => {
  it('validates RegisterRequestSchema and rejects privileged or unknown fields', () => {
    expect(
      RegisterRequestSchema.safeParse({
        email: '  Buyer@ReVendo.co.ke ',
        password: 'nairobi-secure-pass-2026',
        displayName: 'Amina Hassan',
        phone: '0712345678',
      }).success,
    ).toBe(true);

    expect(
      RegisterRequestSchema.safeParse({
        email: 'buyer@revendo.co.ke',
        password: 'nairobi-secure-pass-2026',
        displayName: 'Amina Hassan',
        role: 'ADMIN',
      }).success,
    ).toBe(false);

    expect(
      RegisterRequestSchema.safeParse({
        email: 'buyer@revendo.co.ke',
        password: 'nairobi-secure-pass-2026',
        displayName: 'Amina Hassan',
        status: 'ACTIVE',
      }).success,
    ).toBe(false);
  });

  it('validates VerifyEmailRequestSchema, LoginRequestSchema, and auth responses', () => {
    expect(VerifyEmailRequestSchema.safeParse({ token: 'a'.repeat(32) }).success).toBe(true);
    expect(VerifyEmailRequestSchema.safeParse({ token: 'short' }).success).toBe(false);
    expect(
      LoginRequestSchema.safeParse({ email: 'a@b.co.ke', password: 'secret', extra: 1 }).success,
    ).toBe(false);
    expect(AuthMessageResponseSchema.safeParse({ message: 'ok' }).success).toBe(true);
    expect(CsrfTokenResponseSchema.safeParse({ csrfToken: 'tok' }).success).toBe(true);
  });
});

describe('Account contracts (Phase 2.3)', () => {
  it('validates UpdateAccountProfileRequestSchema and rejects privileged or unverified fields', () => {
    expect(
      UpdateAccountProfileRequestSchema.parse({ displayName: '  Wanjiku Kamau  ' }),
    ).toEqual({ displayName: 'Wanjiku Kamau' });

    for (const payload of [
      { displayName: 'A' },
      { displayName: 'Valid Name', role: 'ADMIN' },
      { displayName: 'Valid Name', status: 'ACTIVE' },
      { displayName: 'Valid Name', capabilities: ['ADMIN'] },
      { displayName: 'Valid Name', email: 'other@revendo.co.ke' },
      { displayName: 'Valid Name', phone: '+254712345678' },
      { displayName: 'Valid Name', sellerProfile: { status: 'APPROVED' } },
      { displayName: 'Valid Name', emailVerifiedAt: new Date().toISOString() },
      { displayName: 'Valid Name', passwordHash: 'hash' },
    ]) {
      expect(UpdateAccountProfileRequestSchema.safeParse(payload).success).toBe(false);
    }
  });

  it('validates AccountSessionSummarySchema without tokenHash or userId', () => {
    const now = new Date().toISOString();
    const parsed = AccountSessionsResponseSchema.safeParse({
      sessions: [
        {
          id: 'c123456789012345678901234',
          ip: '127.0.0.1',
          userAgent: 'Mozilla/5.0',
          expiresAt: now,
          lastUsedAt: now,
          createdAt: now,
          isCurrent: true,
        },
      ],
    });
    expect(parsed.success).toBe(true);
    expect('tokenHash' in AccountSessionSummarySchema.shape).toBe(false);
    expect('userId' in AccountSessionSummarySchema.shape).toBe(false);
  });
});

describe('Account recovery contracts (Phase 2.4)', () => {
  it('validates PasswordResetRequestSchema and VerificationEmailResendRequestSchema with email normalization', () => {
    expect(PasswordResetRequestSchema.parse({ email: '  Buyer@ReVendo.CO.KE ' })).toEqual({
      email: 'buyer@revendo.co.ke',
    });
    expect(VerificationEmailResendRequestSchema.parse({ email: '  Buyer@ReVendo.CO.KE ' })).toEqual({
      email: 'buyer@revendo.co.ke',
    });
    expect(PasswordResetRequestSchema.safeParse({ email: 'invalid' }).success).toBe(false);
    expect(
      PasswordResetRequestSchema.safeParse({ email: 'a@b.co.ke', userId: 'u_1' }).success,
    ).toBe(false);
    expect(
      VerificationEmailResendRequestSchema.safeParse({ email: 'a@b.co.ke', status: 'ACTIVE' })
        .success,
    ).toBe(false);
  });

  it('validates PasswordResetCompleteRequestSchema and rejects weak passwords or unknown fields', () => {
    expect(
      PasswordResetCompleteRequestSchema.parse({
        token: `  ${'a'.repeat(32)}  `,
        password: 'new-strong-password-2026',
      }),
    ).toEqual({
      token: 'a'.repeat(32),
      password: 'new-strong-password-2026',
    });

    for (const payload of [
      { token: 'short', password: 'new-strong-password-2026' },
      { token: 'a'.repeat(32), password: 'short' },
      { token: 'a'.repeat(32), password: 'x'.repeat(129) },
      { token: 'a'.repeat(32), password: 'new-strong-password-2026', userId: 'u_1' },
      { token: 'a'.repeat(32), password: 'new-strong-password-2026', role: 'ADMIN' },
      { token: 'a'.repeat(32), password: 'new-strong-password-2026', purpose: 'PASSWORD_RESET' },
    ]) {
      expect(PasswordResetCompleteRequestSchema.safeParse(payload).success).toBe(false);
    }

    expect(RecoveryMessageResponseSchema.safeParse({ message: 'ok' }).success).toBe(true);
  });
});

describe('Vendor onboarding contracts (Phase 3.1)', () => {
  it('validates VendorApplicationStatusSchema', () => {
    for (const status of [
      'DRAFT',
      'PENDING_REVIEW',
      'APPROVED',
      'REJECTED',
      'SUSPENDED',
      'WITHDRAWN',
    ]) {
      expect(VendorApplicationStatusSchema.safeParse(status).success).toBe(true);
    }
    expect(VendorApplicationStatusSchema.safeParse('ACTIVE').success).toBe(false);
  });

  it('validates CreateVendorApplicationRequestSchema and rejects privileged/unknown fields', () => {
    const valid = CreateVendorApplicationRequestSchema.parse({
      businessName: '  Nairobi Silicon Hub  ',
      businessDescription: 'Enterprise laptops, servers, and networking gear in Nairobi.',
      businessLocation: 'Kimathi Street, 3rd Floor',
      county: 'Nairobi',
      town: 'Nairobi',
      businessEmail: 'Sales@NairobiSilicon.co.ke',
      businessPhone: '0712345678',
      supportingDocuments: [{ label: 'Business Permit', reference: 'permits/2026/001' }],
    });

    expect(valid.businessName).toBe('Nairobi Silicon Hub');
    expect(valid.businessEmail).toBe('sales@nairobsilicon.co.ke'.replace('bs', 'bis'));

    for (const bad of [
      {
        businessName: 'Nairobi Silicon Hub',
        businessDescription: 'Enterprise laptops and networking gear.',
        businessLocation: 'Kimathi Street',
        county: 'Nairobi',
        town: 'Nairobi',
        status: 'APPROVED',
      },
      {
        businessName: 'Nairobi Silicon Hub',
        businessDescription: 'Enterprise laptops and networking gear.',
        businessLocation: 'Kimathi Street',
        county: 'Nairobi',
        town: 'Nairobi',
        userId: 'user_123',
      },
    ]) {
      expect(CreateVendorApplicationRequestSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('validates UpdateVendorApplicationRequestSchema requires at least one field', () => {
    expect(UpdateVendorApplicationRequestSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateVendorApplicationRequestSchema.safeParse({ town: 'Westlands' }).success,
    ).toBe(true);
  });

  it('validates Reject, Suspend, Withdraw, and Admin query schemas', () => {
    expect(RejectVendorApplicationRequestSchema.safeParse({ reason: 'Incomplete' }).success).toBe(
      true,
    );
    expect(RejectVendorApplicationRequestSchema.safeParse({ reason: 'no' }).success).toBe(false);
    expect(SuspendVendorRequestSchema.safeParse({ reason: 'Policy violation' }).success).toBe(true);
    expect(WithdrawVendorApplicationRequestSchema.safeParse({}).success).toBe(true);
    expect(
      AdminListVendorApplicationsQuerySchema.parse({ page: '2', status: 'PENDING_REVIEW' }),
    ).toEqual({ page: 2, pageSize: 20, status: 'PENDING_REVIEW' });
  });
});

describe('Vendor shop contracts (Phase 3.2)', () => {
  it('validates ShopStatusSchema', () => {
    for (const status of ['DRAFT', 'ACTIVE', 'SUSPENDED', 'CLOSED']) {
      expect(ShopStatusSchema.safeParse(status).success).toBe(true);
    }
    expect(ShopStatusSchema.safeParse('PENDING').success).toBe(false);
  });

  it('normalizes slugs and rejects reserved or malformed slugs', () => {
    expect(normalizeShopSlug('  Nairobi Silicon Hub! ')).toBe('nairobi-silicon-hub');
    expect(normalizeShopSlug('---A & B   Tech---')).toBe('a-b-tech');
    expect(isReservedShopSlug('admin')).toBe(true);
    expect(isReservedShopSlug('API')).toBe(true);
    expect(isReservedShopSlug('nairobi-silicon-hub')).toBe(false);

    expect(ShopSlugSchema.parse('  Nairobi-Tech-Hub ')).toBe('nairobi-tech-hub');
    for (const bad of ['ab', 'admin', 'vendors', 'shops', 'checkout', 'a--b', '-abc', 'abc-', 'a_b']) {
      expect(ShopSlugSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('validates MediaReferenceIdSchema and rejects URLs or traversal', () => {
    expect(MediaReferenceIdSchema.safeParse('shops/logo_nairobi_01').success).toBe(true);
    expect(MediaReferenceIdSchema.safeParse('asset-12345').success).toBe(true);
    for (const bad of [
      'https://example.com/logo.png',
      'http://cdn.local/banner.jpg',
      '//evil.com/x.png',
      '../secret/file',
      'shops//logo',
      'ab',
    ]) {
      expect(MediaReferenceIdSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('validates CreateShopRequestSchema and UpdateShopRequestSchema and rejects privileged fields', () => {
    expect(CreateShopRequestSchema.safeParse({}).success).toBe(true);
    expect(
      CreateShopRequestSchema.parse({
        name: '  Kimathi Servers Ltd ',
        slug: 'kimathi-servers',
        county: 'Nairobi',
        town: 'Nairobi',
        publicEmail: 'Shop@KimathiServers.co.ke',
      }),
    ).toEqual({
      name: 'Kimathi Servers Ltd',
      slug: 'kimathi-servers',
      county: 'Nairobi',
      town: 'Nairobi',
      publicEmail: 'shop@kimathiservers.co.ke',
    });

    expect(UpdateShopRequestSchema.safeParse({}).success).toBe(false);
    for (const bad of [
      { name: 'Valid Shop', status: 'ACTIVE' },
      { name: 'Valid Shop', sellerProfileId: 'sp_1' },
      { name: 'Valid Shop', suspensionReason: 'none' },
      { name: 'Valid Shop', publishedAt: new Date().toISOString() },
    ]) {
      expect(CreateShopRequestSchema.safeParse(bad).success).toBe(false);
      expect(UpdateShopRequestSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('validates moderation, reinstatement, and query schemas', () => {
    expect(CloseShopRequestSchema.safeParse({}).success).toBe(true);
    expect(SuspendShopRequestSchema.safeParse({ reason: 'Counterfeit listing' }).success).toBe(true);
    expect(SuspendShopRequestSchema.safeParse({ reason: 'no' }).success).toBe(false);
    expect(ReactivateShopRequestSchema.safeParse({ reason: 'Resolved' }).success).toBe(true);
    expect(ReinstateVendorRequestSchema.safeParse({ reason: 'Appeal approved' }).success).toBe(true);

    expect(
      PublicListShopsQuerySchema.parse({ page: '1', county: 'Nairobi', sort: 'name_asc' }),
    ).toEqual({ page: 1, pageSize: 20, county: 'Nairobi', sort: 'name_asc' });
    expect(
      AdminListShopsQuerySchema.parse({ page: '2', status: 'SUSPENDED' }),
    ).toEqual({ page: 2, pageSize: 20, status: 'SUSPENDED' });

    const now = new Date().toISOString();
    expect(
      PublicShopSummarySchema.safeParse({
        id: 'shop_1',
        name: 'Kimathi Servers',
        slug: 'kimathi-servers',
        shortDescription: null,
        logoMediaId: null,
        county: 'Nairobi',
        town: 'Nairobi',
        publishedAt: now,
        vendor: { displayName: 'Amina Hassan' },
      }).success,
    ).toBe(true);
    expect(
      PublicShopDetailSchema.safeParse({
        id: 'shop_1',
        name: 'Kimathi Servers',
        slug: 'kimathi-servers',
        shortDescription: null,
        description: null,
        logoMediaId: null,
        bannerMediaId: null,
        county: 'Nairobi',
        town: 'Nairobi',
        publicEmail: null,
        publicPhone: null,
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
        vendor: { displayName: 'Amina Hassan' },
      }).success,
    ).toBe(true);
    expect(
      PublicShopProductsResponseSchema.safeParse({ data: [], page: 1, pageSize: 20, total: 0 }).success,
    ).toBe(true);
  });
});
