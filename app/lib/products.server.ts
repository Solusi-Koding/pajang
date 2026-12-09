import { and, asc, count, eq, ne } from "drizzle-orm";
import { nanoid } from "nanoid";
import { safeUrl, type Block } from "./blocks";
import { mediaKey } from "./design";
import { slugify } from "./format";
import { PRODUCT_DEFAULTS } from "./products";
import type { Db } from "./db.server";
import { categories, lessons, orders, productFiles, products, stores, type ProductSettings, type ProductType } from "./schema";

type Store = typeof stores.$inferSelect;
type Product = typeof products.$inferSelect;

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export type ProductInput = {
  title: string;
  slug: string;
  tagline: string;
  description: string;
  price: number;
  comparePrice: number;
  coverKey: string;
  published: boolean;
  thankYou: string;
  salePrice: number;
  saleEndsAt: string;
  accessUrl: string;
  accessNote: string;
  eventAt: string;
  eventEndAt: string;
  location: string;
  onlineUrl: string;
  quota: number;
  durationMin: number;
  weekdays: number[];
  times: string[];
  daysAhead: number;
  meetingUrl: string;
  stock: number | null;
  shippingFee: number;
  watermark: boolean;
  certificate: boolean;
  suggested: number[];
  categoryIds: string[];
  featured: boolean;
};

export function productToInput(p: Product): ProductInput {
  const s = p.settings;
  return {
    title: p.title,
    slug: p.slug,
    tagline: p.tagline,
    description: p.description,
    price: p.price,
    comparePrice: p.comparePrice ?? 0,
    coverKey: p.coverKey ?? "",
    published: p.published,
    thankYou: s.thankYou ?? "",
    salePrice: s.salePrice ?? 0,
    saleEndsAt: s.saleEndsAt ?? "",
    accessUrl: s.accessUrl ?? "",
    accessNote: s.accessNote ?? "",
    eventAt: s.eventAt ?? "",
    eventEndAt: s.eventEndAt ?? "",
    location: s.location ?? "",
    onlineUrl: s.onlineUrl ?? "",
    quota: s.quota ?? 0,
    durationMin: s.durationMin ?? 60,
    weekdays: s.weekdays ?? [],
    times: s.times ?? [],
    daysAhead: s.daysAhead ?? 14,
    meetingUrl: s.meetingUrl ?? "",
    stock: s.stock ?? null,
    shippingFee: s.shippingFee ?? 0,
    watermark: Boolean(s.watermark),
    certificate: s.certificate !== false,
    suggested: s.suggested ?? [],
    categoryIds: p.categoryIds,
    featured: p.featured,
  };
}

const clip = (v: string, max: number) => v.trim().slice(0, max);

