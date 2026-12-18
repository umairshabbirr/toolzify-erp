-- Renewal reminders (R4). Sending is click-to-send on WhatsApp (wa.me): the app never sends by itself.
-- One row per subscription per stage ('7', '3', '1' days before, 'today', 'expired') once you have sent it,
-- so the "to send" list shows each reminder once. channel is ready for a WhatsApp API later.
CREATE TABLE reminders (
  id INTEGER PRIMARY KEY,
  subscription_id INTEGER NOT NULL REFERENCES subscriptions(id),
  stage TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp_click',
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','skipped')),
  message TEXT,
  sent_by TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (subscription_id, stage)
);
INSERT INTO settings(key, value) VALUES
  ('reminder_template_expired', 'Hi {name}, your {product} subscription expired on {expiry}. Would you like to renew it for Rs {price}? Reply to confirm. - Toolzify')
  ON CONFLICT(key) DO NOTHING;
