import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { normalizeQuery } from "./catalog";
import type { Db } from "./db.server";
import { getDb } from "./db.server";
import { jakartaDay, slugify } from "./format";
import { deleteProduct, setPublished, validCategoryIds } from "./products.server";
import { categories, orders, products, searchQueries, stores } from "./schema";
import { isBot } from "./stats.server";

type Store = typeof stores.$inferSelect;

export const MAX_CATEGORIES = 50;

export async function listCategories(db: Db, storeId: string) {
  return db
    .select({ id: categories.id, name: categories.name, slug: categories.slug, position: categories.position })
    .from(categories)
    .where(eq(categories.storeId, storeId))
    .orderBy(asc(categories.position), asc(categories.createdAt));
}

export async function categoryCounts(db: Db, storeId: string) {
  const list = await db.select({ categoryIds: products.categoryIds, published: products.published }).from(products).where(eq(products.storeId, storeId));
  const out: Record<string, { total: number; published: number }> = {};
  for (const p of list) {
    for (const id of p.categoryIds) {
      out[id] ??= { total: 0, published: 0 };
      out[id].total++;
      if (p.published) out[id].published++;
    }
  }
  return out;
}

async function uniqueSlug(db: Db, storeId: string, name: string, exceptId?: string) {
  const base = slugify(name) || "kategori";
  const taken = new Set(
    (await db.select({ id: categories.id, slug: categories.slug }).from(categories).where(eq(categories.storeId, storeId)))
      .filter((c) => c.id !== exceptId)
      .map((c) => c.slug),
  );
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

function cleanName(name: string) {
  const v = name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!v) throw new Error("Nama kategori wajib diisi");
  return v;
}

export async function createCategory(db: Db, storeId: string, rawName: string) {
  const name = cleanName(rawName);
  const existing = await listCategories(db, storeId);
  const same = existing.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (same) return same;
  if (existing.length >= MAX_CATEGORIES) throw new Error(`Maksimal ${MAX_CATEGORIES} kategori`);
  const row = { id: nanoid(10), storeId, name, slug: await uniqueSlug(db, storeId, name), position: existing.length };
  await db.insert(categories).values(row);
  return { id: row.id, name: row.name, slug: row.slug, position: row.position };
}

export async function ownCategory(db: Db, storeId: string, id: string) {
  const c = await db.query.categories.findFirst({ where: and(eq(categories.id, id), eq(categories.storeId, storeId)) });
  if (!c) throw new Error(`Kategori ${id} tidak ditemukan`);
  return c;
}

export async function renameCategory(db: Db, storeId: string, id: string, rawName: string) {
  const c = await ownCategory(db, storeId, id);
  const name = cleanName(rawName);
  const slug = await uniqueSlug(db, storeId, name, c.id);
  await db.update(categories).set({ name, slug }).where(eq(categories.id, c.id));
  return { id: c.id, name, slug, position: c.position };
}

export async function moveCategory(db: Db, storeId: string, id: string, position: number) {
  const list = await listCategories(db, storeId);
  const from = list.findIndex((c) => c.id === id);
  if (from < 0) throw new Error(`Kategori ${id} tidak ditemukan`);
  const [c] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(position, list.length)), 0, c);
  const [first, ...rest] = list.map((x, i) => db.update(categories).set({ position: i }).where(eq(categories.id, x.id)));
  await db.batch([first, ...rest]);
  return list.map((x, i) => ({ ...x, position: i }));
}

/** Deletes a category, takes it off every product, and turns catalog blocks filtered on it into "all products". */
export async function deleteCategory(db: Db, storeId: string, id: string) {
  const c = await ownCategory(db, storeId, id);
  const [tagged, store] = await Promise.all([
    db.select({ id: products.id, categoryIds: products.categoryIds }).from(products).where(eq(products.storeId, storeId)),
    db.query.stores.findFirst({ where: eq(stores.id, storeId), columns: { blocks: true } }),
  ]);
  const blocks = (store?.blocks ?? []).map((b) => (b.type === "catalog" && b.categoryId === c.id ? { ...b, categoryId: undefined } : b));
  await db.batch([
    db.delete(categories).where(eq(categories.id, c.id)),
    db.update(stores).set({ blocks }).where(eq(stores.id, storeId)),
    ...tagged
      .filter((p) => p.categoryIds.includes(c.id))
      .map((p) => db.update(products).set({ categoryIds: p.categoryIds.filter((x) => x !== c.id) }).where(eq(products.id, p.id))),
  ]);
  return { deleted: true, id: c.id, name: c.name };
}

