-- Two ways to fill a fund with a target (e.g. Semester Fee Rs 26,000):
--  * fill_share_bp: share of each split it gets until the target is reached (then 0%), e.g. 6000 = 60%.
--  * per_sale_amount: an amount set aside for every sale since per_sale_from (a "reserve"); the next split puts what
--    has built up into the fund first. Nothing moves by itself: it is still an earmark made when you split.
ALTER TABLE funds ADD COLUMN fill_share_bp INTEGER CHECK (fill_share_bp IS NULL OR (fill_share_bp BETWEEN 1 AND 10000));
ALTER TABLE funds ADD COLUMN per_sale_amount INTEGER CHECK (per_sale_amount IS NULL OR per_sale_amount > 0);
ALTER TABLE funds ADD COLUMN per_sale_from TEXT;
ALTER TABLE fund_allocations ADD COLUMN is_reserve INTEGER NOT NULL DEFAULT 0;
