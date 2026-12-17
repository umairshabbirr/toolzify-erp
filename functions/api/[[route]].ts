// Cloudflare Pages Function: every /api/* request is handled by the Hono app.
import app from '../../server/app.ts';
import type { Env } from '../../server/auth.ts';

export const onRequest: PagesFunction<Env> = (context) => app.fetch(context.request, context.env, context as any);
