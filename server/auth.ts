// Login: the ERP's own email + password, with a session cookie checked on every API call.
// Cloudflare Access stays supported as an optional outer layer (only if ACCESS_* vars are set).
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AppError, one, stmt, type Db } from './db.ts';

export interface Env {
  DB: D1Database;
  ACCESS_TEAM_DOMAIN?: string; // optional outer layer
  ACCESS_AUD?: string;
  ADMIN_EMAIL?: string; // the owner account
  SETUP_CODE?: string; // secret; needed to set or reset the owner's password
  CREDENTIALS_KEY?: string; // secret; encrypts stored account passwords
  DEV_USER?: string; // local development only, never set in production
}

export const COOKIE = 'tz_session';
const SESSION_DAYS = 7;
const MAX_FAILS_PER_EMAIL = 5;
const MAX_FAILS_PER_IP = 20;
const WINDOW_MIN = 15;
const ITERATIONS = 100_000; // Workers' PBKDF2 maximum

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // Always do the work, even for unknown users, so timing doesn't reveal which emails exist.
  const parts = (stored ?? '').split('$');
  const ok = parts.length === 4 && parts[0] === 'pbkdf2-sha256';
  const salt = ok ? unb64(parts[2]) : new Uint8Array(16);
  const got = await pbkdf2(password, salt, ok ? Number(parts[1]) : ITERATIONS);
  if (!ok) return false;
  const want = unb64(parts[3]);
  if (want.length !== got.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

async function sha256(s: string): Promise<string> {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function checkPasswordStrength(pw: unknown): string {
  if (typeof pw !== 'string' || pw.length < 10) throw new AppError(400, 'Use a password of at least 10 characters');
  if (pw.length > 200) throw new AppError(400, 'Password is too long');
  return pw;
}

const ipOf = (req: Request) => req.headers.get('CF-Connecting-IP') ?? '';
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString().replace('T', ' ').slice(0, 19);

export function readCookie(req: Request, name: string): string | null {
  const m = (req.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function sessionCookie(token: string, req: Request): string {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}
export function clearCookie(req: Request): string {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

/** Optional outer layer: when Access is configured, its JWT must be valid too. */
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
export async function checkAccess(req: Request, env: Env): Promise<void> {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return;
  const token = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) throw new AppError(401, 'Not signed in to Cloudflare Access');
  const domain = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, '');
  let jwks = jwksCache.get(domain);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${domain}/cdn-cgi/access/certs`));
    jwksCache.set(domain, jwks);
  }
  try {
    await jwtVerify(token, jwks, { issuer: domain, audience: env.ACCESS_AUD });
  } catch {
    throw new AppError(401, 'Cloudflare Access token is not valid');
  }
}

/** Blocks cross-site form posts: a write must come from our own origin. */
export function checkOrigin(req: Request): void {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  const origin = req.headers.get('Origin');
  if (origin && origin !== new URL(req.url).origin) throw new AppError(403, 'Request from another site was blocked');
}

/** Who is calling: a valid, unexpired session for an active user. */
export async function identify(db: Db, req: Request, env: Env): Promise<{ email: string; role: string; name: string }> {
  if (env.DEV_USER && !env.ACCESS_AUD) return ensureDevUser(db, env.DEV_USER.toLowerCase());
  const token = readCookie(req, COOKIE);
  if (!token) throw new AppError(401, 'Please sign in');
  const s = await one<{ user_email: string; expires_at: string }>(db, 'SELECT user_email, expires_at FROM sessions WHERE id = ?', await sha256(token));
  if (!s || s.expires_at < new Date().toISOString()) throw new AppError(401, 'Your session has ended. Please sign in again');
  const u = await one<{ email: string; role: string; active: number; display_name: string | null }>(db, 'SELECT email, role, active, display_name FROM users WHERE email = ?', s.user_email);
  if (!u || !u.active) throw new AppError(403, 'This account is disabled');
  return { email: u.email, role: u.role, name: u.display_name || u.email };
}

async function ensureDevUser(db: Db, email: string) {
  const u = await one<{ email: string; role: string; display_name: string | null }>(db, 'SELECT email, role, display_name FROM users WHERE email = ?', email);
  if (u) return { email: u.email, role: u.role, name: u.display_name || u.email };
  await db.batch([stmt(db, "INSERT INTO users (email, role, display_name) VALUES (?, 'owner', 'Umair')", email)]);
  return { email, role: 'owner', name: 'Umair' };
}

export async function authStatus(db: Db) {
  const owner = await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL AND active = 1');
  return { needs_setup: owner!.n === 0 };
}

export async function login(db: Db, req: Request, body: any): Promise<{ token: string; email: string }> {
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  if (!email || !password) throw new AppError(400, 'Enter your email and password');
  const ip = ipOf(req);
  const since = minutesAgo(WINDOW_MIN);
  const fails = await one<{ e: number; i: number }>(
    db,
    'SELECT (SELECT COUNT(*) FROM login_attempts WHERE email = ? AND ok = 0 AND at > ?) AS e, (SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND ok = 0 AND at > ?) AS i',
    email, since, ip, since,
  );
  if (fails!.e >= MAX_FAILS_PER_EMAIL || (ip && fails!.i >= MAX_FAILS_PER_IP)) {
    throw new AppError(429, `Too many wrong tries. Wait ${WINDOW_MIN} minutes and try again`);
  }
  const u = await one<{ email: string; active: number; password_hash: string | null }>(db, 'SELECT email, active, password_hash FROM users WHERE email = ?', email);
  const ok = (await verifyPassword(password, u?.password_hash ?? null)) && !!u?.active;
  const logAttempt = stmt(db, 'INSERT INTO login_attempts (email, ip, ok) VALUES (?, ?, ?)', email, ip, ok ? 1 : 0);
  if (!ok) {
    await db.batch([logAttempt]);
    throw new AppError(401, 'Email or password is wrong');
  }
  const token = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  await db.batch([
    logAttempt,
    stmt(db, 'INSERT INTO sessions (id, user_email, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)', await sha256(token), u!.email, expires, ip, (req.headers.get('User-Agent') ?? '').slice(0, 200)),
    stmt(db, "INSERT INTO audit_log (user_email, user_name, action, entity, after_json) VALUES (?, (SELECT COALESCE(display_name, email) FROM users WHERE email = ?), 'login', 'session', ?)", u!.email, u!.email, JSON.stringify({ ip })),
    stmt(db, 'DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString()),
    stmt(db, 'DELETE FROM login_attempts WHERE at < ?', minutesAgo(60 * 24 * 30)),
  ]);
  return { token, email: u!.email };
}

export async function logout(db: Db, req: Request, everywhere: boolean) {
  const token = readCookie(req, COOKIE);
  if (!token) return;
  const id = await sha256(token);
  const s = await one<{ user_email: string }>(db, 'SELECT user_email FROM sessions WHERE id = ?', id);
  if (!s) return;
  await db.batch([everywhere ? stmt(db, 'DELETE FROM sessions WHERE user_email = ?', s.user_email) : stmt(db, 'DELETE FROM sessions WHERE id = ?', id)]);
}

/** Set (first time) or reset the owner's password. Needs the SETUP_CODE secret. */
export async function setupOwner(db: Db, req: Request, env: Env, body: any) {
  // Public route: answers never say how setup works, where the code lives, or which email is the owner's.
  if (!env.SETUP_CODE || env.SETUP_CODE.length < 12 || !env.ADMIN_EMAIL) throw new AppError(503, 'Password reset is not available right now');
  const ip = ipOf(req);
  const since = minutesAgo(WINDOW_MIN);
  const recent = await one<{ all: number; mine: number }>(
    db,
    "SELECT (SELECT COUNT(*) FROM login_attempts WHERE email = '#setup' AND ok = 0 AND at > ?) AS \"all\", (SELECT COUNT(*) FROM login_attempts WHERE email = '#setup' AND ok = 0 AND ip = ? AND at > ?) AS mine",
    since, ip, since,
  );
  // Global cap stops slow guessing from many IPs; the per-IP cap stops one source hammering.
  if (recent!.all >= MAX_FAILS_PER_EMAIL * 2 || (ip && recent!.mine >= MAX_FAILS_PER_EMAIL)) throw new AppError(429, `Too many wrong tries. Wait ${WINDOW_MIN} minutes`);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const codeOk = sameText(String(body?.setup_code ?? ''), env.SETUP_CODE);
  const emailOk = sameText(email, env.ADMIN_EMAIL.toLowerCase());
  if (!codeOk || !emailOk) {
    await db.batch([stmt(db, "INSERT INTO login_attempts (email, ip, ok) VALUES ('#setup', ?, 0)", ip)]);
    throw new AppError(401, 'Those details are not correct');
  }
  const hash = await hashPassword(checkPasswordStrength(body?.password));
  const existing = await one(db, 'SELECT id FROM users WHERE email = ?', email);
  const now = new Date().toISOString();
  await db.batch([
    existing
      ? stmt(db, 'UPDATE users SET password_hash = ?, password_changed_at = ?, active = 1 WHERE email = ?', hash, now, email)
      : stmt(db, "INSERT INTO users (email, role, display_name, password_hash, password_changed_at) VALUES (?, 'owner', 'Umair', ?, ?)", email, hash, now),
    stmt(db, 'DELETE FROM sessions WHERE user_email = ?', email), // signs out every old session
    stmt(db, "INSERT INTO audit_log (user_email, user_name, action, entity, after_json) VALUES (?, (SELECT COALESCE(display_name, email) FROM users WHERE email = ?), 'set_password', 'user', ?)", email, email, JSON.stringify({ via: 'setup_code', ip })),
  ]);
}

export async function changePassword(db: Db, email: string, body: any) {
  const u = await one<{ password_hash: string | null }>(db, 'SELECT password_hash FROM users WHERE email = ?', email);
  if (!(await verifyPassword(String(body?.current_password ?? ''), u?.password_hash ?? null))) throw new AppError(400, 'Current password is wrong');
  const hash = await hashPassword(checkPasswordStrength(body?.new_password));
  await db.batch([
    stmt(db, 'UPDATE users SET password_hash = ?, password_changed_at = ? WHERE email = ?', hash, new Date().toISOString(), email),
    stmt(db, "INSERT INTO audit_log (user_email, user_name, action, entity, after_json) VALUES (?, (SELECT COALESCE(display_name, email) FROM users WHERE email = ?), 'set_password', 'user', ?)", email, email, JSON.stringify({ via: 'change' })),
  ]);
}



export async function setDisplayName(db: Db, email: string, name: unknown) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n || n.length > 40) throw new AppError(400, 'Enter a name up to 40 characters');
  await db.batch([
    stmt(db, 'UPDATE users SET display_name = ? WHERE email = ?', n, email),
    stmt(db, "INSERT INTO audit_log (user_email, user_name, action, entity, after_json) VALUES (?, ?, 'update', 'user', ?)", email, n, JSON.stringify({ display_name: n })),
  ]);
}
