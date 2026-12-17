-- Release 2: fund allocations, USD rate log, month lock.

-- Putting personal money into a fund is an earmark, not spending: no journal entry.
-- Fund balance = allocations - personal expenses tagged with the fund.
CREATE TABLE fund_allocations (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL,          -- one "split" or "move" action
  date TEXT NOT NULL,
  fund_id INTEGER NOT NULL REFERENCES funds(id),
  amount INTEGER NOT NULL,            -- PKR paisa; negative when moved out of a fund
  note TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  voided_at TEXT,
  void_reason TEXT
);
CREATE INDEX fund_allocations_fund ON fund_allocations(fund_id);
CREATE INDEX fund_allocations_batch ON fund_allocations(batch_id);

CREATE TABLE fx_rates (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  rate INTEGER NOT NULL,              -- PKR per 1 unit x 10000
  source TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX fx_rates_date ON fx_rates(currency, date);

-- Last day of the most recent closed month; nothing on or before it can be recorded.
INSERT INTO settings (key, value) VALUES ('locked_through', '');
