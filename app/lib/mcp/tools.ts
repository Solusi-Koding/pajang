import { and, asc, count, desc, eq, inArray, isNotNull, like, or, sql, type SQL } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { discountLabel, normalizeCode, saveDiscount, type DiscountInput } from "../discounts.server";
import { formatDateTime, jakartaDay, rupiah, slugify, STATUS_LABEL } from "../format";
import { appUrl } from "../host.server";
import { checkInTicket, confirmOrder, rejectOrder, setTracking } from "../orders.server";
import { effectivePrice, PRODUCT_TYPES, saleActive, typeLabel } from "../products";
import { createProduct, deleteProduct, productToInput, publishBlocker, saveLesson, saveProduct, setPublished, type ProductInput } from "../products.server";
import { SOCIALS, type Block } from "../blocks";
import { mediaKey, sanitizeBlocks, sanitizeSocials, sanitizeTheme } from "../design";
import { featureReview } from "../reviews.server";
import { filterCatalog } from "../catalog";
import { bulkUpdateProducts, categoryCounts, createCategory, deleteCategory, listCategories, moveCategory, ownCategory, renameCategory, searchInsights, type BulkAction } from "../catalog.server";
import { discounts, lessons, orders, productFiles, products, reviews, stores, type OrderStatus, type ProductType } from "../schema";
import { storeAnalytics } from "../stats.server";
import { mediaUrl, putFromUrl } from "../storage.server";
import { FONTS, getPreset, hasLowAccentContrast, PRESETS, type ThemeConfig } from "../themes";
import { tool, type McpContext, type PromptDef, type ToolDef } from "./server";

type Product = typeof products.$inferSelect;
type Order = typeof orders.$inferSelect;

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const ACTIVE: OrderStatus[] = ["pending", "review", "paid"];
const PRODUCT_TYPE_IDS = PRODUCT_TYPES.map((t) => t.type) as [ProductType, ...ProductType[]];

const id = (what: string) => z.string().min(1).max(64).describe(`ID ${what}`);
const localTime = z.string().regex(LOCAL_TIME, "format YYYY-MM-DDTHH:mm (WIB)");
const rp = (desc: string) => z.number().int().min(0).describe(`${desc} dalam Rupiah, tanpa titik`);

const fromLocal = (v: string | null | undefined) => (v ? new Date(v + ":00+07:00") : null);
const toLocal = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 16) : null);
const mediaAbs = (c: McpContext, key: string | null) => (key ? appUrl(c.env, mediaUrl(key)!) : null);

async function ownProduct(c: McpContext, productId: string) {
  const p = await c.db.query.products.findFirst({ where: and(eq(products.id, productId), eq(products.storeId, c.store.id)) });
  if (!p) throw new Error(`Produk ${productId} tidak ditemukan di tokomu`);
  return p;
}

async function findOrder(c: McpContext, ref: string) {
  const code = ref.trim().toUpperCase();
  const o = await c.db.query.orders.findFirst({
    where: and(eq(orders.storeId, c.store.id), or(eq(orders.id, ref.trim()), eq(orders.code, code))),
  });
  if (!o) throw new Error(`Order ${ref} tidak ditemukan`);
  return o;
}

function productSummary(c: McpContext, p: Product) {
  const s = p.settings;
  return {
    id: p.id,
    type: p.type,
    type_label: typeLabel(p.type),
    title: p.title,
    slug: p.slug,
    published: p.published,
    price: p.price,
    effective_price: effectivePrice(p),
    compare_price: p.comparePrice,
    flash_sale: saleActive(p) ? { price: s.salePrice, ends_at_wib: s.saleEndsAt } : null,
    url: appUrl(c.env, `/p/${p.slug}`),
    cover_url: mediaAbs(c, p.coverKey),
    category_ids: p.categoryIds,
    featured: p.featured,
  };
}

function orderSummary(c: McpContext, o: Order) {
  return {
    id: o.id,
    code: o.code,
    status: o.status,
    status_label: STATUS_LABEL[o.status],
    product_id: o.productId,
    product_title: o.productTitle,
    buyer: { name: o.buyerName, email: o.buyerEmail, phone: o.buyerPhone },
    quantity: o.quantity,
    total: o.total,
    total_label: rupiah(o.total),
    created_at: o.createdAt,
    paid_at: o.paidAt,
    dashboard_url: appUrl(c.env, `/dasbor/order/${o.id}`),
  };
}

const productFields = {
  title: z.string().min(1).max(120).describe("Judul produk"),
  slug: z.string().max(60).describe("Bagian URL produk: /p/<slug>. Kosongkan untuk dibuat dari judul"),
  tagline: z.string().max(160).describe("Kalimat singkat di bawah judul"),
  description: z.string().max(8000).describe("Deskripsi lengkap (teks biasa, boleh baris baru)"),
  price: z.number().int().min(0).describe("Harga normal dalam Rupiah: 0 = gratis (tanpa pembayaran, langsung terkirim), selain itu minimal 1000. Untuk donasi: nominal minimal, minimal 1000"),
  compare_price: rp("Harga coret (harus lebih besar dari harga)").nullable(),
  thank_you: z.string().max(500).describe("Pesan terima kasih setelah pembayaran dikonfirmasi"),
  sale_price: rp("Harga flash sale; null untuk mematikan").nullable(),
  sale_ends_at: localTime.nullable().describe("Akhir flash sale, YYYY-MM-DDTHH:mm WIB"),
  access_url: z.string().max(500).describe("Akses link: URL rahasia yang dibuka setelah lunas"),
  access_note: z.string().max(1000).describe("Akses link: catatan akses"),
  event_at: localTime.nullable().describe("Event: mulai, YYYY-MM-DDTHH:mm WIB"),
  event_end_at: localTime.nullable().describe("Event: selesai, YYYY-MM-DDTHH:mm WIB"),
  location: z.string().max(200).describe("Event: lokasi offline"),
  online_url: z.string().max(500).describe("Event: link meeting online"),
  quota: z.number().int().min(0).nullable().describe("Event: kuota tiket; null/0 = tanpa batas"),
  duration_min: z.number().int().min(5).max(600).describe("Booking: durasi sesi (menit)"),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).describe("Booking: hari tersedia, 0=Minggu … 6=Sabtu"),
  times: z.array(z.string().regex(/^([01]?\d|2[0-3])[:.][0-5]\d$/)).max(24).describe("Booking: jam mulai tiap slot, mis. [\"10:00\",\"13:00\"] WIB"),
  days_ahead: z.number().int().min(1).max(90).describe("Booking: berapa hari ke depan bisa dipesan"),
  meeting_url: z.string().max(500).describe("Booking: link meeting"),
  stock: z.number().int().min(0).nullable().describe("Produk fisik: stok; null = tanpa batas"),
  shipping_fee: rp("Produk fisik: ongkir flat"),
  watermark: z.boolean().describe("Produk digital: stempel nama/email pembeli di PDF"),
  certificate: z.boolean().describe("Kelas: sertifikat setelah semua materi selesai"),
  suggested: z.array(z.number().int().min(1000)).max(6).describe("Donasi: pilihan nominal cepat"),
  category_ids: z.array(id("kategori")).max(20).describe("Kategori produk (ID dari list_categories); menggantikan kategori lama, [] untuk mengosongkan"),
  featured: z.boolean().describe("Produk unggulan: tampil paling atas di katalog"),
};
const productPatch = z.object(productFields).partial();
type ProductPatch = z.infer<typeof productPatch>;

