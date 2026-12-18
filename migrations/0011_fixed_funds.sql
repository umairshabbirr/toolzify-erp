-- A fund can have a fixed target amount (e.g. Committee Rs 6,000) instead of a percentage.
-- When money is split, fixed funds are topped up to their target first; the rest is split by percentage.
ALTER TABLE funds ADD COLUMN fixed_amount INTEGER CHECK (fixed_amount IS NULL OR fixed_amount > 0);
-- Optional monthly due day for a fixed fund (e.g. Semester Fee Rs 26,000 due on the 10th). Fixed funds fill in fund order,
-- so the first one listed has top priority.
ALTER TABLE funds ADD COLUMN due_day INTEGER CHECK (due_day IS NULL OR (due_day BETWEEN 1 AND 31));
