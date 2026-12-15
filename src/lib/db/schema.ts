import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const adminUsers = sqliteTable(
  'admin_users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    username: text('username').notNull().unique(),
    displayName: text('display_name').notNull().default(''),
    email: text('email').unique(),
    avatarMediaId: integer('avatar_media_id'),
    bio: text('bio').notNull().default(''),
    facebookUrl: text('facebook_url'),
    zaloUrl: text('zalo_url'),
    instagramUrl: text('instagram_url'),
    tiktokUrl: text('tiktok_url'),
    websiteUrl: text('website_url'),
    role: text('role').notNull().default('admin'),
    status: text('status').notNull().default('active'),
    // pbkdf2-sha256$<số vòng>$<salt base64>$<hash base64>. Web Crypto, 100000 vòng.
    passwordHash: text('password_hash').notNull(),
    lastLoginAt: integer('last_login_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('admin_users_role_check', sql`${table.role} in ('admin', 'editor')`),
    check('admin_users_status_check', sql`${table.status} in ('active', 'invited', 'disabled')`),
  ],
);

export const passwordResets = sqliteTable(
  'password_resets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: integer('expires_at').notNull(),
    usedAt: integer('used_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('password_resets_user_idx').on(table.userId)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    adminUserId: integer('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    csrfToken: text('csrf_token').notNull(),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('sessions_admin_user_idx').on(table.adminUserId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const loginAttempts = sqliteTable('login_attempts', {
  ipHash: text('ip_hash').primaryKey(),
  failCount: integer('fail_count').notNull(),
  lockedUntil: integer('locked_until'),
  updatedAt: integer('updated_at').notNull(),
});

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  seoTitle: text('seo_title'),
  metaDescription: text('meta_description'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** Thẻ bài viết. `robots`: index | noindex (mặc định noindex). */
export const tags = sqliteTable(
  'tags',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull().unique(),
    slug: text('slug').notNull().unique(),
    description: text('description'),
    seoTitle: text('seo_title'),
    metaDescription: text('meta_description'),
    robots: text('robots').notNull().default('noindex'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [check('tags_robots_check', sql`${table.robots} in ('index', 'noindex')`)],
);

export const media = sqliteTable('media', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  r2Key: text('r2_key').notNull().unique(),
  /** Card vuông WebP (~800px) cho lưới sản phẩm; null với ảnh cũ chưa tạo. */
  cardR2Key: text('card_r2_key').unique(),
  /** Thumb vuông WebP (~96px) cho pill/UI nhỏ; null với ảnh cũ chưa tạo. */
  thumbR2Key: text('thumb_r2_key').unique(),
  filename: text('filename').notNull(),
  altText: text('alt_text').notNull().default(''),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  width: integer('width'),
  height: integer('height'),
  createdAt: integer('created_at').notNull(),
});

export const posts = sqliteTable(
  'posts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    excerpt: text('excerpt').notNull().default(''),
    coverMediaId: integer('cover_media_id').references(() => media.id, { onDelete: 'set null' }),
    contentJson: text('content_json').notNull(),
    seoTitle: text('seo_title'),
    metaDescription: text('meta_description'),
    status: text('status').notNull(),
    publishedAt: integer('published_at'),
    deletedAt: integer('deleted_at'),
    deletedBy: integer('deleted_by'),
    authorId: integer('author_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('posts_status_published_idx').on(table.status, table.publishedAt),
    index('posts_category_idx').on(table.categoryId),
    index('posts_deleted_at_idx').on(table.deletedAt),
    check('posts_status_check', sql`${table.status} in ('draft', 'published')`),
  ],
);

/** Nhiều danh mục / bài. `posts.category_id` giữ danh mục chính (id nhỏ nhất) để join nhanh. */
export const postCategories = sqliteTable(
  'post_categories',
  {
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.categoryId] }),
    index('post_categories_category_idx').on(table.categoryId),
  ],
);

/** Nhiều thẻ / bài. Xóa tag chỉ cascade liên kết, không xóa bài. */
export const postTags = sqliteTable(
  'post_tags',
  {
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.postId, table.tagId] }), index('post_tags_tag_idx').on(table.tagId)],
);