function applyPatch(base: ProductInput, a: ProductPatch): ProductInput {
  const out = { ...base };
  const set = <K extends keyof ProductInput>(k: K, v: ProductInput[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set("title", a.title);
  set("slug", a.slug);
  set("tagline", a.tagline);
  set("description", a.description);
  set("price", a.price);
  if (a.compare_price !== undefined) out.comparePrice = a.compare_price ?? 0;
  set("thankYou", a.thank_you);
  if (a.sale_price !== undefined) out.salePrice = a.sale_price ?? 0;
  if (a.sale_ends_at !== undefined) out.saleEndsAt = a.sale_ends_at ?? "";
  if (a.sale_price === null) out.saleEndsAt = "";
  set("accessUrl", a.access_url);
  set("accessNote", a.access_note);
  if (a.event_at !== undefined) out.eventAt = a.event_at ?? "";
  if (a.event_end_at !== undefined) out.eventEndAt = a.event_end_at ?? "";
  set("location", a.location);
  set("onlineUrl", a.online_url);
  if (a.quota !== undefined) out.quota = a.quota ?? 0;
  set("durationMin", a.duration_min);
  set("weekdays", a.weekdays);
  set("times", a.times);
  set("daysAhead", a.days_ahead);
  set("meetingUrl", a.meeting_url);
  set("stock", a.stock);
  set("shippingFee", a.shipping_fee);
  set("watermark", a.watermark);
  set("certificate", a.certificate);
  set("suggested", a.suggested);
  set("categoryIds", a.category_ids);
  set("featured", a.featured);
  return out;
}

async function productDetail(c: McpContext, p: Product) {
  const [files, lessonList, [sold], [paid]] = await Promise.all([
    c.db.select({ id: productFiles.id, name: productFiles.name, size: productFiles.size }).from(productFiles).where(eq(productFiles.productId, p.id)).orderBy(asc(productFiles.createdAt)),
    c.db
      .select({ id: lessons.id, section: lessons.section, title: lessons.title, video_url: lessons.videoUrl, preview: lessons.preview, position: lessons.position })
      .from(lessons)
      .where(eq(lessons.productId, p.id))
      .orderBy(asc(lessons.position)),
    c.db
      .select({ n: sql<number>`coalesce(sum(${orders.quantity}), 0)` })
      .from(orders)
      .where(and(eq(orders.productId, p.id), inArray(orders.status, ACTIVE))),
    c.db
      .select({ n: count(), revenue: sql<number>`coalesce(sum(${orders.total}), 0)` })
      .from(orders)
      .where(and(eq(orders.productId, p.id), eq(orders.status, "paid"))),
  ]);
  const s = p.settings;
  const limit = p.type === "event" ? s.quota : p.type === "physical" ? s.stock : undefined;
  return {
    ...productSummary(c, p),
    tagline: p.tagline,
    description: p.description,
    settings: s,
    files,
    lessons: lessonList,
    sales: { paid_orders: Number(paid.n), revenue: Number(paid.revenue), units_reserved_or_sold: Number(sold.n) },
    remaining: limit != null ? Math.max(0, limit - Number(sold.n)) : null,
    publish_blocker: p.published ? null : await publishBlocker(c.db, p.type, p.id, s),
    created_at: p.createdAt,
  };
}

async function saveOrThrow(c: McpContext, p: Product, input: ProductInput) {
  const error = await saveProduct(c.db, c.store, p, input);
  if (error) throw new Error(error);
  return productDetail(c, await ownProduct(c, p.id));
}

const storeTools: ToolDef[] = [
  tool({
    name: "get_store_summary",
    title: "Ringkasan toko",
    description:
      "Info toko (nama, URL, jumlah produk, status QRIS) plus angka 30 hari terakhir: omzet, order lunas, kunjungan, klik link, order yang perlu dicek dan yang menunggu bayar. Panggil ini dulu untuk memahami toko.",
    input: z.object({}),
    async run(c) {
      const st = c.store;
      const [analytics, counts, prodList] = await Promise.all([
        storeAnalytics(c.env, st.id, 30),
        c.db
          .select({ status: orders.status, n: count() })
          .from(orders)
          .where(and(eq(orders.storeId, st.id)))
          .groupBy(orders.status),
        c.db.select({ id: products.id, title: products.title, published: products.published }).from(products).where(eq(products.storeId, st.id)),
      ]);
      const totals = analytics.series.reduce(
        (a, s) => ({ revenue: a.revenue + s.revenue, paid_orders: a.paid_orders + s.orders, store_visits: a.store_visits + s.views, link_clicks: a.link_clicks + s.clicks }),
        { revenue: 0, paid_orders: 0, store_visits: 0, link_clicks: 0 },
      );
      const today = analytics.series.find((s) => s.day === jakartaDay());
      const countBy = Object.fromEntries(counts.map((r) => [r.status, Number(r.n)]));
      const top = prodList
        .map((p) => ({ id: p.id, title: p.title, ...(analytics.perProduct[p.id] ?? { views: 0, revenue: 0, orders: 0 }) }))
        .sort((a, b) => b.revenue - a.revenue || b.views - a.views)
        .slice(0, 5);
      return {
        store: {
          name: st.name,
          username: st.username,
          bio: st.bio,
          url: appUrl(c.env),
          active_products: prodList.filter((p) => p.published).length,
          total_products: prodList.length,
          qris_ready: Boolean(st.qrisPayload),
          qris_merchant: st.qrisMerchant,
          unique_code: st.uniqueCode,
          email_notification: st.notifyEmail,
        },
        today: { revenue: today?.revenue ?? 0, paid_orders: today?.orders ?? 0, store_visits: today?.views ?? 0 },
        last_30_days: { ...totals, revenue_label: rupiah(totals.revenue) },
        orders: { needs_review: countBy.review ?? 0, waiting_payment: countBy.pending ?? 0, paid: countBy.paid ?? 0, rejected: countBy.rejected ?? 0, expired: countBy.expired ?? 0 },
        top_products_30d: top,
        currency: "IDR",
        timezone: "Asia/Jakarta (WIB)",
      };
    },
  }),
  tool({
    name: "update_store_profile",
    title: "Ubah nama, bio & avatar toko",
    description: "Ganti nama toko, bio, dan/atau foto avatar di halaman toko. avatar_key diambil dari upload_image_from_url; null menghapus avatar. Tema dan blok diatur lewat update_theme dan tool blok.",
    write: true,
    idempotent: true,
    input: z.object({
      name: z.string().min(1).max(60).optional(),
      bio: z.string().max(300).optional(),
      avatar_key: z.string().nullable().optional().describe("media_key dari upload_image_from_url"),
    }),
    async run(c, a) {
      const set: Partial<typeof stores.$inferInsert> = {};
      if (a.name !== undefined) set.name = a.name.trim().slice(0, 60);
      if (a.bio !== undefined) set.bio = a.bio.slice(0, 300);
      if (a.avatar_key !== undefined) {
        if (a.avatar_key !== null && !mediaKey(a.avatar_key)) throw new Error("avatar_key tidak valid, ambil dari upload_image_from_url");
        set.avatarKey = a.avatar_key;
      }
      if (set.name === "") throw new Error("Nama toko wajib diisi");
      if (!Object.keys(set).length) throw new Error("Isi name, bio, atau avatar_key");
      await c.db.update(stores).set(set).where(eq(stores.id, c.store.id));
      const avatarKey = set.avatarKey !== undefined ? set.avatarKey : c.store.avatarKey;
      return { ok: true, name: set.name ?? c.store.name, bio: set.bio ?? c.store.bio, avatar_url: mediaAbs(c, avatarKey ?? null) };
    },
  }),
];

const BLOCK_TYPES = ["catalog", "product", "link", "heading", "text", "video", "image", "gallery", "divider", "faq", "testimonial", "countdown", "affiliate", "callout", "stats", "pricelist", "voucher", "location", "steps"] as const;

const BLOCK_FIELDS = [
  "catalog: daftar produk otomatis. title?, categoryId? (ID kategori; kosong = semua), productType? (jenis produk), sort featured|newest|popular|price_asc|price_desc, layout grid|list, limit 2-48 (sisanya lewat Lihat semua ke /katalog), search (kotak cari, boolean), chips (tombol filter kategori, boolean)",
  "product: productId (ID produk tokomu), style card|featured|compact",
  "link: title, url, subtitle?, emoji?, highlight? (boolean), thumbKey? (media_key)",
  "heading: text",
  "text: text (maks 1000)",
  "video: url (YouTube/Vimeo/Spotify/TikTok), title?",
  "image: key (media_key, wajib), url? (tujuan saat diklik), alt?, ratio? auto|square|wide",
  "gallery: keys (array media_key, maks 12), cols? 2|3",
  "divider: style? line|dots|space",
  "faq: title?, items [{q, a}] maks 20",
  "testimonial: items [{name, role?, text, rating? 1-5}] maks 12",
  "countdown: title, to (YYYY-MM-DDTHH:mm WIB), url?, label? (teks tombol)",
  "affiliate: title?, layout grid|scroll|list (scroll = satu baris digeser ke samping), items [{title, url, price?, comparePrice?, imageKey?, badge?}] maks 30",
  "callout: title, badge?, text?, url?, label?",
  "stats: items [{value, label}] maks 4",
  "pricelist: title?, items [{name, price (teks, mis. 'Rp25rb'), desc?, badge?, url?}] maks 20",
  "voucher: title, code, desc?",
  "location: name, address, hours?, mapUrl?",
  "steps: title?, items [{step, title, desc?}] maks 12",
].join("\n");

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "warna hex 6 digit, mis. #ff5b24");
const blockData = z.record(z.string(), z.unknown()).describe("Isi blok sesuai jenisnya (lihat daftar field di deskripsi tool)");

async function loadDesign(c: McpContext) {
  const s = await c.db.query.stores.findFirst({ where: eq(stores.id, c.store.id), columns: { theme: true, blocks: true, socials: true } });
  if (!s) throw new Error("Toko tidak ditemukan");
  return s;
}

function blockView(c: McpContext, b: Block, i: number) {
  const media: Record<string, unknown> = {};
  if (b.type === "image") media.image_url = mediaAbs(c, b.key);
  if (b.type === "gallery") media.image_urls = b.keys.map((k) => mediaAbs(c, k));
  if (b.type === "link" && b.thumbKey) media.thumb_url = mediaAbs(c, b.thumbKey);
  return { position: i, ...b, ...media };
}

async function checkBlock(c: McpContext, b: Block) {
  if (b.type === "product") {
    if (!b.productId) throw new Error("Blok produk butuh productId");
    await ownProduct(c, b.productId);
  }
  if ((b.type === "link" || b.type === "video") && !b.url) throw new Error(`Blok ${b.type} butuh url`);
  if (b.type === "catalog" && b.categoryId) await ownCategory(c.db, c.store.id, b.categoryId);
}

async function saveBlocks(c: McpContext, blocks: Block[]) {
  if (blocks.length > 80) throw new Error("Maksimal 80 blok per halaman");
  await c.db.update(stores).set({ blocks }).where(eq(stores.id, c.store.id));
  return blocks.map((b, i) => blockView(c, b, i));
}

function findBlock(blocks: Block[], blockId: string) {
  const i = blocks.findIndex((b) => b.id === blockId);
  if (i < 0) throw new Error(`Blok ${blockId} tidak ditemukan. Lihat get_design untuk daftar ID blok.`);
  return i;
}

const designTools: ToolDef[] = [
  tool({
    name: "get_design",
    title: "Lihat tampilan toko",
    description:
      "Tampilan halaman toko saat ini: nama, bio, avatar, sosial media, tema (preset dan override), dan semua blok berurutan beserta ID-nya. Juga daftar preset tema, font, dan jenis blok. Panggil ini sebelum mengubah tampilan.",
    input: z.object({}),
    async run(c) {
      const d = await loadDesign(c);
      return {
        url: appUrl(c.env),
        name: c.store.name,
        bio: c.store.bio,
        avatar_url: mediaAbs(c, c.store.avatarKey),
        socials: d.socials,
        social_keys: SOCIALS.map((s) => s.key),
        theme: d.theme,
        theme_preset_name: getPreset(d.theme.preset).name,
        cover_url: mediaAbs(c, d.theme.coverKey ?? null),
        low_accent_contrast: hasLowAccentContrast(d.theme),
        presets: PRESETS.map((p) => ({ id: p.id, name: p.name, dark: p.dark, accent: p.accent })),
        fonts: FONTS,
        block_types: BLOCK_TYPES,
        blocks: d.blocks.map((b, i) => blockView(c, b, i)),
      };
    },
  }),
  tool({
    name: "update_theme",
    title: "Ubah tema toko",
    description:
      "Ubah sebagian tema halaman toko; field yang tidak diisi tetap. Isi null untuk menghapus override dan kembali ke bawaan preset, atau reset_overrides=true untuk memakai preset murni. Gambar cover_key diambil dari upload_image_from_url.",
    write: true,
    idempotent: true,
    input: z.object({
      preset: z.string().max(30).optional().describe("ID preset dari get_design"),
      reset_overrides: z.boolean().optional().describe("Buang semua override (warna, font, tombol, latar, dll) sebelum menerapkan field lain"),
      accent: hex.nullable().optional().describe("Warna aksen tombol/link"),
      font: z.enum(FONTS).nullable().optional().describe("Font isi"),
      heading_font: z.enum(FONTS).nullable().optional().describe("Font judul"),
      button: z.enum(["pill", "rounded", "square"]).nullable().optional(),
      button_fill: z.enum(["solid", "outline", "soft"]).nullable().optional(),
      card: z.enum(["solid", "glass", "outline", "flat"]).nullable().optional(),
      shadow: z.enum(["none", "soft", "crisp"]).nullable().optional(),
      radius: z.number().int().min(0).max(32).nullable().optional().describe("Kelengkungan sudut kartu dalam px"),
      background: z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("color"), color: hex }),
          z.object({ kind: z.literal("gradient"), from: hex, to: hex, angle: z.number().int().min(0).max(360).default(135) }),
        ])
        .nullable()
        .optional(),
      layout: z.enum(["center", "left", "banner"]).nullable().optional().describe("Tata letak header; banner memakai cover"),
      cover_key: z.string().nullable().optional().describe("media_key gambar cover header"),
      avatar_shape: z.enum(["circle", "rounded", "square", "hidden"]).nullable().optional(),
      motion: z.boolean().optional().describe("Animasi saat halaman dibuka"),
    }),
    async run(c, a) {
      const d = await loadDesign(c);
      const cur: Record<string, unknown> = a.reset_overrides ? { preset: d.theme.preset } : { ...d.theme };
      const map: [keyof typeof a, keyof ThemeConfig][] = [
        ["accent", "accent"], ["font", "font"], ["heading_font", "headingFont"], ["button", "button"], ["button_fill", "buttonFill"],
        ["card", "card"], ["shadow", "shadow"], ["radius", "radius"], ["background", "bg"], ["layout", "layout"], ["cover_key", "coverKey"], ["avatar_shape", "avatar"],
      ];
      if (a.preset !== undefined) {
        if (getPreset(a.preset).id !== a.preset) throw new Error(`Preset ${a.preset} tidak ada. Pilihan: ${PRESETS.map((p) => p.id).join(", ")}`);
        cur.preset = a.preset;
      }
      for (const [from, to] of map) {
        if (a[from] === undefined) continue;
        if (a[from] === null) delete cur[to];
        else cur[to] = a[from];
      }
      if (a.motion !== undefined) cur.motion = a.motion;
      if (a.cover_key && !mediaKey(a.cover_key)) throw new Error("cover_key tidak valid, ambil dari upload_image_from_url");
      const theme = sanitizeTheme(cur);
      await c.db.update(stores).set({ theme }).where(eq(stores.id, c.store.id));
      const lowContrast = hasLowAccentContrast(theme);
      return {
        ok: true,
        theme,
        low_accent_contrast: lowContrast,
        ...(lowContrast ? { warning: "Warna aksen kurang kontras dengan latar kartu; teks tombol bisa sulit dibaca." } : {}),
      };
    },
  }),
  tool({
    name: "update_socials",
    title: "Ubah sosial media toko",
    description: "Atur ikon sosial media di halaman toko. Isi username (tanpa @), nomor WA, email, atau URL lengkap; string kosong menghapus. Yang tidak diisi tetap.",
    write: true,
    idempotent: true,
    input: z.object(Object.fromEntries(SOCIALS.map((s) => [s.key, z.string().max(200).optional().describe(s.label)]))),
    async run(c, a) {
      const d = await loadDesign(c);
      const socials = sanitizeSocials({ ...d.socials, ...a });
      await c.db.update(stores).set({ socials }).where(eq(stores.id, c.store.id));
      return { ok: true, socials };
    },
  }),
  tool({
    name: "upload_image_from_url",
    title: "Unggah gambar untuk tampilan",
    description:
      "Unduh gambar (PNG/JPG/WEBP/GIF/AVIF, maks 8 MB) dari URL publik dan simpan. Kembalikan media_key untuk dipakai di blok (image, gallery, thumbKey link, imageKey afiliasi), cover_key di update_theme, dan avatar_key di update_store_profile.",
    write: true,
    openWorld: true,
    input: z.object({ image_url: z.url().describe("URL gambar http(s)") }),
    async run(c, a) {
      const up = await putFromUrl(c.env, a.image_url, "pub", { maxMb: 8, imagesOnly: true });
      return { media_key: up.key, url: mediaAbs(c, up.key) };
    },
  }),
  tool({
    name: "add_block",
    title: "Tambah blok halaman",
    description: `Tambah blok ke halaman toko (default di paling bawah). Field per jenis blok:\n${BLOCK_FIELDS}`,
    write: true,
    input: z.object({
      type: z.enum(BLOCK_TYPES),
      data: blockData,
      position: z.number().int().min(0).optional().describe("Posisi 0-based; kosongkan untuk paling bawah"),
      hidden: z.boolean().optional().describe("Simpan tapi belum ditampilkan"),
    }),
    async run(c, a) {
      const d = await loadDesign(c);
      const [block] = sanitizeBlocks([{ ...a.data, id: undefined, type: a.type, hidden: a.hidden }]);
      if (!block) throw new Error(`Isi blok ${a.type} tidak valid. Field: ${BLOCK_FIELDS.split("\n").find((l) => l.startsWith(a.type + ":"))}`);
      await checkBlock(c, block);
      const blocks = [...d.blocks];
      blocks.splice(Math.min(a.position ?? blocks.length, blocks.length), 0, block);
      const list = await saveBlocks(c, blocks);
      return { ok: true, block: list.find((b) => b.id === block.id), total_blocks: list.length };
    },
  }),
  tool({
    name: "update_block",
    title: "Ubah blok halaman",
    description: `Ubah isi blok yang ada; field di data digabung ke isi lama (array seperti items diganti utuh). Jenis blok tidak bisa diganti. Pakai hidden untuk menyembunyikan/menampilkan. Field per jenis blok:\n${BLOCK_FIELDS}`,
    write: true,
    idempotent: true,
    input: z.object({ block_id: id("blok"), data: blockData.optional(), hidden: z.boolean().optional() }),
    async run(c, a) {
      const d = await loadDesign(c);
      const i = findBlock(d.blocks, a.block_id);
      const old = d.blocks[i];
      const [block] = sanitizeBlocks([{ ...old, ...a.data, id: old.id, type: old.type, hidden: a.hidden ?? old.hidden }]);
      if (!block) throw new Error("Isi blok tidak valid");
      await checkBlock(c, block);
      const blocks = [...d.blocks];
      blocks[i] = block;
      const list = await saveBlocks(c, blocks);
      return { ok: true, block: list[i] };
    },
  }),
  tool({
    name: "move_block",
    title: "Pindahkan blok",
    description: "Ubah urutan blok: ke posisi tertentu (0 = paling atas) atau naik/turun satu langkah. Mengembalikan urutan baru.",
    write: true,
    input: z.object({
      block_id: id("blok"),
      position: z.number().int().min(0).optional().describe("Posisi tujuan 0-based"),
      direction: z.enum(["up", "down", "top", "bottom"]).optional(),
    }),
    async run(c, a) {
      if (a.position === undefined && !a.direction) throw new Error("Isi position atau direction");
      const d = await loadDesign(c);
      const blocks = [...d.blocks];
      const from = findBlock(blocks, a.block_id);
      const last = blocks.length - 1;
      const to = a.position !== undefined ? Math.min(a.position, last) : { up: Math.max(0, from - 1), down: Math.min(last, from + 1), top: 0, bottom: last }[a.direction!];
      const [b] = blocks.splice(from, 1);
      blocks.splice(to, 0, b);
      const list = await saveBlocks(c, blocks);
      return { ok: true, order: list.map((x) => ({ position: x.position, id: x.id, type: x.type, hidden: Boolean(x.hidden) })) };
    },
  }),
  tool({
    name: "delete_block",
    title: "Hapus blok",
    description: "Hapus satu blok dari halaman toko. Untuk sekadar menyembunyikan, pakai update_block dengan hidden=true.",
    write: true,
    destructive: true,
    input: z.object({ block_id: id("blok") }),
    async run(c, a) {
      const d = await loadDesign(c);
      const i = findBlock(d.blocks, a.block_id);
      const blocks = d.blocks.filter((_, j) => j !== i);
      await saveBlocks(c, blocks);
      return { deleted: true, block_id: a.block_id, total_blocks: blocks.length };
    },
  }),
  tool({
    name: "update_store_settings",
    title: "Ubah pengaturan toko",
    description: "Aktif/nonaktifkan kode unik 3 digit di total order (memudahkan mencocokkan mutasi QRIS) dan notifikasi email order baru ke penjual.",
    write: true,
    idempotent: true,
    input: z.object({ unique_code: z.boolean().optional(), email_notification: z.boolean().optional() }),
    async run(c, a) {
      const set: Partial<typeof stores.$inferInsert> = {};
      if (a.unique_code !== undefined) set.uniqueCode = a.unique_code;
      if (a.email_notification !== undefined) set.notifyEmail = a.email_notification;
      if (!Object.keys(set).length) throw new Error("Isi unique_code atau email_notification");
      await c.db.update(stores).set(set).where(eq(stores.id, c.store.id));
      return { ok: true, unique_code: set.uniqueCode ?? c.store.uniqueCode, email_notification: set.notifyEmail ?? c.store.notifyEmail };
    },
  }),
];

