ALTER TABLE orders ADD COLUMN gift integer NOT NULL DEFAULT 0 CHECK (gift IN (0, 1));
CREATE INDEX orders_gift_idx ON orders (gift, created_at);
