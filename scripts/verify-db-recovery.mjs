#!/usr/bin/env node
/**
 * Phase 7.4 non-production database backup & recovery verification utility.
 *
 * Safety invariants:
 * - Refuses to run when NODE_ENV=production.
 * - Refuses source or target databases whose host is not localhost/127.0.0.1
 *   or whose database name appears to be production.
 * - Never restores over an existing database; creates a fresh timestamped database,
 *   restores into it, verifies schema/migrations/invariants, and drops only the
 *   temporary verification database.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

function assertSafeNonProdTarget(dbUrl) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing database recovery test when NODE_ENV=production.');
  }
  const parsed = new URL(dbUrl);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('DATABASE_URL must be a postgres/postgresql URL.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error(`Refusing non-local database host "${host}" for recovery test.`);
  }
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName || /prod/i.test(dbName)) {
    throw new Error(`Refusing database name "${dbName}" for recovery test.`);
  }
  return { parsed, dbName };
}

function runPg(bin, args, env) {
  return execFileSync(bin, args, {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function main() {
  loadDotEnvIfNeeded();
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) {
    throw new Error('DATABASE_URL is not set.');
  }

  const { parsed, dbName: sourceDb } = assertSafeNonProdTarget(sourceUrl);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tempDb = `revendo_recovery_verify_${Date.now()}`;
  const dumpPath = path.join(os.tmpdir(), `revendo-backup-${timestamp}.dump`);

  const pgEnv = {
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || '5432',
    PGUSER: decodeURIComponent(parsed.username || 'postgres'),
    PGPASSWORD: decodeURIComponent(parsed.password || ''),
  };

  const adminUser = process.env.RECOVERY_ADMIN_USER || 'postgres';
  const adminPgEnv = {
    ...pgEnv,
    PGUSER: adminUser,
  };
  if (!process.env.RECOVERY_ADMIN_PASSWORD && adminUser !== pgEnv.PGUSER) {
    delete adminPgEnv.PGPASSWORD;
  } else if (process.env.RECOVERY_ADMIN_PASSWORD) {
    adminPgEnv.PGPASSWORD = process.env.RECOVERY_ADMIN_PASSWORD;
  }

  console.log(`Source DB: ${sourceDb} (localhost:${pgEnv.PGPORT})`);
  console.log(`Temp restore DB: ${tempDb}`);

  try {
    // 1. Create custom-format backup
    runPg('pg_dump', ['-Fc', '-d', sourceDb, '-f', dumpPath], pgEnv);
    const stat = fs.statSync(dumpPath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error('Backup dump artifact is missing or empty.');
    }
    console.log(`Backup artifact created: ${dumpPath} (${stat.size} bytes)`);

    // 2. Create fresh empty verification database
    try {
      runPg(
        'psql',
        ['-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `CREATE DATABASE "${tempDb}";`],
        pgEnv,
      );
    } catch {
      runPg(
        'psql',
        [
          '-d',
          'postgres',
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          `CREATE DATABASE "${tempDb}" OWNER "${pgEnv.PGUSER}";`,
        ],
        adminPgEnv,
      );
    }

    // 3. Restore backup into temporary database
    runPg('pg_restore', ['-d', tempDb, '--no-owner', '--no-privileges', dumpPath], pgEnv);
    console.log('pg_restore completed successfully.');

    // 4. Verify migrations, representative counts, and invariants
    const query = (sql) =>
      runPg('psql', ['-d', tempDb, '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql], pgEnv);

    const migrationCount = Number(
      query(
        'SELECT COUNT(*) FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL;',
      ),
    );
    const sourceMigrationCount = Number(
      runPg(
        'psql',
        [
          '-d',
          sourceDb,
          '-t',
          '-A',
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          'SELECT COUNT(*) FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL;',
        ],
        pgEnv,
      ),
    );
    if (migrationCount !== sourceMigrationCount || migrationCount < 19) {
      throw new Error(
        `Migration count mismatch: restored=${migrationCount}, source=${sourceMigrationCount}`,
      );
    }

    const imbalancedJournals = Number(
      query(
        'SELECT COUNT(*) FROM (SELECT "journalEntryId" FROM "JournalLine" GROUP BY "journalEntryId" HAVING SUM("debitMinor") <> SUM("creditMinor")) t;',
      ),
    );
    if (imbalancedJournals !== 0) {
      throw new Error(`Found ${imbalancedJournals} imbalanced journal entries in restored DB.`);
    }

    const invalidInventory = Number(
      query(
        'SELECT COUNT(*) FROM "ProductOffer" WHERE "reservedQuantity" < 0 OR "reservedQuantity" > "stockQuantity";',
      ),
    );
    if (invalidInventory !== 0) {
      throw new Error(`Found ${invalidInventory} invalid inventory rows in restored DB.`);
    }

    const userCount = Number(query('SELECT COUNT(*) FROM "User";'));
    const sourceUserCount = Number(
      runPg('psql', ['-d', sourceDb, '-t', '-A', '-c', 'SELECT COUNT(*) FROM "User";'], pgEnv),
    );
    if (userCount !== sourceUserCount) {
      throw new Error(`User count mismatch: restored=${userCount}, source=${sourceUserCount}`);
    }

    const tableCount = Number(
      query(
        "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';",
      ),
    );

    console.log(
      JSON.stringify(
        {
          status: 'VERIFIED',
          sourceDb,
          restoredDb: tempDb,
          backupBytes: stat.size,
          migrationsVerified: migrationCount,
          publicTablesRestored: tableCount,
          userRowsMatched: userCount,
          imbalancedJournalEntries: imbalancedJournals,
          invalidInventoryRows: invalidInventory,
        },
        null,
        2,
      ),
    );
  } finally {
    for (const envToTry of [pgEnv, adminPgEnv]) {
      try {
        runPg(
          'psql',
          [
            '-d',
            'postgres',
            '-c',
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${tempDb}' AND pid <> pg_backend_pid();`,
          ],
          envToTry,
        );
        runPg('psql', ['-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${tempDb}";`], envToTry);
        break;
      } catch {
        // Try next credential set
      }
    }
    if (fs.existsSync(dumpPath)) {
      fs.unlinkSync(dumpPath);
    }
  }
}

main();
