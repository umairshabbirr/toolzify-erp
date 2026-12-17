// Minimal database interface. Cloudflare D1 satisfies it; tests use a node:sqlite shim.
export interface Stmt {
  bind(...values: unknown[]): Stmt;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}
export interface Db {
  prepare(sql: string): Stmt;
  batch(statements: Stmt[]): Promise<unknown[]>;
}

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export const bad = (msg: string) => new AppError(400, msg);
export const notFound = (what: string) => new AppError(404, `${what} not found`);

export interface Ctx {
  db: Db;
  user: string; // email of the signed-in user
  userName: string; // their display name, written on every activity-log entry
  today: string; // YYYY-MM-DD in Asia/Karachi
  alloc: (table: string) => Promise<number>; // reserves ids within one request
  credKey?: string; // CREDENTIALS_KEY secret, only for encrypting/decrypting account passwords
  role?: string;
}

export function makeCtx(db: Db, user: string, today: string, userName = user): Ctx {
  const next: Record<string, number> = {};
  return {
    db,
    user,
    userName,
    today,
    alloc: async (table) => {
      if (next[table] === undefined) next[table] = await nextId(db, table);
      return next[table]++;
    },
  };
}

export async function all<T = any>(db: Db, sql: string, ...args: unknown[]): Promise<T[]> {
  return (await db.prepare(sql).bind(...args).all<T>()).results;
}
export async function one<T = any>(db: Db, sql: string, ...args: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...args).first<T>();
}
export function stmt(db: Db, sql: string, ...args: unknown[]): Stmt {
  return db.prepare(sql).bind(...args.map((a) => (a === undefined ? null : a)));
}

/** Reserve the next ids for a table. D1 has no interactive transactions, so writes are
 *  prepared with known ids and committed together in one atomic batch. If two writes
 *  race for the same id, the batch fails on the primary key and nothing is written. */
export async function nextId(db: Db, table: string): Promise<number> {
  const r = await one<{ n: number }>(db, `SELECT COALESCE(MAX(id), 0) + 1 AS n FROM ${table}`);
  return r!.n;
}

export function audit(ctx: Ctx, action: string, entity: string, entityId: number | null, before: unknown, after: unknown): Stmt {
  return stmt(
    ctx.db,
    `INSERT INTO audit_log (user_email, user_name, action, entity, entity_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ctx.user,
    ctx.userName,
    action,
    entity,
    entityId,
    before == null ? null : JSON.stringify(before),
    after == null ? null : JSON.stringify(after),
  );
}

// ---- input validation helpers ----
export function int(v: unknown, name: string, opts: { min?: number; allowNull?: boolean } = {}): number {
  if ((v === null || v === undefined || v === '') && opts.allowNull) return null as unknown as number;
  const n = typeof v === 'string' ? Number(v) : (v as number);
  if (typeof n !== 'number' || !Number.isInteger(n)) throw bad(`${name} must be a whole number`);
  if (opts.min !== undefined && n < opts.min) throw bad(`${name} must be at least ${opts.min}`);
  return n;
}
export function str(v: unknown, name: string, opts: { required?: boolean; max?: number } = {}): string | null {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) {
    if (opts.required) throw bad(`${name} is required`);
    return null;
  }
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  const s = v.trim();
  if (s.length > (opts.max ?? 500)) throw bad(`${name} is too long`);
  return s;
}
export function date(v: unknown, name: string): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v + 'T00:00:00Z'))) {
    throw bad(`${name} must be a date (YYYY-MM-DD)`);
  }
  return v;
}
export function oneOf<T extends string>(v: unknown, name: string, options: readonly T[]): T {
  if (!options.includes(v as T)) throw bad(`${name} must be one of: ${options.join(', ')}`);
  return v as T;
}

export function karachiToday(now = new Date()): string {
  // Asia/Karachi is UTC+5 all year (no daylight saving).
  return new Date(now.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDuration(start: string, value: number, unit: 'day' | 'month' | 'year'): string {
  const d = new Date(start + 'T00:00:00Z');
  if (unit === 'day') d.setUTCDate(d.getUTCDate() + value);
  else {
    const months = unit === 'month' ? value : value * 12;
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + months);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}