const productTools: ToolDef[] = [
  tool({
    name: "list_products",
    title: "Daftar produk",
    description:
      "Produk toko beserta harga, status tayang, kategori, jumlah terjual (lunas), omzet, dan sisa stok/kuota. Bisa dicari (judul, tagline, deskripsi, kategori) dan difilter per status, jenis, kategori, atau unggulan.",
    input: z.object({
      status: z.enum(["all", "published", "draft"]).default("all"),
      type: z.enum(PRODUCT_TYPE_IDS).optional().describe("Filter jenis produk"),
      query: z.string().max(60).optional().describe("Kata kunci pencarian"),
      category_id: z.string().max(20).optional().describe("ID kategori, atau \"none\" untuk produk tanpa kategori"),
      featured: z.boolean().optional().describe("true = hanya unggulan, false = hanya non-unggulan"),
    }),
    async run(c, a) {
      const where: SQL[] = [eq(products.storeId, c.store.id)];
      if (a.status !== "all") where.push(eq(products.published, a.status === "published"));
      if (a.type) where.push(eq(products.type, a.type));
      const [list, paid, reserved] = await Promise.all([
        c.db.select().from(products).where(and(...where)).orderBy(desc(products.createdAt)),
        c.db
          .select({ productId: orders.productId, n: count(), revenue: sql<number>`sum(${orders.total})` })
          .from(orders)
          .where(and(eq(orders.storeId, c.store.id), eq(orders.status, "paid")))
          .groupBy(orders.productId),
        c.db
          .select({ productId: orders.productId, n: sql<number>`sum(${orders.quantity})` })
          .from(orders)
          .where(and(eq(orders.storeId, c.store.id), inArray(orders.status, ACTIVE)))
          .groupBy(orders.productId),
      ]);
      const paidBy = new Map(paid.map((r) => [r.productId, r]));
      const usedBy = new Map(reserved.map((r) => [r.productId, Number(r.n)]));
      const cats = a.query ? await listCategories(c.db, c.store.id) : [];
      const picked = list.filter(
        (p) =>
          (a.featured === undefined || p.featured === a.featured) &&
          (!a.category_id || (a.category_id === "none" ? p.categoryIds.length === 0 : p.categoryIds.includes(a.category_id))),
      );
      const matched = a.query ? filterCatalog(picked.map((p) => ({ ...p, createdAt: p.createdAt.getTime() })), { q: a.query, sort: "newest" }, cats).map((x) => picked.find((p) => p.id === x.id)!) : picked;
      return {
        count: matched.length,
        products: matched.map((p) => {
          const limit = p.type === "event" ? p.settings.quota : p.type === "physical" ? p.settings.stock : undefined;
          return {
            ...productSummary(c, p),
            paid_orders: Number(paidBy.get(p.id)?.n ?? 0),
            revenue: Number(paidBy.get(p.id)?.revenue ?? 0),
            remaining: limit != null ? Math.max(0, limit - (usedBy.get(p.id) ?? 0)) : null,
          };
        }),
      };
    },
  }),
  tool({
    name: "get_product",
    title: "Detail produk",
    description: "Detail lengkap satu produk: deskripsi, pengaturan per jenis, file, materi kelas, penjualan, sisa stok, dan alasan kalau belum bisa ditayangkan.",
    input: z.object({ product_id: id("produk") }),
    async run(c, a) {
      return productDetail(c, await ownProduct(c, a.product_id));
    },
  }),
  tool({
    name: "create_product",
    title: "Buat produk",
    description:
      "Buat produk baru (sebagai draf) dan langsung isi detailnya. Jenis: digital (file), course (kelas), link (akses link), event, booking, physical (fisik), donation. Setelah dibuat: produk digital perlu file (add_product_file_from_url), kelas perlu materi (add_lesson), lalu tayangkan dengan set_product_published.",
    write: true,
    input: z.object({ type: z.enum(PRODUCT_TYPE_IDS).describe("Jenis produk"), ...productFields }).partial().required({ type: true, title: true }),
    async run(c, a) {
      const pid = await createProduct(c.db, c.store, a.type, { title: a.title, price: a.price });
      const p = await ownProduct(c, pid);
      const { type: _, ...patch } = a;
      let slug = patch.slug;
      if (!slug) {
        const wanted = slugify(a.title);
        const taken = wanted && (await c.db.query.products.findFirst({ where: and(eq(products.storeId, c.store.id), eq(products.slug, wanted)), columns: { id: true } }));
        slug = wanted && !taken ? wanted : p.slug;
      }
      const error = await saveProduct(c.db, c.store, p, applyPatch(productToInput(p), { ...patch, slug }));
      const detail = await productDetail(c, await ownProduct(c, pid));
      return error ? { created: true, warning: `Produk dibuat sebagai draf, tapi sebagian detail belum tersimpan: ${error}`, product: detail } : { created: true, product: detail };
    },
  }),
  tool({
    name: "update_product",
    title: "Ubah produk",
    description:
      "Ubah sebagian field produk; field yang tidak dikirim tetap. Validasinya sama dengan editor di dasbor (harga minimal Rp1.000, flash sale harus lebih murah, link harus http(s), dst).",
    write: true,
    idempotent: true,
    input: productPatch.extend({ product_id: id("produk") }),
    async run(c, { product_id, ...patch }) {
      const p = await ownProduct(c, product_id);
      return saveOrThrow(c, p, applyPatch(productToInput(p), patch));
    },
  }),
  tool({
    name: "set_product_published",
    title: "Tayangkan / sembunyikan produk",
    description: "Tayangkan (published=true) atau jadikan draf. Gagal dengan alasan jelas kalau produk belum siap dikirim.",
    write: true,
    idempotent: true,
    input: z.object({ product_id: id("produk"), published: z.boolean() }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      const error = await setPublished(c.db, c.store, p, a.published);
      if (error) throw new Error(error);
      return { ok: true, product_id: p.id, published: a.published, url: appUrl(c.env, `/p/${p.slug}`) };
    },
  }),
  tool({
    name: "delete_product",
    title: "Hapus produk",
    description: "Hapus produk beserta file-nya. Produk yang sudah punya order tidak dihapus, hanya dijadikan draf.",
    write: true,
    destructive: true,
    input: z.object({ product_id: id("produk") }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      const error = await deleteProduct(c.env, c.db, c.store, p);
      if (error) return { deleted: false, unpublished: true, message: error };
      return { deleted: true, product_id: p.id };
    },
  }),
  tool({
    name: "set_product_cover_from_url",
    title: "Pasang cover produk dari URL",
    description: "Unduh gambar (PNG/JPG/WEBP/GIF/AVIF, maks 8 MB) dari URL publik lalu jadikan cover produk.",
    write: true,
    openWorld: true,
    input: z.object({ product_id: id("produk"), image_url: z.url().describe("URL gambar http(s)") }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      const up = await putFromUrl(c.env, a.image_url, "pub", { maxMb: 8, imagesOnly: true });
      await c.db.update(products).set({ coverKey: up.key }).where(eq(products.id, p.id));
      return { ok: true, cover_url: mediaAbs(c, up.key) };
    },
  }),
  tool({
    name: "add_product_file_from_url",
    title: "Tambah file produk digital dari URL",
    description: "Unduh file (maks 95 MB) dari URL publik dan lampirkan ke produk digital. Pembeli mendapat link unduhnya setelah lunas.",
    write: true,
    openWorld: true,
    input: z.object({ product_id: id("produk digital"), file_url: z.url().describe("URL file http(s)"), name: z.string().max(200).optional().describe("Nama file yang dilihat pembeli, mis. ebook.pdf") }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      if (p.type !== "digital") throw new Error("File hanya untuk produk digital");
      const up = await putFromUrl(c.env, a.file_url, "files", { maxMb: 95, name: a.name });
      const fid = nanoid(12);
      await c.db.insert(productFiles).values({ id: fid, productId: p.id, key: up.key, name: up.name, size: up.size });
      return { ok: true, file: { id: fid, name: up.name, size: up.size } };
    },
  }),
  tool({
    name: "delete_product_file",
    title: "Hapus file produk",
    description: "Hapus satu file dari produk digital.",
    write: true,
    destructive: true,
    input: z.object({ product_id: id("produk"), file_id: id("file") }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      const f = await c.db.query.productFiles.findFirst({ where: and(eq(productFiles.id, a.file_id), eq(productFiles.productId, p.id)) });
      if (!f) throw new Error("File tidak ditemukan");
      await c.env.BUCKET.delete(f.key);
      await c.db.delete(productFiles).where(eq(productFiles.id, f.id));
      return { deleted: true, file_id: f.id };
    },
  }),
  tool({
    name: "add_lesson",
    title: "Tambah materi kelas",
    description: "Tambah materi ke produk kelas online (ditaruh paling akhir). Konten berupa teks; video lewat URL (YouTube, Vimeo, dll).",
    write: true,
    input: z.object({
      product_id: id("produk kelas"),
      title: z.string().min(1).max(160),
      section: z.string().max(120).default("").describe("Nama bab/bagian"),
      content: z.string().max(20000).default(""),
      video_url: z.string().max(500).default(""),
      preview: z.boolean().default(false).describe("Bisa ditonton gratis sebelum membeli"),
    }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      if (p.type !== "course") throw new Error("Materi hanya untuk produk kelas");
      const lessonId = await saveLesson(c.db, p.id, null, { title: a.title, section: a.section, content: a.content, videoUrl: a.video_url, preview: a.preview });
      return { ok: true, lesson_id: lessonId };
    },
  }),
  tool({
    name: "update_lesson",
    title: "Ubah materi kelas",
    description: "Ubah sebagian field materi; yang tidak dikirim tetap.",
    write: true,
    idempotent: true,
    input: z.object({
      product_id: id("produk kelas"),
      lesson_id: id("materi"),
      title: z.string().min(1).max(160).optional(),
      section: z.string().max(120).optional(),
      content: z.string().max(20000).optional(),
      video_url: z.string().max(500).optional(),
      preview: z.boolean().optional(),
    }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      const l = await c.db.query.lessons.findFirst({ where: and(eq(lessons.id, a.lesson_id), eq(lessons.productId, p.id)) });
      if (!l) throw new Error("Materi tidak ditemukan");
      await saveLesson(c.db, p.id, l.id, {
        title: a.title ?? l.title,
        section: a.section ?? l.section,
        content: a.content ?? l.content,
        videoUrl: a.video_url ?? l.videoUrl ?? "",
        preview: a.preview ?? l.preview,
      });
      return { ok: true, lesson_id: l.id };
    },
  }),
  tool({
    name: "delete_lesson",
    title: "Hapus materi kelas",
    description: "Hapus satu materi dari kelas.",
    write: true,
    destructive: true,
    input: z.object({ product_id: id("produk kelas"), lesson_id: id("materi") }),
    async run(c, a) {
      const p = await ownProduct(c, a.product_id);
      await c.db.delete(lessons).where(and(eq(lessons.id, a.lesson_id), eq(lessons.productId, p.id)));
      return { deleted: true, lesson_id: a.lesson_id };
    },
  }),
];