// undefined = left empty, null = filled in but not a usable http(s) link.
export function linkOrNull(raw: string) {
  const v = clip(raw, 500);
  if (!v) return undefined;
  return safeUrl(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`) ?? null;
}

/** Validates and stores a full product edit. Returns an error message, or null when saved. */
export async function saveProduct(db: Db, store: Store, product: Product, input: ProductInput): Promise<string | null> {
  const title = clip(input.title, 120);
  if (!title) return "Judul wajib diisi";
  const slug = slugify(clip(input.slug, 2000) || title) || product.id;
  const clash = await db.query.products.findFirst({ where: and(eq(products.storeId, store.id), eq(products.slug, slug), ne(products.id, product.id)) });
  if (clash) return "Link produk sudah dipakai produk lain";

  const published = input.published;

  const s: ProductSettings = { thankYou: clip(input.thankYou, 500) || undefined };
  if (product.type !== "donation") {
    const sale = input.salePrice;
    const saleEnds = clip(input.saleEndsAt, 20);
    if (sale) {
      if (!LOCAL_TIME.test(saleEnds)) return "Isi kapan flash sale berakhir";
      if (sale >= input.price) return "Harga flash sale harus lebih murah dari harga normal";
      if (sale < 1000) return "Harga flash sale minimal Rp1.000";
      s.salePrice = sale;
      s.saleEndsAt = saleEnds;
    }
  }
  switch (product.type) {
    case "link": {
      const access = linkOrNull(input.accessUrl);
      if (access === null) return "Link akses harus diawali https://";
      s.accessUrl = access;
      s.accessNote = clip(input.accessNote, 1000);
      break;
    }
    case "event": {
      const eventAt = clip(input.eventAt, 2000);
      s.eventAt = LOCAL_TIME.test(eventAt) ? eventAt : undefined;
      s.eventEndAt = clip(input.eventEndAt, 20) || undefined;
      s.location = clip(input.location, 200);
      const online = linkOrNull(input.onlineUrl);
      if (online === null) return "Link event online tidak valid";
      s.onlineUrl = online;
      s.quota = input.quota || undefined;
      break;
    }
    case "booking": {
      s.durationMin = input.durationMin || 60;
      s.weekdays = input.weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
      s.times = input.times
        .map((t) => t.trim().replace(".", ":").replace(/^(\d):/, "0$1:"))
        .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
        .sort();
      s.daysAhead = Math.min(90, input.daysAhead || 14);
      const meeting = linkOrNull(input.meetingUrl);
      if (meeting === null) return "Link meeting tidak valid";
      s.meetingUrl = meeting;
      break;
    }
    case "physical":
      s.stock = input.stock;
      s.shippingFee = input.shippingFee;
      break;
    case "digital":
      s.watermark = input.watermark;
      break;
    case "course":
      s.certificate = input.certificate;
      break;
    case "donation":
      s.suggested = input.suggested.filter((x) => x >= 1000).slice(0, 6);
      break;
  }
  const price = input.price;
  if (product.type === "donation" && price < 1000) return "Nominal minimal Rp1.000";
  if (price > 0 && price < 1000) return "Harga minimal Rp1.000, atau isi 0 untuk produk gratis";
  if (published) {
    const missing = await publishBlocker(db, product.type, product.id, s);
    if (missing) return missing;
  }

  await db
    .update(products)
    .set({
      title,
      slug,
      tagline: clip(input.tagline, 160),
      description: clip(input.description, 8000),
      price,
      comparePrice: input.comparePrice > price ? input.comparePrice : null,
      coverKey: mediaKey(clip(input.coverKey, 2000)) ?? null,
      published,
      settings: s,
      categoryIds: await validCategoryIds(db, store.id, input.categoryIds),
      featured: input.featured,
    })
    .where(eq(products.id, product.id));
  return null;
}

export async function setPublished(db: Db, store: Store, product: Product, publish: boolean): Promise<string | null> {
  if (publish && !product.published) {
    const missing = await publishBlocker(db, product.type, product.id, product.settings);
    if (missing) return missing;
  }
  await db.update(products).set({ published: publish }).where(and(eq(products.id, product.id), eq(products.storeId, store.id)));
  return null;
}

/** Deletes a product, or unpublishes it when it already has orders. Returns an error message when it could not be deleted. */
export async function deleteProduct(env: Env, db: Db, store: Store, product: Product): Promise<string | null> {
  const [{ n }] = await db.select({ n: count() }).from(orders).where(eq(orders.productId, product.id));
  if (n > 0) {
    await db.update(products).set({ published: false }).where(eq(products.id, product.id));
    return "Produk ini sudah punya order, jadi tidak bisa dihapus. Statusnya sudah diubah ke Draf.";
  }
  const files = await db.select({ key: productFiles.key }).from(productFiles).where(eq(productFiles.productId, product.id));
  if (files.length) await env.BUCKET.delete(files.map((f) => f.key));
  const fresh = await db.query.stores.findFirst({ where: eq(stores.id, store.id), columns: { blocks: true } });
  await db.batch([
    db.delete(products).where(eq(products.id, product.id)),
    db
      .update(stores)
      .set({ blocks: (fresh?.blocks ?? store.blocks).filter((b) => !(b.type === "product" && b.productId === product.id)) })
      .where(eq(stores.id, store.id)),
  ]);
  return null;
}

export async function publishBlocker(db: Db, type: ProductType, id: string, s: ProductSettings) {
  if (type === "link" && !s.accessUrl) return "Isi link akses dulu sebelum produk ditayangkan.";
  if (type === "event" && !s.eventAt) return "Isi tanggal & jam event dulu sebelum ditayangkan.";
  if (type === "booking" && (!s.weekdays?.length || !s.times?.length)) return "Pilih hari dan jam tersedia dulu sebelum ditayangkan.";
  if (type === "digital") {
    const [{ n }] = await db.select({ n: count() }).from(productFiles).where(eq(productFiles.productId, id));
    if (n === 0) return "Upload minimal 1 file dulu sebelum produk ditayangkan.";
  }
  if (type === "course") {
    const [{ n }] = await db.select({ n: count() }).from(lessons).where(eq(lessons.productId, id));
    if (n === 0) return "Tambahkan minimal 1 materi dulu sebelum kelas ditayangkan.";
  }
  return null;
}

export async function createProduct(
  db: Db,
  store: typeof stores.$inferSelect,
  type: ProductType,
  over: { title?: string; price?: number; settings?: ProductSettings; blockStyle?: "card" | "featured" | "compact" } = {},
) {
  const def = PRODUCT_DEFAULTS[type];
  const id = nanoid(12);
  const [{ n }] = await db.select({ n: count() }).from(products).where(eq(products.storeId, store.id));
  await db.insert(products).values({
    id,
    storeId: store.id,
    type,
    title: over.title || def.title,
    slug: `${type}-${n + 1}-${id.slice(0, 4).toLowerCase()}`,
    price: over.price ?? def.price,
    settings: { ...def.settings, ...over.settings },
  });
  const fresh = await db.query.stores.findFirst({ where: eq(stores.id, store.id), columns: { blocks: true } });
  const blocks = [...(fresh?.blocks ?? store.blocks)];
  // A catalog block already lists new products, so a separate product block would show it twice.
  if (blocks.some((b) => b.type === "catalog" && !b.hidden)) return id;
  const block: Block = { id: nanoid(8), type: "product", productId: id, style: over.blockStyle ?? "card" };
  const lastProduct = blocks.map((b) => b.type).lastIndexOf("product");
  const firstHeading = blocks.findIndex((b) => b.type === "heading");
  const at = lastProduct >= 0 ? lastProduct + 1 : firstHeading >= 0 ? firstHeading + 1 : 0;
  blocks.splice(at, 0, block);
  await db.update(stores).set({ blocks }).where(eq(stores.id, store.id));
  return id;
}

export type LessonInput = { section: string; title: string; content: string; videoUrl: string; preview: boolean };

/** Adds a lesson (no lessonId) or edits one of this product's lessons. Returns the lesson id. */
export async function saveLesson(db: Db, productId: string, lessonId: string | null, input: LessonInput) {
  const values = {
    section: clip(input.section, 120),
    title: clip(input.title, 160) || "Materi tanpa judul",
    content: clip(input.content, 20000),
    videoUrl: linkOrNull(input.videoUrl) ?? null,
    preview: input.preview,
  };
  if (lessonId) {
    await db.update(lessons).set(values).where(and(eq(lessons.id, lessonId), eq(lessons.productId, productId)));
    return lessonId;
  }
  const [{ n }] = await db.select({ n: count() }).from(lessons).where(eq(lessons.productId, productId));
  const id = nanoid(12);
  await db.insert(lessons).values({ id, productId, position: n, ...values });
  return id;
}

/** Keeps only ids of this store's categories, in category order. */
export async function validCategoryIds(db: Db, storeId: string, ids: string[]) {
  if (!ids.length) return [];
  const own = await db.select({ id: categories.id }).from(categories).where(eq(categories.storeId, storeId)).orderBy(asc(categories.position));
  const want = new Set(ids);
  return own.map((c) => c.id).filter((id) => want.has(id));
}
