-- Account inventory: the supplier accounts you resell (private or shared), and which customer
-- uses which slot. Passwords are stored only as AES-GCM ciphertext; the key is a Worker secret
-- (CREDENTIALS_KEY) and is never in the database, the code or the backups.
CREATE TABLE inventory_accounts (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                 -- ACC-0001
  product_id INTEGER NOT NULL REFERENCES products(id),
  login TEXT NOT NULL,                       -- email or username
  password_enc TEXT,                         -- v1:<iv>:<ciphertext>, never plain text
  purchase_date TEXT,
  purchase_cost INTEGER,                     -- paisa; informational, not a ledger entry
  expiry_date TEXT,
  slots INTEGER NOT NULL DEFAULT 1 CHECK (slots BETWEEN 1 AND 100),
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX inventory_accounts_product ON inventory_accounts(product_id);

-- A customer in a slot. Occupied while not released AND (no subscription, or the subscription is
-- still running). Expiry, cancellation, renewal or a voided sale free the slot without any write.
CREATE TABLE account_assignments (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES inventory_accounts(id),
  slot_no INTEGER NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  subscription_id INTEGER REFERENCES subscriptions(id),
  sale_item_id INTEGER REFERENCES sale_items(id),
  profile_name TEXT,                         -- e.g. "Profile 3" / "Screen B"
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  released_at TEXT,
  release_reason TEXT
);
CREATE INDEX account_assignments_account ON account_assignments(account_id);
CREATE INDEX account_assignments_customer ON account_assignments(customer_id);
CREATE INDEX account_assignments_sub ON account_assignments(subscription_id);

INSERT INTO sequences(name, next_value) VALUES ('inventory_account', 1);