export const productCategories = sqliteTable(
  'product_categories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull().default(''),
    coverMediaId: integer('cover_media_id').references(() => media.id, { onDelete: 'set null' }),
    sortOrder: integer('sort_order').notNull().default(0),
    // Thang cân nặng của danh mục: 'none' (không cần chọn), 'baby', ... (xem features/products/weight.ts).
    weightScale: text('weight_scale').notNull().default('baby'),
    // Khoảng SL mua theo danh mục (vd hạt: 10–500). Mặc định 1–20 như vòng thường.
    qtyMin: integer('qty_min').notNull().default(1),
    qtyMax: integer('qty_max').notNull().default(20),
    // active = hiện SP thuộc DM ra ngoài; inactive = tạm ẩn toàn bộ SP trong DM (không đổi status từng SP).
    status: text('status').notNull().default('active'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [check('product_categories_status_check', sql`${table.status} in ('active', 'inactive')`)],
);

export const products = sqliteTable(
  'products',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    categoryId: integer('category_id').references(() => productCategories.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    price: integer('price').notNull(),
    comparePrice: integer('compare_price'),
    cordType: text('cord_type').notNull().default(''),
    // Đối tượng đeo trên card: none | both | boy | girl (xem features/products/audience.ts).
    audience: text('audience').notNull().default('none'),
    description: text('description').notNull().default(''),
    coverMediaId: integer('cover_media_id').references(() => media.id, { onDelete: 'set null' }),
    optionsJson: text('options_json').notNull().default('[]'),
    status: text('status').notNull(),
    isFeatured: integer('is_featured', { mode: 'boolean' }).notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    stockQty: integer('stock_qty').notNull().default(0),
    // Điểm ×10 (45 = 4.5★). 0 = chưa có điểm hiển thị.
    rating: integer('rating').notNull().default(0),
    // Lượt bán nền (lịch sử Turso/import). Cộng với đơn trên D1 khi hiển thị.
    soldBase: integer('sold_base').notNull().default(0),
    // SL bán từ đơn D1 hợp lệ (không hủy / gửi bù / không nhận). Đồng bộ khi ghi đơn — tránh subquery N+1.
    soldOrders: integer('sold_orders').notNull().default(0),
    seoTitle: text('seo_title'),
    metaDescription: text('meta_description'),
    /** SEO trang SP: index | noindex (mặc định noindex — tránh trùng nội dung). */
    robots: text('robots').notNull().default('noindex'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('products_status_idx').on(table.status),
    index('products_featured_idx').on(table.isFeatured),
    index('products_category_idx').on(table.categoryId),
    index('products_sold_orders_idx').on(table.soldOrders),
    check('products_status_check', sql`${table.status} in ('active', 'inactive')`),
    check('products_audience_check', sql`${table.audience} in ('none', 'both', 'boy', 'girl')`),
    check('products_robots_check', sql`${table.robots} in ('index', 'noindex')`),
    check('products_price_check', sql`${table.price} >= 0`),
    check('products_compare_price_check', sql`${table.comparePrice} is null or ${table.comparePrice} >= 0`),
    check('products_stock_qty_check', sql`${table.stockQty} >= 0`),
    check('products_rating_check', sql`${table.rating} >= 0 and ${table.rating} <= 50`),
    check('products_sold_base_check', sql`${table.soldBase} >= 0`),
    check('products_sold_orders_check', sql`${table.soldOrders} >= 0`),
  ],
);

/** Nhiều danh mục / sản phẩm. products.category_id vẫn là danh mục chính (weightScale, sellable). */
export const productCategoryLinks = sqliteTable(
  'product_category_links',
  {
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => productCategories.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.categoryId] }),
    index('product_category_links_category_idx').on(table.categoryId),
  ],
);

// Nhóm nguyên liệu (Charm bạc, Bi bạc...). Tên không trùng, không phân biệt hoa thường.
export const materialGroups = sqliteTable(
  'material_groups',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [uniqueIndex('material_groups_name_unique').on(sql`lower(${table.name})`)],
);

