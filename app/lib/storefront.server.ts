import { and, avg, count, eq } from "drizzle-orm";
import type { ProductView, StoreView } from "~/components/store/StorePage";
import { getDb } from "./db.server";
import { effectivePrice, saleActive, strikePrice } from "./products";
import { listCategories, paidCounts } from "./catalog.server";
import { products, reviews, stores } from "./schema";

export async function getStorefront(env: Env) {
  return (await getDb(env).query.stores.findFirst()) ?? null;
}

export async function requireStorefront(_request: Request, env: Env) {
  const store = await getStorefront(env);
  if (!store) throw new Response("Toko belum disiapkan.", { status: 404 });
  return store;
}

export function toStoreView(store: typeof stores.$inferSelect): StoreView {
  return { name: store.name, bio: store.bio, avatarKey: store.avatarKey, theme: store.theme, blocks: store.blocks, socials: store.socials };
}

export function toProductView(p: typeof products.$inferSelect): ProductView {
  return {
    id: p.id,
    slug: p.slug,
    type: p.type,
    title: p.title,
    tagline: p.tagline,
    price: p.price,
    comparePrice: p.comparePrice,
    coverKey: p.coverKey,
    settings: { eventAt: p.settings.eventAt, location: p.settings.location },
    categoryIds: p.categoryIds,
    featured: p.featured,
    createdAt: p.createdAt.getTime(),
    published: p.published,
  };
}

export async function storefrontData(env: Env, store: typeof stores.$inferSelect, onlyPublished = true) {
  const ratings = await getDb(env)
    .select({ productId: reviews.productId, avg: avg(reviews.rating), n: count() })
    .from(reviews)
    .where(and(eq(reviews.storeId, store.id), eq(reviews.hidden, false)))
    .groupBy(reviews.productId);
  const rating = new Map(ratings.map((r) => [r.productId, { avg: Number(r.avg ?? 0), count: r.n }]));
  const [categoryList, sold] = await Promise.all([listCategories(getDb(env), store.id), paidCounts(getDb(env), store.id)]);
  const list = await getDb(env)
    .select({
      id: products.id,
      slug: products.slug,
      type: products.type,
      title: products.title,
      tagline: products.tagline,
      price: products.price,
      comparePrice: products.comparePrice,
      coverKey: products.coverKey,
      settings: products.settings,
      categoryIds: products.categoryIds,
      featured: products.featured,
      createdAt: products.createdAt,
      published: products.published,
    })
    .from(products)
    .where(onlyPublished ? and(eq(products.storeId, store.id), eq(products.published, true)) : eq(products.storeId, store.id));
  return {
    store: toStoreView(store),
    products: Object.fromEntries(list.map((p) => [p.id, {
      id: p.id,
      slug: p.slug,
      type: p.type,
      title: p.title,
      tagline: p.tagline,
      price: effectivePrice(p),
      comparePrice: strikePrice(p),
      coverKey: p.coverKey,
      settings: { eventAt: p.settings.eventAt, location: p.settings.location },
      sale: saleActive(p),
      rating: rating.get(p.id),
      categoryIds: p.categoryIds,
      featured: p.featured,
      createdAt: p.createdAt.getTime(),
      sold: sold.get(p.id) ?? 0,
      published: p.published,
    }])),
    categories: categoryList.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
    branding: true,
  };
}
