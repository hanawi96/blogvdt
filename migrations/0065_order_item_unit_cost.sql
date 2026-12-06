-- Giá vốn ghi đè cho dòng SP tùy chỉnh (NULL = lấy công thức mẫu).
ALTER TABLE order_items ADD COLUMN unit_cost integer;