const orderTools: ToolDef[] = [
  tool({
    name: "list_orders",
    title: "Daftar order",
    description:
      "Daftar order terbaru. Status: review = pembeli bilang sudah bayar dan perlu dicocokkan dengan mutasi QRIS; pending = menunggu bayar; paid = lunas; rejected; expired. Bisa dicari dengan nama, email, kode order, atau nominal.",
    input: z.object({
      status: z.enum(["all", "review", "pending", "paid", "rejected", "expired"]).default("all"),
      query: z.string().max(100).optional().describe("Nama/email/kode order/nominal, mis. 50137"),
      product_id: z.string().max(64).optional(),
      limit: z.number().int().min(1).max(100).default(20),
      offset: z.number().int().min(0).default(0),
    }),
    async run(c, a) {
      const where: SQL[] = [eq(orders.storeId, c.store.id)];
      if (a.status !== "all") where.push(eq(orders.status, a.status));
      if (a.product_id) where.push(eq(orders.productId, a.product_id));
      const q = a.query?.trim();
      if (q) {
        const digits = q.replace(/\D/g, "");
        const conds = [like(orders.buyerName, `%${q}%`), like(orders.buyerEmail, `%${q}%`), like(orders.code, `%${q.toUpperCase()}%`)];
        if (digits.length >= 3) conds.push(like(sql`cast(${orders.total} as text)`, `%${digits}%`));
        where.push(or(...conds)!);
      }
      const list = await c.db
        .select()
        .from(orders)
        .where(and(...where))
        .orderBy(desc(orders.createdAt))
        .limit(a.limit + 1)
        .offset(a.offset);
      return { orders: list.slice(0, a.limit).map((o) => orderSummary(c, o)), has_more: list.length > a.limit, next_offset: list.length > a.limit ? a.offset + a.limit : null };
    },
  }),
  tool({
    name: "get_order",
    title: "Detail order",
    description: "Detail lengkap satu order (pakai ID atau kode 6 karakter): rincian harga, kode unik, diskon, alamat/jadwal, bukti bayar, resi.",
    input: z.object({ order: z.string().min(1).max(64).describe("ID order atau kode order, mis. K7QX2M") }),
    async run(c, a) {
      const o = await findOrder(c, a.order);
      return {
        ...orderSummary(c, o),
        subtotal: o.subtotal,
        unique_code: o.uniqueCode,
        discount: o.discount,
        discount_code: o.discountCode,
        details: o.details,
        has_payment_proof: Boolean(o.proofKey),
        claimed_paid_at: o.claimedAt,
        expires_at: o.status === "pending" ? o.expiresAt : null,
        checked_in_at: o.checkedInAt,
        buyer_url: appUrl(c.env, `/o/${o.id}`),
      };
    },
  }),
  tool({
    name: "confirm_order",
    title: "Konfirmasi pembayaran order",
    description:
      "Tandai order lunas: produk langsung dikirim ke pembeli lewat email. HANYA jalankan setelah penjual memastikan nominal total (termasuk 3 digit kode unik) masuk di mutasi QRIS. Tidak bisa dibatalkan.",
    write: true,
    destructive: true,
    idempotent: true,
    input: z.object({ order: z.string().min(1).max(64).describe("ID atau kode order") }),
    async run(c, a) {
      const o = await findOrder(c, a.order);
      const res = await confirmOrder(c.env, c.store, o.id);
      return { ok: true, order_id: o.id, code: o.code, status: res.status, total: o.total };
    },
  }),
  tool({
    name: "reject_order",
    title: "Tolak pembayaran order",
    description: "Tolak order yang belum lunas (mis. pembayaran tidak ditemukan). Pembeli diberi tahu lewat email beserta alasannya.",
    write: true,
    destructive: true,
    input: z.object({ order: z.string().min(1).max(64), reason: z.string().max(300).default("").describe("Alasan yang dikirim ke pembeli") }),
    async run(c, a) {
      const o = await findOrder(c, a.order);
      await rejectOrder(c.env, c.store, o.id, a.reason);
      return { ok: true, order_id: o.id, code: o.code, status: "rejected" };
    },
  }),
  tool({
    name: "set_tracking_number",
    title: "Isi nomor resi",
    description: "Simpan nomor resi pengiriman produk fisik; pembeli langsung diberi tahu lewat email. Kirim string kosong untuk menghapus.",
    write: true,
    idempotent: true,
    input: z.object({ order: z.string().min(1).max(64), tracking_number: z.string().max(100) }),
    async run(c, a) {
      const o = await findOrder(c, a.order);
      await setTracking(c.env, c.store, o.id, a.tracking_number);
      return { ok: true, order_id: o.id, tracking_number: a.tracking_number.trim() };
    },
  }),
];

