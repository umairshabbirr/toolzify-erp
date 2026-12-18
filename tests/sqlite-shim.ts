// A D1-compatible wrapper around node:sqlite so the engine can be tested without Cloudflare.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import type { Db, Stmt } from '../server/db.ts';
import { makeCtx, type Ctx } from '../server/db.ts';

class ShimStmt implements Stmt {
  db: DatabaseSync;
  sql: string;
  args: unknown[];
  constructor(db: DatabaseSync, sql: string, args: unknown[] = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }
  bind(...values: unknown[]) {
    return new ShimStmt(this.db, this.sql, values.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)));
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...(this.args as any[])) as T[] };
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...(this.args as any[])) as T) ?? null;
  }
  async run() {
    return this.db.prepare(this.sql).run(...(this.args as any[]));
  }
  runSync() {
    return this.db.prepare(this.sql).run(...(this.args as any[]));
  }
}

export function freshDb(): Db {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) {
    const sql = readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8');
    if (sql.startsWith('-- seed-data')) continue; // business data (catalogue entries), not schema: tests start empty
    db.exec(sql);
  }
  return {
    prepare: (sql: string) => new ShimStmt(db, sql),
    async batch(stmts: Stmt[]) {
      // D1 batches are atomic: all or nothing.
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => (s as ShimStmt).runSync());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export function ctxFor(db: Db, today = '2027-01-05'): Ctx {
  return makeCtx(db, 'owner@test', today);
}