// Nguyên liệu làm vòng. Đơn giá là nguồn giá duy nhất: giá vốn sản phẩm được tính từ đây khi xem.
export const materials = sqliteTable(
  'materials',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    // Cột cho phép NULL chỉ vì SQLite không thêm được NOT NULL khi ALTER; ứng dụng luôn gán nhóm.
    groupId: integer('group_id').references(() => materialGroups.id, { onDelete: 'restrict' }),
    unitCost: integer('unit_cost').notNull(),
    // 1 = đang dùng, 0 = ngừng dùng (không thêm được vào sản phẩm mới; sản phẩm cũ vẫn giữ).
    active: integer('active').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('materials_group_id_idx').on(table.groupId),
    check('materials_unit_cost_check', sql`${table.unitCost} >= 0`),
    check('materials_active_check', sql`${table.active} in (0, 1)`),
  ],
);

// Công thức của sản phẩm: dùng bao nhiêu mỗi nguyên liệu. Xóa nguyên liệu đang được dùng bị chặn (restrict).
export const productMaterials = sqliteTable(
  'product_materials',
  {
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    materialId: integer('material_id')
      .notNull()
      .references(() => materials.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.materialId] }),
    index('product_materials_material_idx').on(table.materialId),
    check('product_materials_quantity_check', sql`${table.quantity} > 0`),
  ],
);

export const productMedia = sqliteTable(
  'product_media',
  {
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    mediaId: integer('media_id')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.productId, table.mediaId] })],
);

/**
 * Hồ sơ khách theo SĐT chuẩn hóa. Đơn giữ snapshot tên/SĐT/địa chỉ lúc đặt + customer_id.
 * Ẩn khỏi danh sách admin bằng hidden_at — không xóa đơn.
 */
export const customers = sqliteTable(
  'customers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    phone: text('phone').notNull(),
    name: text('name').notNull(),
    address: text('address').notNull(),
    hiddenAt: integer('hidden_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('customers_phone_uidx').on(table.phone),
    index('customers_hidden_at_idx').on(table.hiddenAt),
    index('customers_name_idx').on(table.name),
  ],
);