const insightTools: ToolDef[] = [
  tool({
    name: "get_analytics",
    title: "Statistik toko",
    description: "Statistik toko untuk N hari terakhir: tren harian (kunjungan, order lunas, omzet, klik link), angka per produk, dan klik per link.",
    input: z.object({ days: z.number().int().min(1).max(90).default(30) }),
    async run(c, a) {
      const [stats, prods] = await Promise.all([
        storeAnalytics(c.env, c.store.id, a.days),
        c.db.select({ id: products.id, title: products.title }).from(products).where(eq(products.storeId, c.store.id)),
      ]);
      const perProduct = prods
        .map((p) => ({ id: p.id, title: p.title, ...(stats.perProduct[p.id] ?? { views: 0, revenue: 0, orders: 0 }) }))
        .filter((p) => p.views || p.orders)
        .sort((x, y) => y.revenue - x.revenue || y.views - x.views);
      return { days: a.days, daily: stats.series, per_product: perProduct, link_clicks: stats.perTarget };
    },
  }),
  tool({
    name: "list_events",
    title: "Daftar event & check-in",
    description: "Semua produk event dengan tanggal, tiket terjual, dan jumlah yang sudah check-in.",
    input: z.object({}),
    async run(c) {
      const rows = await c.db
        .select({
          id: products.id,
          title: products.title,
          settings: products.settings,
          tickets: sql<number>`coalesce(sum(case when ${orders.status} = 'paid' then ${orders.quantity} else 0 end), 0)`,
          paid_orders: sql<number>`coalesce(sum(case when ${orders.status} = 'paid' then 1 else 0 end), 0)`,
          checked_in: sql<number>`coalesce(sum(case when ${orders.checkedInAt} is not null then 1 else 0 end), 0)`,
        })
        .from(products)
        .leftJoin(orders, eq(orders.productId, products.id))
        .where(and(eq(products.storeId, c.store.id), eq(products.type, "event")))
        .groupBy(products.id);
      return {
        events: rows
          .map((e) => ({ id: e.id, title: e.title, event_at_wib: e.settings.eventAt ?? null, quota: e.settings.quota ?? null, tickets: Number(e.tickets), paid_orders: Number(e.paid_orders), checked_in: Number(e.checked_in) }))
          .sort((x, y) => (y.event_at_wib ?? "").localeCompare(x.event_at_wib ?? "")),
      };
    },
  }),
  tool({
    name: "check_in_ticket",
    title: "Check-in tiket event",
    description: "Check-in peserta pakai isi QR tiket (PJT:<id>) atau kode order 6 karakter. Satu tiket hanya bisa check-in sekali.",
    write: true,
    input: z.object({ ticket: z.string().min(1).max(80).describe("Isi QR tiket atau kode order") }),
    async run(c, a) {
      return checkInTicket(c.db, c.store.id, a.ticket);
    },
  }),
];

