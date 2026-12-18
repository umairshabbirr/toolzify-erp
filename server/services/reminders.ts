// Renewal reminders: which customers to message today, and a log of what you sent.
// Nothing is sent automatically. You press WhatsApp (wa.me click-to-send), then the reminder is logged.
import { all, audit, bad, int, one, oneOf, stmt, type Ctx } from '../db.ts';
import { getSetting } from './ledger.ts';
import { listSubscriptions } from './sales.ts';

const EXPIRED_WINDOW = 7; // expired subscriptions get one "expired" reminder within a week of expiry

/** The stage a subscription is in today: the smallest reminder day that has been reached. */
export function stageFor(daysLeft: number, days: number[]): string | null {
  if (daysLeft < 0) return daysLeft >= -EXPIRED_WINDOW ? 'expired' : null;
  if (daysLeft === 0) return 'today';
  const reached = days.filter((d) => daysLeft <= d).sort((a, b) => a - b);
  return reached.length ? String(reached[0]) : null;
}

export async function reminderDays(ctx: Ctx): Promise<number[]> {
  const raw = (await getSetting(ctx, 'reminder_days')) || '7,3,1';
  return raw.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
}

/** Reminders due today that you haven't sent or skipped yet. */
export async function dueReminders(ctx: Ctx) {
  const days = await reminderDays(ctx);
  const max = Math.max(0, ...days);
  const subs = await listSubscriptions(ctx, { status: 'open', within_days: max });
  if (!subs.length) return [];
  const done = await all<{ subscription_id: number; stage: string }>(
    ctx.db,
    `SELECT subscription_id, stage FROM reminders WHERE subscription_id IN (${subs.map(() => '?').join(',')})`,
    ...subs.map((s) => s.id),
  );
  const seen = new Set(done.map((d) => `${d.subscription_id}:${d.stage}`));
  // A renewed subscription (renewed_to_id set) is closed, so it never appears here.
  return subs
    .map((s) => ({ ...s, stage: stageFor(s.days_left, days) }))
    .filter((s) => s.stage && !seen.has(`${s.id}:${s.stage}`));
}

/** Log of reminders, newest first (optionally for one subscription). */
export async function listReminders(ctx: Ctx, opts: { subscription_id?: number; limit?: number } = {}) {
  return all(
    ctx.db,
    `SELECT r.*, s.product_name, s.expiry_date, c.id AS customer_id, c.name AS customer_name, c.code AS customer_code
       FROM reminders r JOIN subscriptions s ON s.id = r.subscription_id JOIN customers c ON c.id = s.customer_id
      ${opts.subscription_id ? 'WHERE r.subscription_id = ?' : ''} ORDER BY r.id DESC LIMIT ?`,
    ...(opts.subscription_id ? [opts.subscription_id] : []),
    Math.min(opts.limit ?? 100, 500),
  );
}

/** Records that you sent (or chose to skip) a reminder. Called after the WhatsApp link was opened. */
export async function logReminder(ctx: Ctx, body: any) {
  const subId = int(body.subscription_id, 'Subscription');
  const sub = await one<any>(ctx.db, 'SELECT * FROM subscriptions WHERE id = ?', subId);
  if (!sub) throw bad('Subscription not found');
  const stage = String(body.stage ?? '');
  const days = await reminderDays(ctx);
  if (!['today', 'expired', ...days.map(String)].includes(stage)) throw bad('Unknown reminder stage');
  const status = oneOf(body.status ?? 'sent', 'Status', ['sent', 'skipped'] as const);
  const message = typeof body.message === 'string' ? body.message.slice(0, 1000) : null;
  const id = await ctx.alloc('reminders');
  await ctx.db.batch([
    stmt(ctx.db, 'INSERT INTO reminders (id, subscription_id, stage, status, message, sent_by) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(subscription_id, stage) DO NOTHING', id, subId, stage, status, message, ctx.userName || ctx.user),
    audit(ctx, status === 'sent' ? 'remind' : 'skip_reminder', 'subscription', subId, null, { stage }),
  ]);
  return { ok: true };
}

/** Last reminder per open subscription, for the renewal board. */
export async function lastReminders(ctx: Ctx) {
  return all<{ subscription_id: number; stage: string; status: string; sent_at: string }>(
    ctx.db,
    `SELECT r.subscription_id, r.stage, r.status, r.sent_at FROM reminders r
      WHERE r.id = (SELECT MAX(id) FROM reminders x WHERE x.subscription_id = r.subscription_id)
        AND r.subscription_id IN (SELECT id FROM subscriptions WHERE final_status IS NULL)`,
  );
}
