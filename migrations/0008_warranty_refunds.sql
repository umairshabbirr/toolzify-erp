-- Warranty-based refunds.
-- A warranty is a number of days from the subscription start during which a refund can be claimed
-- if the account stops working. It is set per product (default) and can be changed on each sale item.
-- A refund is a claim (pending) that you approve or reject. Approving posts one journal entry:
--   Dr Sales refunds (contra revenue)  /  Cr Customer receivables (what they still owed)  +  Cr money account (paid back)
-- Nothing is deleted: an approved refund is undone with a reversing entry (voided).
ALTER TABLE products ADD COLUMN warranty_days INTEGER CHECK (warranty_days IS NULL OR warranty_days >= 0);
ALTER TABLE sale_items ADD COLUMN warranty_days INTEGER CHECK (warranty_days IS NULL OR warranty_days >= 0);
ALTER TABLE subscriptions ADD COLUMN sale_item_id INTEGER REFERENCES sale_items(id);

CREATE TABLE refunds (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,                 -- RF-2027-0001
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
  subscription_id INTEGER REFERENCES subscriptions(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','voided')),
  method TEXT NOT NULL CHECK (method IN ('warranty','full','custom')),
  reason TEXT NOT NULL,                        -- what went wrong
  issue_date TEXT NOT NULL,                    -- the day the account stopped working
  -- The calculation, frozen at the time it was made
  basis TEXT,                                  -- 'subscription' (price / subscription days) or 'warranty' (price / warranty days)
  item_price INTEGER NOT NULL,                 -- what the customer paid for this item, after its share of the discount
  period_days INTEGER,
  warranty_days INTEGER,
  days_used INTEGER,
  warranty_days_left INTEGER,
  calculated_amount INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,                     -- final refund (may differ from calculated, with a note)
  adjustment_note TEXT,
  -- How it is settled (filled when approved)
  credit_amount INTEGER NOT NULL DEFAULT 0,    -- taken off what the customer still owed
  cash_amount INTEGER NOT NULL DEFAULT 0,      -- paid back from a money account
  account_id INTEGER REFERENCES accounts(id),
  refund_date TEXT,
  end_subscription INTEGER NOT NULL DEFAULT 1,
  ended_subscription INTEGER NOT NULL DEFAULT 0, -- 1 if approving it cancelled the subscription (undone on void)
  method_note TEXT,                            -- transaction id of the payout
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_by TEXT,
  decided_at TEXT,
  reject_reason TEXT,
  voided_at TEXT,
  void_reason TEXT
);
CREATE INDEX refunds_sale ON refunds(sale_id);
CREATE INDEX refunds_customer ON refunds(customer_id);
CREATE INDEX refunds_status ON refunds(status);

INSERT INTO sequences(name, next_value) VALUES ('refund', 1);
INSERT INTO accounts(name, book, kind, system_key) VALUES ('Sales refunds', 'business', 'revenue', 'refunds');
-- Refund per day = price / subscription days (user's choice 2026-12-18). 'warranty' spreads the price over the warranty days instead.
INSERT INTO settings(key, value) VALUES ('refund_basis', 'subscription') ON CONFLICT(key) DO NOTHING;