const discountFields = {
  code: z.string().min(3).max(30).describe("Kode promo (huruf/angka, otomatis kapital)"),
  kind: z.enum(["percent", "amount"]).describe("percent = persen, amount = potongan Rupiah"),
  value: z.number().int().min(1).describe("1–90 untuk persen, minimal 1000 untuk potongan Rupiah"),
  product_ids: z.array(id("produk")).max(100).describe("Batasi ke produk tertentu; kosong = semua produk"),
  min_order: rp("Minimal nilai produk"),
  quota: z.number().int().min(1).nullable().describe("Maksimal pemakaian; null = tanpa batas"),
  starts_at: localTime.nullable().describe("Mulai berlaku, YYYY-MM-DDTHH:mm WIB; null = sekarang"),
  ends_at: localTime.nullable().describe("Berakhir, YYYY-MM-DDTHH:mm WIB; null = tanpa batas"),
  active: z.boolean(),
};

function discountOut(c: McpContext, d: typeof discounts.$inferSelect) {
  return {
    id: d.id,
    code: d.code,
    kind: d.kind,
    value: d.value,
    label: discountLabel(d),
    product_ids: d.productIds,
    min_order: d.minOrder,
    quota: d.quota,
    starts_at_wib: toLocal(d.startsAt),
    ends_at_wib: toLocal(d.endsAt),
    active: d.active,
    share_url: `${appUrl(c.env)}?promo=${d.code}`,
  };
}