export const orders = sqliteTable(
  'orders',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    code: text('code').notNull().unique(),
    customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    customerName: text('customer_name').notNull(),
    phone: text('phone').notNull(),
    address: text('address').notNull(),
    /** Mã tỉnh từ địa chỉ ghép (denormalize cho thống kê). NULL nếu không parse được. */
    provinceCode: text('province_code'),
    note: text('note'),
    internalNote: text('internal_note'),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    productName: text('product_name').notNull(),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    optionLabel: text('option_label'),
    totalPrice: integer('total_price').notNull(),
    // subtotal: tạm tính trước giảm. NULL ở đơn cũ (khi đó total_price là số phải trả, không có giảm).
    subtotal: integer('subtotal'),
    discountCode: text('discount_code'),
    discountAmount: integer('discount_amount').notNull().default(0),
    // 1 khi lượt dùng đã được trả lại (hủy hoặc xóa đơn).
    discountRestored: integer('discount_restored').notNull().default(0),
    // 'cod' (thanh toán khi nhận hàng) | 'bank' (chuyển khoản). Xem features/orders/payment.ts.
    paymentMethod: text('payment_method').notNull().default('cod'),
    // Nguồn khách khi nhân viên nhập đơn. Đơn website là web. Đơn cũ để trống.
    source: text('source'),
    // cod | paid (đã chuyển khoản) | deposit (cọc trước). Trống thì hiển thị theo payment_method.
    payState: text('pay_state'),
    // Tiền khách đã cọc khi pay_state = deposit. Doanh thu vẫn là total_price; còn lại = total_price - deposit_amount.
    depositAmount: integer('deposit_amount').notNull().default(0),
    priority: integer('priority').notNull().default(0),
    // Gửi bù: không thu tiền; không tính thống kê (doanh thu, số đơn, lãi, SL bán).
    compensation: integer('compensation').notNull().default(0),
    // Hời hợt: khách chốt nhưng chưa chắc (khó liên lạc) — vẫn trong chưa gửi, nền đỏ trên list.
    lukewarm: integer('lukewarm').notNull().default(0),
    // Quà tặng: hàng mang đi tặng — đánh dấu list/export; vẫn tính DT/lãi nếu có thu.
    gift: integer('gift').notNull().default(0),
    // Khách không nhận sau khi đã gửi. Giữ shipped_at; loại khỏi DT/lãi/SL bán; KPI giao theo shipped_at.
    refused: integer('refused').notNull().default(0),
    // Sự cố giao (ship báo về): sai địa chỉ/SĐT/không nghe máy… — hàng đợi gọi khách; không trừ DT.
    shipIssue: integer('ship_issue').notNull().default(0),
    // Ngày dự kiến gửi (mốc 00:00 giờ Việt Nam). Có giá trị và đơn chưa gửi thì là «Gửi sau».
    shipOn: integer('ship_on'),
    // Hạn muộn nhất khách nhận hàng (00:00 giờ VN). Trống = không theo dõi.
    // Trước hạn RECEIVE_BY_PROMOTE_LEAD_DAYS ngày mà chưa gửi → tự gắn priority.
    receiveBy: integer('receive_by'),
    shippingFee: integer('shipping_fee').notNull().default(0),
    shippingCost: integer('shipping_cost').notNull().default(0),
    // Ảnh chụp chi phí lúc đặt đơn, đổi giá nguyên liệu sau này không làm lệch đơn cũ.
    // costGoods: tổng giá vốn các vòng (SP thiếu công thức tính 0); costExtra: hộp, thuế... của đơn.
    // NULL = đơn cũ chưa có số liệu, không tính lợi nhuận.
    costGoods: integer('cost_goods'),
    costExtra: integer('cost_extra'),
    // Chi tiết từng khoản lúc đặt: giá vốn từng vòng và từng chi phí đơn. Đơn cũ để trống.
    costLines: text('cost_lines'),
    status: text('status').notNull(),
    // Trạng thái giao nhanh trên list: chưa gửi / đã gửi / chờ gửi lại. NULL = suy ra từ status.
    fulfillStatus: text('fulfill_status'),
    // Mốc đã gửi hàng: lần tải export đầu tiên hoặc khi đổi fulfill → shipped thủ công.
    shippedAt: integer('shipped_at'),
    // Lần xuất Excel HĐĐT gần nhất (null = chưa xuất).
    invoiceExportedAt: integer('invoice_exported_at'),
    ipHash: text('ip_hash').notNull(),
    landingSlug: text('landing_slug'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('orders_status_idx').on(table.status),
    index('orders_created_at_idx').on(table.createdAt),
    index('orders_stats_scope_created_idx').on(table.compensation, table.refused, table.createdAt),
    index('orders_phone_idx').on(table.phone),
    index('orders_customer_id_idx').on(table.customerId),
    index('orders_landing_idx').on(table.landingSlug),
    index('orders_product_idx').on(table.productId),
    check(
      'orders_status_check',
      sql`${table.status} in ('new', 'confirmed', 'preparing', 'shipped', 'completed', 'cancelled')`,
    ),
    check(
      'orders_fulfill_status_check',
      sql`${table.fulfillStatus} is null or ${table.fulfillStatus} in ('unshipped', 'shipped', 'reship')`,
    ),
    check('orders_payment_method_check', sql`${table.paymentMethod} in ('cod', 'bank')`),
    check('orders_source_check', sql`${table.source} is null or ${table.source} in ('zalo', 'facebook', 'tiktok', 'web')`),
    check('orders_pay_state_check', sql`${table.payState} is null or ${table.payState} in ('cod', 'paid', 'deposit')`),
    check('orders_deposit_amount_check', sql`${table.depositAmount} >= 0`),
    check('orders_priority_check', sql`${table.priority} in (0, 1)`),
    check('orders_compensation_check', sql`${table.compensation} in (0, 1)`),
    check('orders_lukewarm_check', sql`${table.lukewarm} in (0, 1)`),
    check('orders_gift_check', sql`${table.gift} in (0, 1)`),
    check('orders_refused_check', sql`${table.refused} in (0, 1)`),
    check('orders_ship_issue_check', sql`${table.shipIssue} in (0, 1)`),
    check('orders_shipping_fee_check', sql`${table.shippingFee} >= 0`),
    check('orders_shipping_cost_check', sql`${table.shippingCost} >= 0`),
    index('orders_priority_idx').on(table.priority, table.createdAt),
    index('orders_list_idx').on(table.priority, table.createdAt, table.id),
    index('orders_receive_by_idx').on(table.receiveBy),
    index('orders_lukewarm_idx').on(table.lukewarm, table.createdAt),
    index('orders_gift_idx').on(table.gift, table.createdAt),
    index('orders_refused_idx').on(table.refused, table.shippedAt),
    index('orders_ship_issue_idx').on(table.shipIssue, table.shippedAt),
    index('orders_fulfill_status_idx').on(table.fulfillStatus),
    index('orders_shipped_at_idx').on(table.shippedAt, table.id),
    index('orders_invoice_exported_at_idx').on(table.invoiceExportedAt, table.shippedAt, table.id),
    index('orders_source_idx').on(table.source),
    index('orders_province_code_idx').on(table.provinceCode),
    index('orders_payment_method_idx').on(table.paymentMethod),
    check('orders_quantity_check', sql`${table.quantity} > 0`),
    check('orders_unit_price_check', sql`${table.unitPrice} >= 0`),
    check('orders_discount_amount_check', sql`${table.discountAmount} >= 0`),
    check('orders_discount_restored_check', sql`${table.discountRestored} in (0, 1)`),
  ],
);