export type BulkAction =
  | { action: "publish" }
  | { action: "unpublish" }
  | { action: "feature" }
  | { action: "unfeature" }
  | { action: "add_category"; categoryId: string }
  | { action: "remove_category"; categoryId: string }
  | { action: "set_categories"; categoryIds: string[] }
  | { action: "delete" };

export type BulkResult = { id: string; title: string; ok: boolean; message?: string };

export async function bulkUpdateProducts(env: Env, db: Db, store: Store, ids: string[], op: BulkAction): Promise<BulkResult[]> {
  const unique = [...new Set(ids)].slice(0, 200);
  if (!unique.length) throw new Error("Pilih minimal 1 produk");
  const list = await db.select().from(products).where(and(eq(products.storeId, store.id), inArray(products.id, unique)));
  const results: BulkResult[] = unique.filter((id) => !list.some((p) => p.id === id)).map((id) => ({ id, title: "", ok: false, message: "Produk tidak ditemukan" }));
  if (op.action === "add_category" || op.action === "remove_category") await ownCategory(db, store.id, op.categoryId);
  const setIds = op.action === "set_categories" ? await validCategoryIds(db, store.id, op.categoryIds) : [];

  for (const p of list) {
    const done = (message?: string, ok = !message) => results.push({ id: p.id, title: p.title, ok, message });
    switch (op.action) {
      case "publish":
      case "unpublish": {
        const fresh = await db.query.products.findFirst({ where: eq(products.id, p.id) });
        const error = await setPublished(db, store, fresh ?? p, op.action === "publish");
        done(error ?? undefined);
        break;
      }
      case "feature":
      case "unfeature":
        await db.update(products).set({ featured: op.action === "feature" }).where(eq(products.id, p.id));
        done();
        break;
      case "add_category":
        if (!p.categoryIds.includes(op.categoryId)) await db.update(products).set({ categoryIds: [...p.categoryIds, op.categoryId] }).where(eq(products.id, p.id));
        done();
        break;
      case "remove_category":
        await db.update(products).set({ categoryIds: p.categoryIds.filter((x) => x !== op.categoryId) }).where(eq(products.id, p.id));
        done();
        break;
      case "set_categories":
        await db.update(products).set({ categoryIds: setIds }).where(eq(products.id, p.id));
        done();
        break;
      case "delete": {
        const error = await deleteProduct(env, db, store, p);
        done(error ?? undefined, !error);
        break;
      }
    }
  }
  return results;
}

export async function paidCounts(db: Db, storeId: string) {
  const rows = await db
    .select({ productId: orders.productId, n: count() })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.status, "paid")))
    .groupBy(orders.productId);
  return new Map(rows.map((r) => [r.productId, Number(r.n)]));
}

export function logSearch(env: Env, ctx: ExecutionContext, request: Request, storeId: string, rawQuery: string, results: number) {
  const query = normalizeQuery(rawQuery);
  if (query.length < 2 || isBot(request)) return;
  const n = Math.max(0, Math.min(10_000, Math.round(results) || 0));
  ctx.waitUntil(
    getDb(env)
      .insert(searchQueries)
      .values({ storeId, day: jakartaDay(), query, searches: 1, results: n })
      .onConflictDoUpdate({
        target: [searchQueries.storeId, searchQueries.day, searchQueries.query],
        set: { searches: sql`${searchQueries.searches} + 1`, results: n },
      })
      .run()
      .catch((e) => console.error("[search]", e)),
  );
}

export async function searchInsights(db: Db, storeId: string, days = 30) {
  const since = jakartaDay(new Date(Date.now() - (days - 1) * 86400_000));
  const rows = await db
    .select({
      query: searchQueries.query,
      searches: sql<number>`sum(${searchQueries.searches})`,
      lastDay: sql<string>`max(${searchQueries.day})`,
      // SQLite fills a bare column from the row that max() picked, i.e. the latest day's result count.
      results: searchQueries.results,
    })
    .from(searchQueries)
    .where(and(eq(searchQueries.storeId, storeId), gte(searchQueries.day, since)))
    .groupBy(searchQueries.query)
    .orderBy(desc(sql`sum(${searchQueries.searches})`))
    .limit(200);
  const list = rows.map((r) => ({ query: r.query, searches: Number(r.searches), results: Number(r.results) }));
  return {
    days,
    total_searches: list.reduce((a, r) => a + r.searches, 0),
    top: list.slice(0, 20),
    no_results: list.filter((r) => r.results === 0).slice(0, 20),
  };
}
