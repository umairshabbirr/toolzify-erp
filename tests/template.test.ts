import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fillTemplate } from '../shared/template.ts';

const tpl = readFileSync(new URL('../migrations/0013_renewal_message.sql', import.meta.url), 'utf8').match(/'(🔔[\s\S]*?💜)'/u)![1];

test('renewal message fills product, account email and expiry, keeping the wording', () => {
  const out = fillTemplate(tpl, { name: 'Ali', product: 'Netflix Premium', email: 'acc1@toolzify.co', expiry: '10 Jan 2027', price: '1,000', days: '3' });
  assert.equal(out, `🔔 *Time to Renew Your Subscription!*

Your *Netflix Premium* subscription is about to expire.

📧 *Email:* acc1@toolzify.co

📅 *Expires on:* 10 Jan 2027

📲 Reply *RENEW* to continue your subscription without interruption.

Thank you for choosing *Toolzify!* 💜`);
});

test('the email line is left out when the subscription has no account', () => {
  const out = fillTemplate(tpl, { product: 'Canva', email: '', expiry: '10 Jan 2027' });
  assert.ok(!out.includes('Email'));
  assert.ok(out.includes('📅 *Expires on:* 10 Jan 2027'));
  assert.ok(!out.includes('\n\n\n'));
});

test('old {name} style placeholders still work', () => {
  assert.equal(fillTemplate('Hi {name}, {product} ends {expiry}', { name: 'Ali', product: 'Canva', expiry: 'today' }), 'Hi Ali, Canva ends today');
});
