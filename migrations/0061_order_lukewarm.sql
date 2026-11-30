ALTER TABLE orders ADD COLUMN lukewarm integer NOT NULL DEFAULT 0 CHECK (lukewarm IN (0, 1));
CREATE INDEX orders_lukewarm_idx ON orders (lukewarm, created_at);
