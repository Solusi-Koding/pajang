import { Form, Link } from "react-router";
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { catalogHref, ProductGrid, StoreFonts } from "~/components/store/StorePage";
import { cx } from "~/components/ui";
import { CATALOG_SORTS, filterCatalog, type CatalogSort } from "~/lib/catalog";
import { logSearch } from "~/lib/catalog.server";
import { appUrl } from "~/lib/host.server";
import { PRODUCT_TYPES, typeLabel } from "~/lib/products";
import type { ProductType } from "~/lib/schema";
import { buildMeta } from "~/lib/seo";
import { requireStorefront, storefrontData } from "~/lib/storefront.server";
import { themeVars } from "~/lib/themes";
import type { Route } from "./+types/store.catalog";

const PER_PAGE = 24;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env, ctx } = context.cloudflare;
  const store = await requireStorefront(request, env);
  const sf = await storefrontData(env, store);
  const sp = new URL(request.url).searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 60);
  const category = sf.categories.find((c) => c.slug === sp.get("kategori")) ?? null;
  const type = PRODUCT_TYPES.find((t) => t.type === sp.get("jenis"))?.type;
  const sort = (CATALOG_SORTS.find((s) => s.value === sp.get("urut"))?.value ?? "featured") as CatalogSort;
  const all = Object.values(sf.products);
  const results = filterCatalog(all, { q, categoryId: category?.id, type, sort }, sf.categories);
  const pages = Math.max(1, Math.ceil(results.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.get("hal")) || 1));
  if (q && sp.get("cari") === "1") logSearch(env, ctx, request, store.id, q, results.length);

  const shown = results.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const origin = appUrl(env);
  return {
    store: { name: sf.store.name, avatarKey: sf.store.avatarKey, theme: sf.store.theme },
    products: Object.fromEntries(shown.map((p) => [p.id, p])),
    shown,
    total: results.length,
    poolTotal: all.length,
    categories: sf.categories.filter((c) => all.some((p) => p.categoryIds?.includes(c.id))),
    types: [...new Set(all.map((p) => p.type))].map((t) => ({ type: t, label: typeLabel(t) })),
    filter: { q, category: category?.slug ?? "", categoryName: category?.name ?? "", type: type ?? "", sort },
    page,
    pages,
    origin,
    appOrigin: new URL(env.APP_URL).origin,
  };
}

export function meta({ data }: Route.MetaArgs) {
  if (!data) return buildMeta({ title: "Katalog", noindex: true });
  const { store, filter, origin } = data;
  const what = filter.categoryName || (filter.type ? typeLabel(filter.type as ProductType) : "Semua produk");
  const canonical = `${origin}${catalogHref({ category: filter.category, type: filter.type })}`;
  return buildMeta({
    title: filter.q ? `Cari “${filter.q}” · ${store.name}` : `${what} · ${store.name}`,
    description: `${what} dari ${store.name}: ${data.total} produk. Bayar langsung via QRIS.`,
    canonical,
    noindex: Boolean(filter.q),
    siteName: store.name,
    image: store.avatarKey ? `${origin}/media/${store.avatarKey}` : `${data.appOrigin}/og.png`,
    imageAlt: store.name,
    imageSize: !store.avatarKey ? { width: 1200, height: 630 } : undefined,
  });
}

export default function Catalog({ loaderData }: Route.ComponentProps) {
  const { store, filter, shown, total, page, pages } = loaderData;
  const pageHref = (n: number) => {
    const base = catalogHref({ q: filter.q, category: filter.category, type: filter.type, sort: filter.sort });
    return n <= 1 ? base : `${base}${base.includes("?") ? "&" : "?"}hal=${n}`;
  };
  const chip = (active: boolean) => cx("shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition", active ? "s-btn" : "s-card");

  return (
    <div className="store-root min-h-dvh" style={themeVars(store.theme)}>
      <StoreFonts theme={store.theme} />
      <main className="mx-auto max-w-[720px] px-5 pt-6 pb-16">
        <Link to="/" className="s-muted inline-flex max-w-full items-center gap-2 text-sm font-semibold hover:opacity-80">
          <ArrowLeft className="size-4 shrink-0" /> <span className="truncate">{store.name}</span>
        </Link>
        <h1 className="mt-5 text-3xl leading-tight font-semibold tracking-tight break-words">{filter.categoryName || "Katalog"}</h1>
        <p className="s-muted mt-1 text-sm">{filter.q ? `${total} hasil untuk “${filter.q}”` : `${total} produk`}</p>

        <Form method="get" className="mt-5 flex gap-2">
          <input type="hidden" name="cari" value="1" />
          {filter.category && <input type="hidden" name="kategori" value={filter.category} />}
          {filter.type && <input type="hidden" name="jenis" value={filter.type} />}
          <label className="s-card flex min-w-0 flex-1 items-center gap-2 !rounded-full px-4 py-2.5">
            <Search className="size-4 shrink-0 opacity-50" />
            <input
              type="search"
              name="q"
              defaultValue={filter.q}
              key={filter.q}
              placeholder={filter.categoryName ? `Cari di ${filter.categoryName}…` : `Cari di ${loaderData.poolTotal} produk…`}
              aria-label="Cari produk"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:opacity-60"
              style={{ color: "var(--s-text)" }}
            />
          </label>
          <select
            name="urut"
            defaultValue={filter.sort}
            key={filter.sort}
            onChange={(e) => e.currentTarget.form?.requestSubmit()}
            aria-label="Urutkan produk"
            className="s-card shrink-0 !rounded-full bg-transparent px-3 text-sm font-semibold outline-none"
            style={{ color: "var(--s-text)" }}
          >
            {CATALOG_SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Form>

        {(loaderData.categories.length > 0 || loaderData.types.length > 1) && (
          <nav aria-label="Filter produk" className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            <Link to={catalogHref({ q: filter.q, sort: filter.sort })} className={chip(!filter.category && !filter.type)}>Semua</Link>
            {loaderData.categories.length > 0
              ? loaderData.categories.map((c) => (
                  <Link key={c.id} to={catalogHref({ q: filter.q, category: c.slug, sort: filter.sort })} className={chip(filter.category === c.slug)}>{c.name}</Link>
                ))
              : loaderData.types.map((t) => (
                  <Link key={t.type} to={catalogHref({ q: filter.q, type: t.type, sort: filter.sort })} className={chip(filter.type === t.type)}>{t.label}</Link>
                ))}
          </nav>
        )}

        <div className="mt-5">
          {shown.length === 0 ? (
            <div className="s-card p-8 text-center">
              <p className="font-semibold">Produk tidak ditemukan</p>
              <p className="s-muted mt-1 text-sm">Coba kata lain, atau lihat <Link to="/katalog" className="font-semibold underline">semua produk</Link>.</p>
            </div>
          ) : (
            <ProductGrid items={shown} layout="grid" products={loaderData.products} lazyImages />
          )}
        </div>

        {pages > 1 && (
          <nav aria-label="Halaman" className="mt-6 flex items-center justify-center gap-3 text-sm font-semibold">
            {page > 1 ? <Link to={pageHref(page - 1)} className="s-card inline-flex items-center gap-1 px-3 py-2"><ChevronLeft className="size-4" /> Sebelumnya</Link> : null}
            <span className="s-muted">{page} / {pages}</span>
            {page < pages ? <Link to={pageHref(page + 1)} className="s-card inline-flex items-center gap-1 px-3 py-2">Berikutnya <ChevronRight className="size-4" /></Link> : null}
          </nav>
        )}
      </main>
    </div>
  );
}
