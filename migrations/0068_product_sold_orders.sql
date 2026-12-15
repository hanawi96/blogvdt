-- Lượt bán từ đơn D1 (denormalize) — tránh correlated subquery trên catalog/home/admin.
ALTER TABLE `products` ADD `sold_orders` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `products_sold_orders_idx` ON `products` (`sold_orders`);
--> statement-breakpoint
-- Backfill: legacy (đơn không có order_items) + dòng order_items; bỏ hủy / gửi bù / không nhận.
UPDATE `products` SET `sold_orders` = (
  COALESCE((
    SELECT SUM(o.quantity) FROM orders o
    WHERE o.product_id = products.id
      AND o.status <> 'cancelled' AND o.compensation = 0 AND o.refused = 0
      AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id)
  ), 0)
  + COALESCE((
    SELECT SUM(i.quantity) FROM order_items i
    INNER JOIN orders o2 ON o2.id = i.order_id
    WHERE i.product_id = products.id
      AND o2.status <> 'cancelled' AND o2.compensation = 0 AND o2.refused = 0
  ), 0)
);
--> statement-breakpoint
-- Stats kỳ (POS / admin): equality compensation+refused rồi range created_at.
CREATE INDEX IF NOT EXISTS `orders_stats_scope_created_idx` ON `orders` (`compensation`, `refused`, `created_at`);
--> statement-breakpoint
-- Join order_items → orders theo product khi tổng hợp SL bán / backfill.
CREATE INDEX IF NOT EXISTS `order_items_product_order_idx` ON `order_items` (`product_id`, `order_id`);
