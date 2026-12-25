import { Logger } from '@nestjs/common';
import { PrismaService, sanitizeDatabaseError } from './prisma.service';

describe('PrismaService', () => {
  let service: PrismaService;

  beforeEach(() => {
    service = new PrismaService();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('constructs a PrismaService instance with Prisma and lifecycle methods', () => {
    expect(service).toBeDefined();
    expect(typeof service.$connect).toBe('function');
    expect(typeof service.$disconnect).toBe('function');
    expect(typeof service.onModuleInit).toBe('function');
    expect(typeof service.onModuleDestroy).toBe('function');
  });

  it('calls $connect during onModuleInit', async () => {
    const connectSpy = jest.spyOn(service, '$connect').mockResolvedValue(undefined);

    await service.onModuleInit();

    expect(connectSpy).toHaveBeenCalledTimes(1);
  });

  it('calls $disconnect during onModuleDestroy', async () => {
    const disconnectSpy = jest.spyOn(service, '$disconnect').mockResolvedValue(undefined);

    await service.onModuleDestroy();

    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('surfaces connection failures without leaking credentials', async () => {
    const secretUrl = 'postgresql://revendo:super_secret_pw@db.internal:5432/revendo';
    jest.spyOn(service, '$connect').mockRejectedValue(new Error(`Can't reach ${secretUrl} password=super_secret_pw`));

    let thrownMessage = '';
    try {
      await service.onModuleInit();
    } catch (err) {
      thrownMessage = (err as Error).message;
    }

    expect(thrownMessage).toContain('Database connection failed');
    expect(thrownMessage).not.toContain('super_secret_pw');
    expect(thrownMessage).not.toContain('db.internal');
  });

  it('surfaces disconnect failures without leaking credentials', async () => {
    const secretUrl = 'postgresql://revendo:another_secret@db.internal:5432/revendo';
    jest.spyOn(service, '$disconnect').mockRejectedValue(new Error(`Disconnect error at ${secretUrl}`));

    let thrownMessage = '';
    try {
      await service.onModuleDestroy();
    } catch (err) {
      thrownMessage = (err as Error).message;
    }

    expect(thrownMessage).toContain('Database disconnection failed');
    expect(thrownMessage).not.toContain('another_secret');
    expect(thrownMessage).not.toContain('db.internal');
  });
});

describe('sanitizeDatabaseError', () => {
  it('redacts postgresql URLs and credential parameters', () => {
    const sanitized = sanitizeDatabaseError(
      new Error('Failed for postgres://user:pass123@host:5432/db with password=xyz'),
    );
    expect(sanitized).toContain('postgresql://[redacted]');
    expect(sanitized).toContain('password=[redacted]');
    expect(sanitized).not.toContain('pass123');
    expect(sanitized).not.toContain('xyz');
  });
});
