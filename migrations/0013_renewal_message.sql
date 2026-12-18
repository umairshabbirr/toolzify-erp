-- 2026-12-18: the owner's WhatsApp renewal message becomes the default reminder text.
-- Placeholders {{Product Name}}, {{Account Email}} and {{Expiry Date}} are filled for each subscription.
INSERT INTO settings(key, value) VALUES ('reminder_template', '🔔 *Time to Renew Your Subscription!*

Your *{{Product Name}}* subscription is about to expire.

📧 *Email:* {{Account Email}}

📅 *Expires on:* {{Expiry Date}}

📲 Reply *RENEW* to continue your subscription without interruption.

Thank you for choosing *Toolzify!* 💜')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