const promoTools: ToolDef[] = [
  tool({
    name: "list_discounts",
    title: "Daftar kode promo",
    description: "Semua kode promo dengan aturan dan hasilnya (dipakai berapa kali, berapa yang lunas, omzet, total potongan).",
    input: z.object({}),
    async run(c) {
      const [list, usage] = await Promise.all([
        c.db.select().from(discounts).where(eq(discounts.storeId, c.store.id)).orderBy(desc(discounts.createdAt)),
        c.db
          .select({ code: orders.discountCode, status: orders.status, n: count(), off: sql<number>`sum(${orders.discount})`, revenue: sql<number>`sum(${orders.total})` })
          .from(orders)
          .where(and(eq(orders.storeId, c.store.id), inArray(orders.status, ACTIVE), isNotNull(orders.discountCode)))
          .groupBy(orders.discountCode, orders.status),
      ]);
      return {
        discounts: list.map((d) => {
          const rows = usage.filter((u) => u.code === d.code);
          const paid = rows.filter((r) => r.status === "paid");
          return {
            ...discountOut(c, d),
            used: rows.reduce((x, r) => x + Number(r.n), 0),
            paid_orders: paid.reduce((x, r) => x + Number(r.n), 0),
            revenue: paid.reduce((x, r) => x + Number(r.revenue), 0),
            total_discount_given: paid.reduce((x, r) => x + Number(r.off), 0),
          };
        }),
      };
    },
  }),
  tool({
    name: "create_discount",
    title: "Buat kode promo",
    description: "Buat kode promo baru. Diskon hanya memotong nilai produk (bukan ongkir atau kode unik). Bagikan lewat share_url yang dikembalikan.",
    write: true,
    input: z.object(discountFields).partial().required({ code: true, kind: true, value: true }),
    async run(c, a) {
      const input: DiscountInput = {
        code: a.code,
        kind: a.kind,
        value: a.value,
        productIds: a.product_ids ?? [],
        minOrder: a.min_order ?? 0,
        quota: a.quota ?? null,
        startsAt: fromLocal(a.starts_at),
        endsAt: fromLocal(a.ends_at),
        active: a.active ?? true,
      };
      const error = await saveDiscount(c.db, c.store.id, null, input);
      if (error) throw new Error(error);
      const d = await c.db.query.discounts.findFirst({ where: and(eq(discounts.storeId, c.store.id), eq(discounts.code, normalizeCode(input.code))) });
      return { created: true, discount: d ? discountOut(c, d) : null };
    },
  }),
  tool({
    name: "update_discount",
    title: "Ubah kode promo",
    description: "Ubah sebagian aturan kode promo (termasuk menonaktifkan dengan active=false). Field yang tidak dikirim tetap.",
    write: true,
    idempotent: true,
    input: z.object(discountFields).partial().extend({ discount_id: id("kode promo") }),
    async run(c, a) {
      const d = await c.db.query.discounts.findFirst({ where: and(eq(discounts.id, a.discount_id), eq(discounts.storeId, c.store.id)) });
      if (!d) throw new Error("Kode promo tidak ditemukan");
      const error = await saveDiscount(c.db, c.store.id, d.id, {
        code: a.code ?? d.code,
        kind: a.kind ?? d.kind,
        value: a.value ?? d.value,
        productIds: a.product_ids ?? d.productIds,
        minOrder: a.min_order ?? d.minOrder,
        quota: a.quota !== undefined ? a.quota : d.quota,
        startsAt: a.starts_at !== undefined ? fromLocal(a.starts_at) : d.startsAt,
        endsAt: a.ends_at !== undefined ? fromLocal(a.ends_at) : d.endsAt,
        active: a.active ?? d.active,
      });
      if (error) throw new Error(error);
      const fresh = await c.db.query.discounts.findFirst({ where: eq(discounts.id, d.id) });
      return { updated: true, discount: fresh ? discountOut(c, fresh) : null };
    },
  }),
  tool({
    name: "delete_discount",
    title: "Hapus kode promo",
    description: "Hapus kode promo. Order lama yang memakai kode ini tidak berubah.",
    write: true,
    destructive: true,
    input: z.object({ discount_id: id("kode promo") }),
    async run(c, a) {
      await c.db.delete(discounts).where(and(eq(discounts.id, a.discount_id), eq(discounts.storeId, c.store.id)));
      return { deleted: true, discount_id: a.discount_id };
    },
  }),
];

async function ownReview(c: McpContext, reviewId: string) {
  const r = await c.db.query.reviews.findFirst({ where: and(eq(reviews.id, reviewId), eq(reviews.storeId, c.store.id)) });
  if (!r) throw new Error("Ulasan tidak ditemukan");
  return r;
}