// Chi phí tính trên MỖI ĐƠN (hộp, túi, ship, thuế...), khác giá vốn nguyên liệu tính trên từng sản phẩm.
// kind 'fixed': value là số tiền VND mỗi đơn; 'percent': value là phần vạn (150 = 1,5%) của tổng tiền đơn.
export const orderCosts = sqliteTable(
  'order_costs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    value: integer('value').notNull(),
    active: integer('active').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('order_costs_name_unique').on(sql`lower(${table.name})`),
    check('order_costs_kind_check', sql`${table.kind} in ('fixed', 'percent')`),
    check('order_costs_value_check', sql`${table.value} >= 0`),
    check('order_costs_active_check', sql`${table.active} in (0, 1)`),
  ],
);

// Chi phí quảng cáo mỗi ngày (VND), ngày theo giờ Việt Nam dạng YYYY-MM-DD.
// kind 'rate': mức mỗi ngày áp dụng từ `day` cho đến khi có mức mới hơn (không sửa lịch sử khi đổi mức).
// kind 'day': số tiền riêng của đúng ngày `day`, ưu tiên hơn mức chung.
export const adSpend = sqliteTable(
  'ad_spend',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').notNull(),
    day: text('day').notNull(),
    amount: integer('amount').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('ad_spend_kind_day_unique').on(table.kind, table.day),
    check('ad_spend_kind_check', sql`${table.kind} in ('rate', 'day')`),
    check('ad_spend_amount_check', sql`${table.amount} >= 0`),
    check('ad_spend_day_check', sql`${table.day} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`),
  ],
);

export const discountCodes = sqliteTable(
  'discount_codes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    code: text('code').notNull(),
    kind: text('kind').notNull(),
    value: integer('value').notNull(),
    minSubtotal: integer('min_subtotal').notNull().default(0),
    usageLimit: integer('usage_limit'),
    usedCount: integer('used_count').notNull().default(0),
    startsAt: integer('starts_at'),
    endsAt: integer('ends_at'),
    active: integer('active').notNull().default(1),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('discount_codes_code_unique').on(table.code),
    check('discount_codes_kind_check', sql`${table.kind} in ('percent', 'fixed')`),
    check('discount_codes_value_check', sql`${table.value} > 0`),
    check('discount_codes_min_check', sql`${table.minSubtotal} >= 0`),
    check('discount_codes_usage_limit_check', sql`${table.usageLimit} is null or ${table.usageLimit} > 0`),
    check('discount_codes_used_check', sql`${table.usedCount} >= 0`),
    check('discount_codes_active_check', sql`${table.active} in (0, 1)`),
    check('discount_codes_window_check', sql`${table.startsAt} is null or ${table.endsAt} is null or ${table.endsAt} > ${table.startsAt}`),
  ],
);

