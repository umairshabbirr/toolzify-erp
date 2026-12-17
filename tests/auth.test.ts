import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './sqlite-shim.ts';
import * as auth from '../server/auth.ts';

const env = { DB: null as any, ADMIN_EMAIL: 'owner@example.com', SETUP_CODE: 'correct-horse-battery' };
const req = (cookie?: string) => new Request('https://erp.example.com/api/me', { headers: { ...(cookie ? { Cookie: cookie } : {}), 'CF-Connecting-IP': '1.2.3.4' } });

test('password login: setup code, lockout, session cookie, logout', async () => {
  const db = freshDb() as any;
  assert.equal((await auth.authStatus(db)).needs_setup, true);
  await assert.rejects(auth.setupOwner(db, req(), env, { setup_code: 'wrong', email: 'owner@example.com', password: 'longpassword1' }), /^AppError: Those details are not correct$|Those details are not correct/);
  await assert.rejects(auth.setupOwner(db, req(), env, { setup_code: env.SETUP_CODE, email: 'someone@else.com', password: 'longpassword1' }), /Those details are not correct/);
  await assert.rejects(auth.setupOwner(db, req(), env, { setup_code: env.SETUP_CODE, email: 'owner@example.com', password: 'short' }), /10 characters/);
  await auth.setupOwner(db, req(), env, { setup_code: env.SETUP_CODE, email: 'Owner@Example.com', password: 'longpassword1' });
  assert.equal((await auth.authStatus(db)).needs_setup, false);

  await assert.rejects(auth.identify(db, req(), env as any), /sign in/);
  for (let i = 0; i < 5; i++) await assert.rejects(auth.login(db, req(), { email: 'owner@example.com', password: 'nope' + i }), /wrong/);
  await assert.rejects(auth.login(db, req(), { email: 'owner@example.com', password: 'longpassword1' }), /Too many/);

  await db.prepare("UPDATE login_attempts SET at = '2000-01-01 00:00:00'").run();
  const { token } = await auth.login(db, req(), { email: 'OWNER@example.com', password: 'longpassword1' });
  const cookie = `${auth.COOKIE}=${token}`;
  assert.deepEqual(await auth.identify(db, req(cookie), env as any), { email: 'owner@example.com', role: 'owner', name: 'Umair' });
  assert.match(auth.sessionCookie(token, req()), /HttpOnly; SameSite=Strict; .*Secure/);
  const stored = (await db.prepare('SELECT id FROM sessions').all()).results;
  assert.notEqual(stored[0].id, token, 'raw token is never stored');

  await auth.logout(db, req(cookie), false);
  await assert.rejects(auth.identify(db, req(cookie), env as any), /session has ended/);
});

test('cross-site writes are blocked', () => {
  const r = new Request('https://erp.example.com/api/sales', { method: 'POST', headers: { Origin: 'https://evil.example' } });
  assert.throws(() => auth.checkOrigin(r), /another site/);
  auth.checkOrigin(new Request('https://erp.example.com/api/sales', { method: 'POST', headers: { Origin: 'https://erp.example.com' } }));
});

test('password reset: generic answers, never reveals how setup works; locks after repeated wrong tries', async () => {
  const db = freshDb() as any;
  const errs: string[] = [];
  for (let i = 0; i < 5; i++) {
    try { await auth.setupOwner(db, req(), env, { setup_code: 'guess' + i, email: 'owner@example.com', password: 'longpassword1' }); } catch (e: any) { errs.push(e.message); }
  }
  assert.ok(errs.every((m) => m === 'Those details are not correct'));
  // Even the right code is refused while locked.
  await assert.rejects(auth.setupOwner(db, req(), env, { setup_code: env.SETUP_CODE, email: 'owner@example.com', password: 'longpassword1' }), /Too many/);
  await assert.rejects(auth.setupOwner(db, req(), { ...env, SETUP_CODE: '' }, {}), (e: any) => !/SETUP_CODE|secret|GitHub/i.test(e.message));
});