const reviewTools: ToolDef[] = [
  tool({
    name: "list_reviews",
    title: "Daftar ulasan pembeli",
    description: "Ulasan dari pembeli terverifikasi (rating 1–5, teks, balasan penjual, tersembunyi atau tidak).",
    input: z.object({
      product_id: z.string().max(64).optional(),
      max_rating: z.number().int().min(1).max(5).optional().describe("Mis. 3 untuk melihat ulasan bintang 1–3 saja"),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    async run(c, a) {
      const where: SQL[] = [eq(reviews.storeId, c.store.id)];
      if (a.product_id) where.push(eq(reviews.productId, a.product_id));
      if (a.max_rating) where.push(sql`${reviews.rating} <= ${a.max_rating}`);
      const rows = await c.db
        .select({ r: reviews, product: products.title })
        .from(reviews)
        .innerJoin(products, eq(products.id, reviews.productId))
        .where(and(...where))
        .orderBy(desc(reviews.createdAt))
        .limit(a.limit);
      const avg = rows.length ? rows.reduce((x, { r }) => x + r.rating, 0) / rows.length : null;
      return {
        average_rating: avg && Math.round(avg * 10) / 10,
        reviews: rows.map(({ r, product }) => ({ id: r.id, product_id: r.productId, product, buyer_name: r.buyerName, rating: r.rating, body: r.body, reply: r.reply, hidden: r.hidden, created_at: r.createdAt })),
      };
    },
  }),
  tool({
    name: "reply_review",
    title: "Balas ulasan",
    description: "Tulis atau ganti balasan penjual yang tampil di bawah ulasan. String kosong menghapus balasan.",
    write: true,
    idempotent: true,
    input: z.object({ review_id: id("ulasan"), reply: z.string().max(600) }),
    async run(c, a) {
      const r = await ownReview(c, a.review_id);
      await c.db.update(reviews).set({ reply: a.reply.trim().slice(0, 600) }).where(eq(reviews.id, r.id));
      return { ok: true, review_id: r.id };
    },
  }),
  tool({
    name: "set_review_hidden",
    title: "Sembunyikan / tampilkan ulasan",
    description: "Sembunyikan ulasan dari halaman produk, atau tampilkan lagi.",
    write: true,
    idempotent: true,
    input: z.object({ review_id: id("ulasan"), hidden: z.boolean() }),
    async run(c, a) {
      const r = await ownReview(c, a.review_id);
      await c.db.update(reviews).set({ hidden: a.hidden }).where(eq(reviews.id, r.id));
      return { ok: true, review_id: r.id, hidden: a.hidden };
    },
  }),
  tool({
    name: "feature_review",
    title: "Jadikan ulasan testimoni",
    description: "Salin ulasan ke blok testimoni di halaman toko (dibuat otomatis kalau belum ada).",
    write: true,
    input: z.object({ review_id: id("ulasan") }),
    async run(c, a) {
      const r = await ownReview(c, a.review_id);
      const error = await featureReview(c.db, c.store, r);
      if (error) throw new Error(error);
      return { ok: true, review_id: r.id };
    },
  }),
];

const catalogTools: ToolDef[] = [
  tool({
    name: "list_categories",
    title: "Daftar kategori produk",
    description: "Kategori produk toko berurutan beserta jumlah produk (semua dan yang tayang), plus URL halaman katalog per kategori.",
    input: z.object({}),
    async run(c) {
      const [list, counts] = await Promise.all([listCategories(c.db, c.store.id), categoryCounts(c.db, c.store.id)]);
      return {
        catalog_url: appUrl(c.env, "/katalog"),
        categories: list.map((x) => ({
          ...x,
          products: counts[x.id]?.total ?? 0,
          published_products: counts[x.id]?.published ?? 0,
          url: appUrl(c.env, `/katalog?kategori=${encodeURIComponent(x.slug)}`),
        })),
      };
    },
  }),
  tool({
    name: "create_category",
    title: "Buat kategori",
    description: "Buat kategori produk baru (maks 50, nama maks 40 karakter). Kalau nama yang sama sudah ada, kategori itu yang dikembalikan.",
    write: true,
    idempotent: true,
    input: z.object({ name: z.string().min(1).max(40) }),
    async run(c, a) {
      return { ok: true, category: await createCategory(c.db, c.store.id, a.name) };
    },
  }),
  tool({
    name: "update_category",
    title: "Ubah kategori",
    description: "Ganti nama kategori dan/atau pindahkan urutannya (position 0 = paling depan di deretan filter).",
    write: true,
    idempotent: true,
    input: z.object({ category_id: id("kategori"), name: z.string().min(1).max(40).optional(), position: z.number().int().min(0).optional() }),
    async run(c, a) {
      if (a.name === undefined && a.position === undefined) throw new Error("Isi name atau position");
      if (a.name !== undefined) await renameCategory(c.db, c.store.id, a.category_id, a.name);
      if (a.position !== undefined) await moveCategory(c.db, c.store.id, a.category_id, a.position);
      return { ok: true, categories: await listCategories(c.db, c.store.id) };
    },
  }),
  tool({
    name: "delete_category",
    title: "Hapus kategori",
    description: "Hapus kategori. Produknya tetap ada, hanya dilepas dari kategori ini; blok katalog yang memfilter kategori ini berubah menampilkan semua produk.",
    write: true,
    destructive: true,
    input: z.object({ category_id: id("kategori") }),
    async run(c, a) {
      return deleteCategory(c.db, c.store.id, a.category_id);
    },
  }),
  tool({
    name: "bulk_update_products",
    title: "Ubah banyak produk sekaligus",
    description:
      "Jalankan satu aksi ke banyak produk (maks 200): publish, unpublish, feature (unggulan), unfeature, add_category, remove_category, set_categories (ganti seluruh kategori), atau delete (produk yang sudah punya order hanya dijadikan draf). Hasil dilaporkan per produk. Konfirmasi ke penjual sebelum delete.",
    write: true,
    input: z.object({
      product_ids: z.array(id("produk")).min(1).max(200),
      action: z.enum(["publish", "unpublish", "feature", "unfeature", "add_category", "remove_category", "set_categories", "delete"]),
      category_id: z.string().max(20).optional().describe("Wajib untuk add_category / remove_category"),
      category_ids: z.array(id("kategori")).max(20).optional().describe("Untuk set_categories"),
    }),
    async run(c, a) {
      let op: BulkAction;
      if (a.action === "add_category" || a.action === "remove_category") {
        if (!a.category_id) throw new Error("Isi category_id");
        op = { action: a.action, categoryId: a.category_id };
      } else if (a.action === "set_categories") {
        op = { action: "set_categories", categoryIds: a.category_ids ?? [] };
      } else {
        op = { action: a.action };
      }
      const r = await bulkUpdateProducts(c.env, c.db, c.store, a.product_ids, op);
      return { action: a.action, succeeded: r.filter((x) => x.ok).length, failed: r.filter((x) => !x.ok).length, results: r };
    },
  }),
  tool({
    name: "get_search_insights",
    title: "Kata kunci yang dicari pembeli",
    description: "Apa saja yang dicari pembeli di katalog toko: kata kunci teratas dan yang tidak ada hasilnya (ide produk baru, atau tanda judul/tagline perlu memuat kata itu).",
    input: z.object({ days: z.number().int().min(1).max(90).default(30) }),
    async run(c, a) {
      return searchInsights(c.db, c.store.id, a.days);
    },
  }),
];

export const TOOLS: ToolDef[] = [...storeTools, ...designTools, ...productTools, ...catalogTools, ...orderTools, ...insightTools, ...promoTools, ...reviewTools];

export const PROMPTS: PromptDef[] = [
  {
    name: "ringkasan_harian",
    title: "Ringkasan toko hari ini",
    description: "Ringkas omzet, order yang perlu dicek, dan produk terlaris.",
    text: () =>
      "Pakai get_store_summary dan list_orders (status review dan pending) untuk membuat ringkasan singkat tokoku hari ini dalam Bahasa Indonesia: omzet hari ini dan 30 hari, order yang perlu kucek pembayarannya (sebutkan kode, nama, dan nominal persisnya), order yang masih menunggu bayar, dan 3 produk terlaris. Tutup dengan 1–2 saran tindakan.",
  },
  {
    name: "cek_pembayaran",
    title: "Cocokkan pembayaran QRIS",
    description: "Bantu mencocokkan order berstatus 'perlu dicek' dengan mutasi QRIS.",
    arguments: [{ name: "mutasi", description: "Tempel daftar nominal yang masuk di mutasi QRIS (opsional)" }],
    text: (a) =>
      `Ambil order berstatus review dengan list_orders. ${a.mutasi ? `Ini mutasi QRIS-ku:\n${a.mutasi}\n\nCocokkan nominal total tiap order (persis sampai 3 digit terakhir) dengan mutasi itu.` : "Tampilkan kode, nama pembeli, dan nominal persis tiap order supaya bisa kucocokkan dengan mutasi QRIS."} Jangan menjalankan confirm_order sebelum aku menyetujui order mana yang dikonfirmasi.`,
  },
  {
    name: "buat_produk",
    title: "Buat produk dari ide",
    description: "Ubah ide produk jadi listing lengkap (judul, tagline, deskripsi, harga).",
    arguments: [{ name: "ide", description: "Ide produk, mis. 'e-book resep MPASI 50 menu'", required: true }],
    text: (a) =>
      `Bantu aku membuat produk dari ide ini: ${a.ide ?? ""}\nUsulkan jenis produk yang cocok, judul, tagline, deskripsi yang menjual (Bahasa Indonesia, tanpa klaim berlebihan), dan harga. Tunjukkan dulu drafnya; setelah kusetujui, buat dengan create_product sebagai draf dan beri tahu langkah yang masih perlu (file, materi, atau link akses) sebelum ditayangkan.`,
  },
  {
    name: "evaluasi_promo",
    title: "Evaluasi promo & penjualan",
    description: "Analisis penjualan dan kode promo, lalu beri saran.",
    text: () =>
      "Pakai get_analytics (30 hari) dan list_discounts. Jelaskan produk mana yang banyak dilihat tapi jarang dibeli, link mana yang paling sering diklik, dan kode promo mana yang efektif. Beri 3 saran konkret yang bisa kujalankan minggu ini.",
  },
];

export function instructions(c: McpContext) {
  return [
    `Kamu terhubung ke toko "${c.store.name}" (${appUrl(c.env)}) — toko link-in-bio Pajang dengan pembayaran QRIS langsung ke penjual.`,
    `Akses token: ${c.scope === "write" ? "baca & tulis" : "baca saja"}.`,
    "Semua nominal dalam Rupiah (integer, tanpa desimal). Waktu input/output berformat lokal WIB (Asia/Jakarta) seperti 2026-12-31T19:00, kecuali field *_at yang berupa timestamp ISO UTC.",
    "Order 'review' berarti pembeli mengaku sudah bayar; total memuat kode unik 3 digit supaya bisa dicocokkan dengan mutasi QRIS. Jangan pernah menjalankan confirm_order tanpa persetujuan eksplisit penjual, karena itu langsung mengirim produk ke pembeli.",
    "Order bisa dirujuk dengan ID atau kode 6 karakter. Produk baru selalu dibuat sebagai draf; tayangkan dengan set_product_published setelah syaratnya terpenuhi (lihat publish_blocker di get_product).",
    "Produk banyak: pakai list_products dengan query/category_id untuk mencari, kategori lewat list_categories/create_category, dan bulk_update_products untuk aksi massal. Untuk menampilkan banyak produk sekaligus, pasang blok catalog (bukan satu blok product per produk).",
    "Tampilan toko: panggil get_design dulu untuk melihat tema dan ID blok. Perubahan langsung tayang; gambar diunggah dulu dengan upload_image_from_url lalu dipakai lewat media_key. Kalau editor Tampilan di dasbor sedang terbuka lalu disimpan, perubahan dari sini bisa tertimpa.",
    `Waktu server sekarang: ${formatDateTime(Date.now())} WIB.`,
  ].join("\n");
}
