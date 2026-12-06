-- Hạn muộn nhất khách nhận hàng (00:00 giờ VN). NULL = không theo dõi.
ALTER TABLE orders ADD COLUMN receive_by integer;
CREATE INDEX orders_receive_by_idx ON orders (receive_by);