// Đếm lần thử mã theo IP để chặn dò mã. Không lưu mã khách đã gõ.
export const discountChecks = sqliteTable(
  'discount_checks',
  {
    ipHash: text('ip_hash').primaryKey(),
    windowStart: integer('window_start').notNull(),
    hits: integer('hits').notNull(),
  },
  (table) => [check('discount_checks_hits_check', sql`${table.hits} >= 0`)],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    productName: text('product_name').notNull(),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    optionLabel: text('option_label'),
    note: text('note'),
    /** Giá vốn ghi đè (SP tùy chỉnh); NULL = dùng công thức mẫu lúc chụp đơn. */
    unitCost: integer('unit_cost'),
    lineTotal: integer('line_total').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    index('order_items_order_idx').on(table.orderId),
    index('order_items_product_idx').on(table.productId),
    index('order_items_product_order_idx').on(table.productId, table.orderId),
    check('order_items_quantity_check', sql`${table.quantity} > 0`),
    check('order_items_price_check', sql`${table.unitPrice} >= 0`),
    check('order_items_unit_cost_check', sql`${table.unitCost} is null or ${table.unitCost} >= 0`),
  ],
);

/** File Excel SPX đã tạo (lưu R2); tải lần đầu mới đánh dấu đơn đã gửi. */
export const orderExports = sqliteTable(
  'order_exports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    filename: text('filename').notNull(),
    r2Key: text('r2_key').notNull(),
    orderCount: integer('order_count').notNull(),
    skippedCount: integer('skipped_count').notNull().default(0),
    downloadedAt: integer('downloaded_at'),
    createdBy: integer('created_by').references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('order_exports_created_at_idx').on(table.createdAt, table.id),
    check('order_exports_order_count_check', sql`${table.orderCount} >= 0`),
    check('order_exports_skipped_count_check', sql`${table.skippedCount} >= 0`),
  ],
);

export const orderExportItems = sqliteTable(
  'order_export_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    exportId: integer('export_id')
      .notNull()
      .references(() => orderExports.id, { onDelete: 'cascade' }),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
  },
  (table) => [
    index('order_export_items_export_idx').on(table.exportId),
    index('order_export_items_order_idx').on(table.orderId),
  ],
);

/** File Excel HĐĐT đã tạo (lưu R2); tải lần đầu mới đánh dấu đơn đã xuất hóa đơn. */
export const invoiceExports = sqliteTable(
  'invoice_exports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    filename: text('filename').notNull(),
    r2Key: text('r2_key').notNull(),
    orderCount: integer('order_count').notNull(),
    downloadedAt: integer('downloaded_at'),
    createdBy: integer('created_by').references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('invoice_exports_created_at_idx').on(table.createdAt, table.id),
    check('invoice_exports_order_count_check', sql`${table.orderCount} >= 0`),
  ],
);

export const invoiceExportItems = sqliteTable(
  'invoice_export_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    exportId: integer('export_id')
      .notNull()
      .references(() => invoiceExports.id, { onDelete: 'cascade' }),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
  },
  (table) => [
    index('invoice_export_items_export_idx').on(table.exportId),
    index('invoice_export_items_order_idx').on(table.orderId),
  ],
);

export const redirects = sqliteTable(
  'redirects',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fromPath: text('from_path').notNull().unique(),
    toPath: text('to_path').notNull(),
    statusCode: integer('status_code').notNull().default(301),
    enabled: integer('enabled').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull().default(0),
  },
  (table) => [index('redirects_to_path_idx').on(table.toPath)],
);

export const siteSettings = sqliteTable('site_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// Tên người thao tác được chụp tại thời điểm ghi. Xóa tài khoản không xóa nhật ký.
export const activityLogs = sqliteTable(
  'activity_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    actorId: integer('actor_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    action: text('action').notNull(),
    objectType: text('object_type').notNull(),
    objectId: text('object_id'),
    summary: text('summary').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('activity_logs_recent_idx').on(table.createdAt, table.id),
    index('activity_logs_actor_idx').on(table.actorId, table.action, table.objectType, table.objectId, table.createdAt),
    index('activity_logs_action_idx').on(table.action, table.createdAt),
  ],
);

