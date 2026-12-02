ALTER TABLE orders ADD COLUMN ship_issue integer NOT NULL DEFAULT 0 CHECK (ship_issue IN (0, 1));
CREATE INDEX orders_ship_issue_idx ON orders (ship_issue, shipped_at);
