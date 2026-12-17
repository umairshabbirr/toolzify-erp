// Two locks: Cloudflare Access in front of the site, and this check on every API call.
// Access signs a JWT (Cf-Access-Jwt-Assertion); we verify it against the team's public keys
// and then require the email to be an active user in our own users table.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AppError, one, stmt, type Db } from './db.ts';

export interface Env {
  DB: D1Database;
  ACCESS_TEAM_DOMAIN?: string; // e.g. https://toolzify.cloudflareaccess.com
  ACCESS_AUD?: string; // Access application audience tag
  ADMIN_EMAIL?: string; // first owner, created on first login
  DEV_USER?: string; // local development only, never set in production
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function identify(req: Request, env: Env): Promise<string> {
  if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    const token = req.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) throw new AppError(401, 'Not signed in');
    const domain = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, '');
    let jwks = jwksCache.get(domain);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(`${domain}/cdn-cgi/access/certs`));
      jwksCache.set(domain, jwks);
    }
    try {
      const { payload } = await jwtVerify(token, jwks, { issuer: domain, audience: env.ACCESS_AUD });
      const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
      if (!email) throw new Error('no email');
      return email;
    } catch {
      throw new AppError(401, 'Sign-in token is not valid');
    }
  }
  if (env.DEV_USER) return env.DEV_USER.toLowerCase();
  // Fail closed: without Access configured, nobody gets in.
  throw new AppError(503, 'Login is not configured (ACCESS_TEAM_DOMAIN / ACCESS_AUD missing)');
}

export async function authorize(db: Db, email: string, env: Env): Promise<{ email: string; role: string }> {
  let user = await one<{ email: string; role: string; active: number }>(db, 'SELECT email, role, active FROM users WHERE email = ?', email);
  if (!user) {
    const count = await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM users');
    if (count!.n === 0 && env.ADMIN_EMAIL && env.ADMIN_EMAIL.toLowerCase() === email) {
      await db.batch([
        stmt(db, "INSERT INTO users (email, role) VALUES (?, 'owner')", email),
        stmt(db, "INSERT INTO audit_log (user_email, action, entity, after_json) VALUES (?, 'create', 'user', ?)", email, JSON.stringify({ email, role: 'owner' })),
      ]);
      user = { email, role: 'owner', active: 1 };
    }
  }
  if (!user || !user.active) throw new AppError(403, `${email} is not allowed to use this system`);
  return { email: user.email, role: user.role };
}