// Một lần kiểm tra SEO. Trang đọc bản đã lưu, không quét lại khi mở trang.
export const seoHealthRuns = sqliteTable(
  'seo_health_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    startedAt: integer('started_at').notNull(),
    finishedAt: integer('finished_at'),
    phase: text('phase').notNull().default('posts'),
    cursor: integer('cursor').notNull().default(0),
    linksTruncated: integer('links_truncated').notNull().default(0),
    publishedTotal: integer('published_total').notNull().default(0),
  },
  (table) => [check('seo_health_runs_phase_check', sql`${table.phase} in ('posts', 'links', 'inbound', 'done')`)],
);

export const seoHealthPosts = sqliteTable(
  'seo_health_posts',
  {
    runId: integer('run_id')
      .notNull()
      .references(() => seoHealthRuns.id, { onDelete: 'cascade' }),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.runId, table.postId] })],
);

export const seoHealthLinks = sqliteTable(
  'seo_health_links',
  {
    runId: integer('run_id')
      .notNull()
      .references(() => seoHealthRuns.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
  },
  (table) => [primaryKey({ columns: [table.runId, table.path] })],
);

export const seoHealthIssues = sqliteTable(
  'seo_health_issues',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => seoHealthRuns.id, { onDelete: 'cascade' }),
    postId: integer('post_id').references(() => posts.id, { onDelete: 'cascade' }),
    postTitle: text('post_title').notNull().default(''),
    severity: text('severity').notNull(),
    code: text('code').notNull(),
    detail: text('detail').notNull(),
  },
  (table) => [
    index('seo_health_issues_filter_idx').on(table.runId, table.severity, table.code, table.postId),
    check('seo_health_issues_severity_check', sql`${table.severity} in ('error', 'warning')`),
  ],
);

