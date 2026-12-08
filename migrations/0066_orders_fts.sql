-- Chỉ mục full-text cho ô tìm đơn (đã fold ở app: thường hóa + bỏ dấu + đ→d).
CREATE VIRTUAL TABLE IF NOT EXISTS `orders_fts` USING fts5(
  `body`,
  tokenize = 'unicode61'
);
