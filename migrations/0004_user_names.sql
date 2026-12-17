-- People are shown and logged by name (the owner is Umair).
ALTER TABLE users ADD COLUMN display_name TEXT;
UPDATE users SET display_name = 'Umair' WHERE role = 'owner' AND display_name IS NULL;
ALTER TABLE audit_log ADD COLUMN user_name TEXT;
UPDATE audit_log SET user_name = COALESCE((SELECT display_name FROM users WHERE users.email = audit_log.user_email), user_email);
