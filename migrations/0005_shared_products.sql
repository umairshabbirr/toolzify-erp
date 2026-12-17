-- Optional cost-recovery tracking for products sold as seats on one shared account
-- (e.g. a Netflix or ChatGPT account split between several customers). Off by default.
ALTER TABLE products ADD COLUMN shared_account INTEGER NOT NULL DEFAULT 0 CHECK (shared_account IN (0, 1));
ALTER TABLE products ADD COLUMN seats_per_account INTEGER;   -- how many customers share one account
ALTER TABLE products ADD COLUMN account_cost INTEGER;        -- what one whole account costs you (paisa)
