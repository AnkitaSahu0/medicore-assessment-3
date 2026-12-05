import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DataType, newDb } from 'pg-mem';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';
import { env } from '../config/env.js';

export type Database = NodePgDatabase<typeof schema>;

export interface DbContext {
  db: Database;
  driver: 'postgres' | 'pgmem';
  execSql: (sqlText: string) => Promise<void>;
  ping: () => Promise<boolean>;
  close: () => Promise<void>;
}

let activeContext: DbContext | null = null;

function stripPgOnlyBlocks(sqlText: string): string {
  // pg-mem handles standard PostgreSQL DDL/constraints/indexes, while PL/pgSQL triggers and extensions are Postgres-only
  const withoutExtension = sqlText.replace(/CREATE EXTENSION IF NOT EXISTS[^;]+;/gi, '');
  const triggerIdx = withoutExtension.indexOf('-- Database-level guard:');
  return triggerIdx >= 0 ? withoutExtension.slice(0, triggerIdx) : withoutExtension;
}

export async function createDbContext(options?: {
  driver?: 'postgres' | 'pgmem';
  databaseUrl?: string;
}): Promise<DbContext> {
  const driver = options?.driver ?? env.databaseDriver;

  if (driver === 'postgres') {
    const pool = new Pool({
      connectionString: options?.databaseUrl ?? env.databaseUrl,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
    const db = drizzlePg(pool, { schema });
    return {
      db,
      driver: 'postgres',
      execSql: async (sqlText: string) => {
        await pool.query(sqlText);
      },
      ping: async () => {
        await pool.query('SELECT 1');
        return true;
      },
      close: async () => {
        await pool.end();
      },
    };
  }

  const mem = newDb({ autoCreateForeignKeyIndices: true });
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: DataType.uuid,
    implementation: () => crypto.randomUUID(),
    impure: true,
  });
  mem.public.registerFunction({
    name: 'now',
    returns: DataType.timestamptz,
    implementation: () => new Date(),
    impure: true,
  });

  const adapter = mem.adapters.createPg();
  const rawPool = new adapter.Pool();

  // Wrap query() on pool and clients so Drizzle's rowMode: 'array' and Postgres-only FOR UPDATE work seamlessly on pg-mem
  function wrapPgClient(target: any) {
    const origQuery = target.query.bind(target);
    target.query = async (queryTextOrConfig: any, values?: any) => {
      if (queryTextOrConfig && typeof queryTextOrConfig === 'object') {
        const isArrayMode = queryTextOrConfig.rowMode === 'array';
        const cleanedText = String(queryTextOrConfig.text ?? '').replace(/\bFOR\s+UPDATE\b/gi, '');
        const { rowMode: _rm, types: _types, ...rest } = queryTextOrConfig;
        const result = await origQuery({ ...rest, text: cleanedText }, values);
        if (isArrayMode && Array.isArray(result?.rows)) {
          const fieldNames =
            Array.isArray(result?.fields) && result.fields.length > 0
              ? result.fields.map((f: any) => f.name)
              : null;
          result.rows = result.rows.map((row: Record<string, unknown>) =>
            fieldNames ? fieldNames.map((name: string) => row[name]) : Object.values(row)
          );
        }
        return result;
      }
      const cleanedSql =
        typeof queryTextOrConfig === 'string'
          ? queryTextOrConfig.replace(/\bFOR\s+UPDATE\b/gi, '')
          : queryTextOrConfig;
      return origQuery(cleanedSql, values);
    };
    return target;
  }

  wrapPgClient(rawPool);
  const origConnect = rawPool.connect.bind(rawPool);
  rawPool.connect = async () => {
    const client = await origConnect();
    return wrapPgClient(client);
  };

  const pool = rawPool as unknown as Pool;
  const db = drizzlePg(pool, { schema });

  return {
    db,
    driver: 'pgmem',
    execSql: async (sqlText: string) => {
      mem.public.none(stripPgOnlyBlocks(sqlText));
    },
    ping: async () => {
      mem.public.one('SELECT 1 AS ok');
      return true;
    },
    close: async () => {
      // In-memory pg-mem instance requires no socket teardown
    },
  };
}

export async function getDbContext(): Promise<DbContext> {
  if (!activeContext) {
    activeContext = await createDbContext();
  }
  return activeContext;
}

export function setDbContext(ctx: DbContext): void {
  activeContext = ctx;
}

export async function runMigrations(ctx: DbContext): Promise<void> {
  const candidates = [
    path.resolve(__dirname, './migrations'),
    path.resolve(__dirname, '../../src/db/migrations'),
    path.resolve(process.cwd(), 'src/db/migrations'),
    path.resolve(process.cwd(), 'apps/api/src/db/migrations'),
  ];
  const migrationsDir = candidates.find((p) => fs.existsSync(p));
  if (!migrationsDir) {
    throw new Error(`Migrations directory not found. Checked: ${candidates.join(', ')}`);
  }
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sqlText = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    await ctx.execSql(sqlText);
  }
}

export { schema };