/** Bình luận sản phẩm (guest + shop), duyệt trước khi hiện công khai. */
export const productComments = sqliteTable(
  'product_comments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    /** Null = bình luận gốc; nếu có thì phải trỏ comment gốc (1 cấp). */
    parentId: integer('parent_id').references((): AnySQLiteColumn => productComments.id, { onDelete: 'cascade' }),
    authorName: text('author_name').notNull(),
    authorKind: text('author_kind').notNull().default('guest'),
    /** Admin trả lời shop — dùng lấy avatar; null với guest. */
    adminUserId: integer('admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    r2Key: text('r2_key'),
    imageWidth: integer('image_width'),
    imageHeight: integer('image_height'),
    status: text('status').notNull().default('pending'),
    ipHash: text('ip_hash'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('product_comments_product_public_idx').on(table.productId, table.status, table.parentId, table.id),
    index('product_comments_admin_list_idx').on(table.status, table.createdAt, table.id),
    index('product_comments_rate_idx').on(table.ipHash, table.createdAt),
    index('product_comments_admin_user_idx').on(table.adminUserId),
    check('product_comments_author_kind_check', sql`${table.authorKind} IN ('guest', 'shop')`),
    check('product_comments_status_check', sql`${table.status} IN ('pending', 'approved', 'hidden')`),
  ],
);

/** Ảnh feedback mua hàng: media R2 hoặc path tĩnh /Images/feedback (seed). */
export const feedbackPhotos = sqliteTable(
  'feedback_photos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    mediaId: integer('media_id').references(() => media.id, { onDelete: 'cascade' }),
    publicPath: text('public_path'),
    altText: text('alt_text').notNull().default(''),
    width: integer('width'),
    height: integer('height'),
    sortOrder: integer('sort_order').notNull().default(0),
    /** 1–9 = đang ghim (thứ tự); null = không ghim. */
    pinRank: integer('pin_rank'),
    status: text('status').notNull().default('published'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('feedback_photos_media_uidx').on(table.mediaId),
    uniqueIndex('feedback_photos_pin_rank_uidx').on(table.pinRank),
    index('feedback_photos_public_list_idx').on(table.status, table.pinRank, table.id),
    check(
      'feedback_photos_source_check',
      sql`(${table.mediaId} IS NOT NULL AND ${table.publicPath} IS NULL) OR (${table.mediaId} IS NULL AND ${table.publicPath} IS NOT NULL)`,
    ),
    check('feedback_photos_status_check', sql`${table.status} IN ('published', 'hidden')`),
    check(
      'feedback_photos_pin_rank_check',
      sql`${table.pinRank} IS NULL OR (${table.pinRank} >= 1 AND ${table.pinRank} <= 9)`,
    ),
  ],
);

/**
 * Map hội thoại Pancake/Zalo → SĐT.
 * Tra cứu luôn theo PRIMARY KEY (channel, chat_id) — O(log n), ổn với hàng trăm nghìn dòng.
 */
export const chatPhoneMaps = sqliteTable(
  'chat_phone_maps',
  {
    channel: text('channel').notNull(),
    chatId: text('chat_id').notNull(),
    phone: text('phone').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    /** Nhân viên đánh dấu «không đặt / bỏ qua» — không hiện trong list chờ tạo đơn. */
    dismissedAt: integer('dismissed_at'),
    /**
     * Materialize «chờ tạo đơn»: 1 = hiện badge.
     * Cập nhật lúc ghi (upsert/dismiss/đơn), tránh NOT EXISTS trên orders mỗi lần poll.
     */
    pending: integer('pending', { mode: 'boolean' }).notNull().default(true),
  },
  (table) => [
    primaryKey({ columns: [table.channel, table.chatId] }),
    check('chat_phone_maps_channel_check', sql`${table.channel} in ('pancake', 'zalo')`),
    index('chat_phone_maps_phone_idx').on(table.phone),
    index('chat_phone_maps_dismissed_at_idx').on(table.dismissedAt),
    index('chat_phone_maps_pending_updated_idx').on(table.pending, table.updatedAt),
  ],
);

/** Job backup D1 → R2 (+ Drive tùy chọn). */
export const backupJobs = sqliteTable(
  'backup_jobs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').notNull(),
    trigger: text('trigger').notNull(),
    status: text('status').notNull(),
    tablesJson: text('tables_json'),
    r2Key: text('r2_key'),
    bytes: integer('bytes'),
    sha256: text('sha256'),
    driveFileId: text('drive_file_id'),
    driveStatus: text('drive_status').notNull().default('skipped'),
    error: text('error'),
    createdBy: integer('created_by').references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull(),
    finishedAt: integer('finished_at'),
    runAt: integer('run_at'),
    workflowInstanceId: text('workflow_instance_id'),
  },
  (table) => [
    index('backup_jobs_status_created_idx').on(table.status, table.createdAt),
    index('backup_jobs_kind_status_idx').on(table.kind, table.status, table.createdAt),
    index('backup_jobs_run_at_idx').on(table.runAt),
    check('backup_jobs_kind_check', sql`${table.kind} in ('full', 'partial')`),
    check('backup_jobs_trigger_check', sql`${table.trigger} in ('manual', 'schedule', 'pre_restore')`),
    check('backup_jobs_status_check', sql`${table.status} in ('queued', 'running', 'success', 'failed')`),
    check(
      'backup_jobs_drive_status_check',
      sql`${table.driveStatus} in ('skipped', 'pending', 'success', 'failed')`,
    ),
  ],
);

export const backupSettings = sqliteTable('backup_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/**
 * Ngân sách tiền công theo tháng (YYYY-MM, lịch VN) — chỉ để đối chiếu trên P&L.
 * Không trừ vào lãi ròng vì tiền công ước lượng đã nằm trong cost_goods đơn.
 */
export const pnlLaborBudgets = sqliteTable(
  'pnl_labor_budgets',
  {
    monthKey: text('month_key').primaryKey(),
    amount: integer('amount').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('pnl_labor_budgets_month_check', sql`${table.monthKey} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]'`),
    check('pnl_labor_budgets_amount_check', sql`${table.amount} >= 0`),
  ],
);

/** Khối merchandising trang chủ (hot / combo). Tối đa vài khối, ghim SP thủ công. */
export const homeCollections = sqliteTable(
  'home_collections',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    kind: text('kind').notNull(),
    productIdsJson: text('product_ids_json').notNull().default('[]'),
    ruleJson: text('rule_json'),
    active: integer('active').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('home_collections_active_sort_idx').on(table.active, table.sortOrder, table.id),
    check('home_collections_kind_check', sql`${table.kind} in ('products', 'pair_discount', 'bracelet_addon')`),
    check('home_collections_active_check', sql`${table.active} in (0, 1)`),
  ],
);
