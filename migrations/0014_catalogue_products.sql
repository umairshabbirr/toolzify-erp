-- seed-data
-- 2026-12-18: the products from the 2026 sheet, added as empty catalogue entries (name only).
-- Price 0, no accounts or logins; the owner fills in the details. A product is skipped when one
-- with a matching name already exists, so nothing is duplicated or changed.
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Netflix', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%netflix%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'ChatGPT', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%chatgpt%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Spotify', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%spotify%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Google AI Pro', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%google ai%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Canva', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%canva%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'CapCut', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%capcut%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Prime Video', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%prime%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'NordVPN', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%nordvpn%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'ElevenLabs', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%elevenlabs%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Perplexity', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%perplexity%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Grok', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%grok%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Claude Pro', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%claude%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Lovable Pro', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%lovable%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Meshy AI', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%meshy%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Captions AI', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%captions%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'LinkedIn Premium', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%linkedin%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Udemy', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%udemy%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Muse AI', 'one_time', NULL, NULL, 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%muse%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'eSIM', 'one_time', NULL, NULL, 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%esim%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'IPTV', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%iptv%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'Virtual number', 'one_time', NULL, NULL, 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%virtual number%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'SMM services', 'one_time', NULL, NULL, 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%smm%');
INSERT INTO products (id, name, type, duration_value, duration_unit, default_price, default_cost)
  SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM products), 'VPS', 'subscription', 1, 'month', 0, 0
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) LIKE '%vps%');
