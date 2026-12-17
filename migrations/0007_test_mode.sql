-- Test mode: before go-live, allow practice entries dated before the go-live date.
-- Such entries are test data and can be wiped in one step (Setup > Test mode). It ends by itself on go-live.
INSERT INTO settings(key, value) VALUES ('test_mode', '1')
  ON CONFLICT(key) DO UPDATE SET value = '1';
