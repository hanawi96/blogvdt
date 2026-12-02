ALTER TABLE orders ADD COLUMN refused integer NOT NULL DEFAULT 0 CHECK (refused IN (0, 1));
CREATE INDEX orders_refused_idx ON orders (refused, shipped_at);
