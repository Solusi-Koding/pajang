import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`);

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const session = sqliteTable("session", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
});

export const stores = sqliteTable("stores", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  bio: text("bio").notNull().default(""),
  avatarKey: text("avatar_key"),
  theme: text("theme", { mode: "json" }).$type<import("./themes").ThemeConfig>().notNull(),
  blocks: text("blocks", { mode: "json" }).$type<import("./blocks").Block[]>().notNull(),
  socials: text("socials", { mode: "json" }).$type<Record<string, string>>().notNull().default({}),
  qrisPayload: text("qris_payload"),
  qrisMerchant: text("qris_merchant"),
  uniqueCode: integer("unique_code", { mode: "boolean" }).notNull().default(true),
  notifyEmail: integer("notify_email", { mode: "boolean" }).notNull().default(true),
  setupStep: integer("setup_step").notNull().default(99),
  createdAt: createdAt(),
});

export type ProductType = "digital" | "link" | "donation" | "course" | "event" | "booking" | "physical";

export type ProductSettings = {
  accessUrl?: string;
  accessNote?: string;
  suggested?: number[];
  eventAt?: string;
  eventEndAt?: string;
  location?: string;
  onlineUrl?: string;
  quota?: number;
  durationMin?: number;
  weekdays?: number[];
  times?: string[];
  daysAhead?: number;
  meetingUrl?: string;
  shippingFee?: number;
  stock?: number | null;
  thankYou?: string;
  salePrice?: number;
  saleEndsAt?: string;
  watermark?: boolean;
  certificate?: boolean;
};

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    type: text("type").$type<ProductType>().notNull(),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    tagline: text("tagline").notNull().default(""),
    description: text("description").notNull().default(""),
    price: integer("price").notNull().default(0),
    comparePrice: integer("compare_price"),
    coverKey: text("cover_key"),
    published: integer("published", { mode: "boolean" }).notNull().default(false),
    settings: text("settings", { mode: "json" }).$type<ProductSettings>().notNull().default({}),
    categoryIds: text("category_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    featured: integer("featured", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("products_store_slug").on(t.storeId, t.slug)],
);

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("categories_store_slug").on(t.storeId, t.slug)],
);

export const searchQueries = sqliteTable(
  "search_queries",
  {
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    query: text("query").notNull(),
    searches: integer("searches").notNull().default(0),
    results: integer("results").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.day, t.query] })],
);

export const productFiles = sqliteTable("product_files", {
  id: text("id").primaryKey(),
  productId: text("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  name: text("name").notNull(),
  size: integer("size").notNull(),
  createdAt: createdAt(),
});

export const lessons = sqliteTable(
  "lessons",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    section: text("section").notNull().default(""),
    title: text("title").notNull(),
    content: text("content").notNull().default(""),
    videoUrl: text("video_url"),
    position: integer("position").notNull().default(0),
    preview: integer("preview", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("lessons_product").on(t.productId, t.position)],
);

export type OrderStatus = "pending" | "review" | "paid" | "rejected" | "expired";

export type OrderDetails = {
  address?: string;
  city?: string;
  postalCode?: string;
  slotDate?: string;
  slotTime?: string;
  note?: string;
  shippingFee?: number;
  trackingNumber?: string;
  rejectReason?: string;
  discountLabel?: string;
};

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull().unique(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    productTitle: text("product_title").notNull(),
    buyerName: text("buyer_name").notNull(),
    buyerEmail: text("buyer_email").notNull(),
    buyerPhone: text("buyer_phone").notNull().default(""),
    quantity: integer("quantity").notNull().default(1),
    subtotal: integer("subtotal").notNull(),
    uniqueCode: integer("unique_code").notNull().default(0),
    total: integer("total").notNull(),
    status: text("status").$type<OrderStatus>().notNull().default("pending"),
    proofKey: text("proof_key"),
    details: text("details", { mode: "json" }).$type<OrderDetails>().notNull().default({}),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
    paidAt: integer("paid_at", { mode: "timestamp_ms" }),
    discountCode: text("discount_code"),
    discount: integer("discount").notNull().default(0),
    checkedInAt: integer("checked_in_at", { mode: "timestamp_ms" }),
    remindedAt: integer("reminded_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("orders_store_status").on(t.storeId, t.status, t.createdAt),
    index("orders_store_total").on(t.storeId, t.total, t.status),
    index("orders_product").on(t.productId, t.status),
  ],
);

export const lessonProgress = sqliteTable(
  "lesson_progress",
  {
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    doneAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.lessonId] })],
);

export const dailyStats = sqliteTable(
  "daily_stats",
  {
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    productId: text("product_id").notNull().default(""),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.day, t.productId] })],
);

export const linkClicks = sqliteTable(
  "link_clicks",
  {
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    target: text("target").notNull(),
    clicks: integer("clicks").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.day, t.target] })],
);

export const jobRuns = sqliteTable("job_runs", {
  name: text("name").primaryKey(),
  lastRun: integer("last_run").notNull(),
});

export type DiscountKind = "percent" | "amount";

export const discounts = sqliteTable(
  "discounts",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    kind: text("kind").$type<DiscountKind>().notNull(),
    value: integer("value").notNull(),
    productIds: text("product_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    minOrder: integer("min_order").notNull().default(0),
    quota: integer("quota"),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("discounts_store_code").on(t.storeId, t.code)],
);

export const reviews = sqliteTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    orderId: text("order_id")
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: "cascade" }),
    buyerName: text("buyer_name").notNull(),
    rating: integer("rating").notNull(),
    body: text("body").notNull().default(""),
    reply: text("reply").notNull().default(""),
    hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("reviews_product").on(t.productId, t.hidden), index("reviews_store").on(t.storeId, t.createdAt)],
);

export type ApiScope = "read" | "write";

export const apiTokens = sqliteTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    hint: text("hint").notNull(),
    scope: text("scope").$type<ApiScope>().notNull().default("write"),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("api_tokens_store").on(t.storeId)],
);

