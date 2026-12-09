import { and, desc, eq } from "drizzle-orm";
import { getDb } from "~/lib/db.server";
import { appUrl } from "~/lib/host.server";
import { categories, products } from "~/lib/schema";
import { getStorefront } from "~/lib/storefront.server";
import type { Route } from "./+types/sitemap.xml";

type SitemapEntry = {
  loc: string;
  lastmod?: string;
  changefreq?: "daily" | "weekly" | "monthly";
  priority?: string;
};

function escXml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function renderUrlset(entries: SitemapEntry[]) {
  const urls = entries
    .map((e) => {
      const parts = [`<loc>${escXml(e.loc)}</loc>`];
      if (e.lastmod) parts.push(`<lastmod>${e.lastmod}</lastmod>`);
      if (e.changefreq) parts.push(`<changefreq>${e.changefreq}</changefreq>`);
      if (e.priority) parts.push(`<priority>${e.priority}</priority>`);
      return `  <url>${parts.join("")}</url>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export async function loader({ context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const db = getDb(env);
  const store = await getStorefront(env);
  if (!store) return new Response("Not found", { status: 404 });

  const [prods, cats] = await Promise.all([
    db
      .select({ slug: products.slug, createdAt: products.createdAt, categoryIds: products.categoryIds })
      .from(products)
      .where(and(eq(products.storeId, store.id), eq(products.published, true)))
      .orderBy(desc(products.createdAt)),
    db.select({ id: categories.id, slug: categories.slug }).from(categories).where(eq(categories.storeId, store.id)),
  ]);

  const entries: SitemapEntry[] = [{ loc: appUrl(env, "/"), changefreq: "weekly", priority: "1.0" }];
  if (prods.length) entries.push({ loc: appUrl(env, "/katalog"), changefreq: "weekly", priority: "0.7" });
  for (const c of cats) {
    if (prods.some((p) => p.categoryIds.includes(c.id))) {
      entries.push({ loc: appUrl(env, `/katalog?kategori=${encodeURIComponent(c.slug)}`), changefreq: "weekly", priority: "0.6" });
    }
  }
  for (const p of prods) {
    entries.push({ loc: appUrl(env, `/p/${p.slug}`), lastmod: p.createdAt.toISOString(), changefreq: "weekly", priority: "0.8" });
  }

  return new Response(renderUrlset(entries), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
