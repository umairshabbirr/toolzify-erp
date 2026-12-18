-- Suppliers, purchases and what you owe them (R3).
-- A purchase is a business cost: Dr expense category / Cr Supplier payables (tagged with the supplier).
-- Paying a supplier: Dr Supplier payables / Cr money account. "Paid upfront" is a purchase plus a payment
-- on the same day. Owed before go-live: an opening payable (Dr Opening balance / Cr Supplier payables).
-- Nothing is deleted: purchases and supplier payments are undone with reversing entries.
CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  whatsapp TEXT,
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE purchases (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,                 -- P-2027-0001
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  category_id INTEGER REFERENCES accounts(id), -- business expense category (NULL for opening payables)
  product_id INTEGER REFERENCES products(id),
  inventory_account_id INTEGER REFERENCES inventory_accounts(id),
  total INTEGER NOT NULL CHECK (total > 0),    -- PKR paisa
  is_opening INTEGER NOT NULL DEFAULT 0,
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX purchases_supplier ON purchases(supplier_id);
CREATE INDEX purchases_date ON purchases(date);

CREATE TABLE supplier_payments (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,                 -- SP-2027-0001
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  date TEXT NOT NULL,
  amount INTEGER NOT NULL,                     -- in the account's currency
  fx_rate INTEGER,
  pkr_amount INTEGER NOT NULL,                 -- taken off what is owed
  method_note TEXT,
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX supplier_payments_purchase ON supplier_payments(purchase_id);

ALTER TABLE journal_lines ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id);

INSERT INTO accounts(name, book, kind, system_key) VALUES ('Supplier payables', 'business', 'payable', 'ap');
INSERT INTO sequences(name, next_value) VALUES ('purchase', 1), ('supplier_payment', 1);
