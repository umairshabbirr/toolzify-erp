-- Toolzify Business OS: initial schema (Release 1)
-- Money columns are INTEGER in the smallest unit (paisa for PKR, cents for USD).
-- Exchange rates are INTEGER = PKR per 1 unit * 10000.
-- Nothing is ever deleted: rows are archived or voided by a reversing entry.

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('owner','staff','viewer')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  before_json TEXT,
  after_json TEXT
);
CREATE INDEX audit_log_entity ON audit_log(entity, entity_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE sequences (
  name TEXT PRIMARY KEY,
  next_value INTEGER NOT NULL
);

-- Ledger accounts. kind 'money' = real places money sits (cash, bank, wallet, exchange).
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  book TEXT NOT NULL CHECK (book IN ('business','personal')),
  kind TEXT NOT NULL CHECK (kind IN ('money','receivable','payable','revenue','cogs','expense','income','equity')),
  subtype TEXT,              -- for money: cash | bank | wallet | exchange | other
  currency TEXT NOT NULL DEFAULT 'PKR' CHECK (currency IN ('PKR','USD')),
  system_key TEXT UNIQUE,    -- set for accounts the engine relies on
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (book, kind, name)
);

CREATE TABLE funds (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  percent_bp INTEGER NOT NULL DEFAULT 0,  -- basis points, 4700 = 47%
  sort INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT
);

CREATE TABLE journal_entries (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,            -- YYYY-MM-DD, Asia/Karachi
  type TEXT NOT NULL,            -- opening | sale | payment | transfer | expense | owner_withdrawal | owner_capital | income | reversal | adjustment
  memo TEXT,
  ref_type TEXT,
  ref_id INTEGER,
  reversal_of INTEGER REFERENCES journal_entries(id),
  voided_by INTEGER REFERENCES journal_entries(id),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX journal_entries_date ON journal_entries(date);

CREATE TABLE journal_lines (
  id INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES journal_entries(id),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  amount INTEGER NOT NULL,       -- signed, in the account's currency (+ debit, - credit)
  fx_rate INTEGER,               -- PKR per unit * 10000 for USD lines
  pkr_amount INTEGER NOT NULL,   -- signed PKR paisa value of this line
  customer_id INTEGER REFERENCES customers(id),
  fund_id INTEGER REFERENCES funds(id),
  memo TEXT
);
CREATE INDEX journal_lines_account ON journal_lines(account_id);
CREATE INDEX journal_lines_entry ON journal_lines(entry_id);
CREATE INDEX journal_lines_customer ON journal_lines(customer_id);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','blocked')),
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX customers_name ON customers(name);

CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  category TEXT,
  type TEXT NOT NULL CHECK (type IN ('subscription','one_time')),
  duration_value INTEGER,
  duration_unit TEXT CHECK (duration_unit IN ('day','month','year')),
  default_price INTEGER NOT NULL DEFAULT 0,
  default_cost INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sales (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  date TEXT NOT NULL,
  is_opening INTEGER NOT NULL DEFAULT 0,  -- opening receivable carried in on 1 Jan 2027
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  notes TEXT,
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX sales_customer ON sales(customer_id);
CREATE INDEX sales_date ON sales(date);

CREATE TABLE sale_items (
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  product_id INTEGER REFERENCES products(id),
  description TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL,
  line_total INTEGER NOT NULL
);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,          -- also the receipt number
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  date TEXT NOT NULL,
  amount INTEGER NOT NULL,              -- in the account's currency
  fx_rate INTEGER,
  pkr_amount INTEGER NOT NULL,          -- applied to the customer's PKR balance
  method_note TEXT,
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX payments_sale ON payments(sale_id);
CREATE INDEX payments_customer ON payments(customer_id);

CREATE TABLE subscriptions (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  product_id INTEGER REFERENCES products(id),
  product_name TEXT NOT NULL,
  sale_id INTEGER REFERENCES sales(id),
  start_date TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  is_opening INTEGER NOT NULL DEFAULT 0,
  final_status TEXT CHECK (final_status IN ('renewed','cancelled')),
  renewed_from_id INTEGER REFERENCES subscriptions(id),
  renewed_to_id INTEGER REFERENCES subscriptions(id),
  cancel_reason TEXT,
  account_note TEXT,          -- which supplier account / screen (slot tracking comes in R3)
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX subscriptions_expiry ON subscriptions(expiry_date);
CREATE INDEX subscriptions_customer ON subscriptions(customer_id);

-- Seed data ----------------------------------------------------------
INSERT INTO sequences(name, next_value) VALUES ('customer', 203), ('sale', 1), ('payment', 1);

INSERT INTO settings(key, value) VALUES
  ('business_name', 'Toolzify'),
  ('whatsapp_number', '923994156445'),
  ('receipt_footer', ''),
  ('reminder_days', '7,3,1'),
  ('go_live_date', '2027-01-01'),
  ('reminder_template', 'Hi {name}, your {product} subscription expires on {expiry}. Would you like to renew it for Rs {price}? Reply to confirm. - Toolzify');

-- System ledger accounts the engine needs. Money accounts are NOT seeded: you add your own in Setup.
INSERT INTO accounts(name, book, kind, system_key) VALUES
  ('Customer receivables', 'business', 'receivable', 'ar'),
  ('Sales revenue', 'business', 'revenue', 'sales'),
  ('Owner withdrawals', 'business', 'equity', 'drawings'),
  ('Owner capital', 'business', 'equity', 'capital'),
  ('Opening balance (business)', 'business', 'equity', 'opening_business'),
  ('From business (owner withdrawal)', 'personal', 'income', 'from_business'),
  ('To business (owner capital)', 'personal', 'expense', 'to_business'),
  ('Opening balance (personal)', 'personal', 'equity', 'opening_personal');

-- Starter categories (editable and archivable in Setup).
INSERT INTO accounts(name, book, kind) VALUES
  ('Supplier account costs', 'business', 'expense'),
  ('Software and domains', 'business', 'expense'),
  ('Ads and marketing', 'business', 'expense'),
  ('Bank and transfer fees', 'business', 'expense'),
  ('Other business expense', 'business', 'expense'),
  ('Other personal income', 'personal', 'income'),
  ('Education', 'personal', 'expense'),
  ('Food', 'personal', 'expense'),
  ('Family', 'personal', 'expense'),
  ('Transport', 'personal', 'expense'),
  ('Mobile packages', 'personal', 'expense'),
  ('Shopping', 'personal', 'expense'),
  ('Health', 'personal', 'expense'),
  ('Committee', 'personal', 'expense'),
  ('Other personal expense', 'personal', 'expense');

INSERT INTO funds(name, percent_bp, sort) VALUES
  ('Semester Fee', 4700, 1),
  ('Emergency Fund', 1000, 2),
  ('Committee', 1500, 3),
  ('Shopping', 1300, 4),
  ('Other Expenses', 1500, 5);
