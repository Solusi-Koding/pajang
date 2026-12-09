import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight, CalendarDays, Check, ChevronDown, Clock, Copy, Mail, MapPin, MessageCircle, Plus, Quote, Search, ShoppingBag, Star, TicketPercent, X } from "lucide-react";
import { cx } from "~/components/ui";
import type { Block } from "~/lib/blocks";
import { discountPct, marketOf, safeUrl, socialUrl, spotifyEmbed, youtubeEmbed } from "~/lib/blocks";
import { CATALOG_SORTS, filterCatalog, normalizeQuery, type CatalogSort, type CategoryView } from "~/lib/catalog";
import { formatDate, priceLabel, rupiah } from "~/lib/format";
import { useCurtainPhase, useRevealScope, type CurtainPhase } from "~/lib/motion";
import type { ProductSettings, ProductType } from "~/lib/schema";
import { fontHref, mediaSrc, resolveTheme, themeVars, type ThemeConfig } from "~/lib/themes";
import { BRAND } from "~/lib/brand";

export type StoreView = {
  name: string;
  bio: string;
  avatarKey: string | null;
  theme: ThemeConfig;
  blocks: Block[];
  socials: Record<string, string>;
};

export type ProductView = {
  id: string;
  slug: string;
  type: ProductType;
  title: string;
  tagline: string;
  price: number;
  comparePrice: number | null;
  coverKey: string | null;
  settings: Pick<ProductSettings, "eventAt" | "location">;
  sale?: boolean;
  rating?: { avg: number; count: number };
  categoryIds?: string[];
  featured?: boolean;
  createdAt?: number;
  sold?: number;
  published?: boolean;
};

const DEFAULT_SITE_FONTS = new Set(["Plus Jakarta Sans", "Fraunces"]);

export function StoreFonts({ theme }: { theme: ThemeConfig }) {
  const r = resolveTheme(theme);
  if (DEFAULT_SITE_FONTS.has(r.heading) && DEFAULT_SITE_FONTS.has(r.body)) return null;
  return <link rel="stylesheet" href={fontHref(theme)} precedence="default" />;
}

const go = (target: string, raw: string | undefined, preview?: boolean) => (preview || !raw || !safeUrl(raw) ? undefined : `/go/${target}`);

function StoreLoader({
  phase,
  store,
  loaderBg,
}: {
  phase: CurtainPhase;
  store: StoreView;
  loaderBg: string;
}) {
  if (phase === "done") return null;
  return (
    <div
      aria-hidden="true"
      className={cx("p-loader", phase === "lifting" && "is-lifting")}
      style={{ background: loaderBg, color: "var(--s-text)", fontFamily: "var(--s-body)", "--loader-dur": "0.3s" } as CSSProperties}
    >
      <div className="p-loader__inner">
        <p className="s-heading max-w-[280px] truncate px-4 text-center text-xl font-semibold tracking-tight sm:text-2xl">
          {store.name}
        </p>
        <span className="p-loader__bar" style={{ width: 80 }}>
          <i style={{ background: "var(--s-accent)" }} />
        </span>
      </div>
    </div>
  );
}

export function StorePage({ store, products, categories = [], branding, preview, skipFonts, lazyImages, safeTop }: { store: StoreView; products: Record<string, ProductView>; categories?: CategoryView[]; branding: boolean; preview?: boolean; skipFonts?: boolean; lazyImages?: boolean; safeTop?: boolean }) {
  const socials = Object.entries(store.socials).filter(([, v]) => v);
  const t = store.theme;
  const layout = t.layout ?? "center";
  const motion = t.motion !== false;
  const liveMotion = motion && !preview;
  const blocks = store.blocks.filter((b) => !b.hidden);
  const shape = t.avatar ?? "circle";
  const avatarRadius = shape === "circle" ? "999px" : shape === "rounded" ? "28%" : "10px";
  const left = layout === "left";
  const rootRef = useRef<HTMLDivElement>(null);
  const loaderBg = "var(--s-bg)";
  const loaderKey = typeof window !== "undefined" ? `store:${window.location.host}${window.location.pathname}` : "store";
  const { phase: loaderPhase, ready: contentReady } = useCurtainPhase(liveMotion, 300, 520, loaderKey);
  useRevealScope(rootRef, liveMotion, contentReady, blocks.length);

  const avatar = shape === "hidden" ? null : (
    <div
      data-reveal={liveMotion ? "scale" : undefined}
      style={liveMotion ? ({ boxShadow: "var(--s-shadow)", borderRadius: avatarRadius, "--d": "0.04s" } as CSSProperties) : { boxShadow: "var(--s-shadow)", borderRadius: avatarRadius }}
      className={cx("shrink-0 overflow-hidden ring-4 ring-[var(--s-surface)]", layout === "banner" ? "size-28" : left ? "size-20" : "size-24")}
    >
      {store.avatarKey ? (
        <img
          src={mediaSrc(store.avatarKey)}
          alt={store.name}
          width={112}
          height={112}
          loading={lazyImages ? "lazy" : undefined}
          fetchPriority={!preview && !lazyImages ? "high" : undefined}
          decoding="async"
          className="size-full object-cover"
        />
      ) : (
        <div className="s-solid grid size-full place-items-center text-3xl font-bold s-heading">{store.name.slice(0, 1).toUpperCase()}</div>
      )}
    </div>
  );

  const socialRow = socials.length > 0 && (
    <div
      data-reveal={liveMotion ? "" : undefined}
      style={liveMotion ? ({ "--d": "0.14s" } as CSSProperties) : undefined}
      className={cx("mt-4 flex flex-wrap gap-2", !left && "justify-center")}
    >
      {socials.map(([k, v]) => (
        <a
          key={k}
          href={preview ? undefined : k === "email" ? socialUrl(k, v) : go(`s/${k}`, socialUrl(k, v))}
          target="_blank"
          rel="noreferrer"
          aria-label={k}
          className="s-card grid size-10 place-items-center !rounded-full transition hover:-translate-y-0.5 active:scale-95"
        >
          <SocialIcon name={k} />
        </a>
      ))}
    </div>
  );

  const NameTag = preview ? "p" : "h1";
  const BodyTag = preview ? "div" : "main";
  return (
    <div
      ref={rootRef}
      className="store-root min-h-full overflow-x-clip"
      data-card={t.card ?? "default"}
      data-preview={preview ? "true" : undefined}
      style={themeVars(t)}
    >
      {liveMotion && <StoreLoader phase={loaderPhase} store={store} loaderBg={loaderBg} />}
      {!skipFonts && <StoreFonts theme={t} />}
      {layout === "banner" && (
        <div className="mx-auto max-w-[760px] sm:px-5 sm:pt-5">
          <div
            data-reveal={liveMotion && t.coverKey ? "zoom" : undefined}
            className="h-40 w-full overflow-hidden sm:h-52 sm:rounded-[var(--s-radius)]"
            style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--s-accent) 70%, #fff), var(--s-accent))" }}
          >
            {t.coverKey && (
              <img
                src={mediaSrc(t.coverKey)}
                alt=""
                width={960}
                height={548}
                loading={lazyImages ? "lazy" : undefined}
                fetchPriority={!preview && !lazyImages ? "high" : undefined}
                decoding="async"
                className="size-full object-cover"
              />
            )}
          </div>
        </div>
      )}
      <BodyTag className={cx("mx-auto max-w-[560px] px-5 pb-16", layout === "banner" ? "pt-0" : safeTop ? "pt-16" : "pt-12")}>
        <header className={cx("flex", left ? "items-center gap-4 text-left" : "flex-col items-center text-center", layout === "banner" && "-mt-14 relative")}>
          {avatar}
          <div
            data-reveal={liveMotion ? "" : undefined}
            style={liveMotion ? ({ "--d": "0.09s" } as CSSProperties) : undefined}
            className={cx("min-w-0", left ? "flex-1" : "max-w-full")}
          >
            <NameTag className={cx("leading-tight font-semibold tracking-tight break-words", left ? "text-2xl" : "mt-4 text-[28px]")}>{store.name}</NameTag>
            {store.bio && <p className={cx("s-muted mt-2 text-[15px] leading-relaxed break-words whitespace-pre-line", !left && "mx-auto max-w-sm")}>{store.bio}</p>}
          </div>
        </header>
        {socialRow}

        <div className="mt-8 space-y-3">
          {blocks.map((b, i) => (
            <div
              key={b.id}
              data-reveal={liveMotion ? "" : undefined}
              className={preview && motion ? "animate-rise" : undefined}
              style={
                liveMotion
                  ? i < 3
                    ? ({ "--d": `${0.16 + i * 0.05}s` } as CSSProperties)
                    : undefined
                  : preview && motion
                    ? { animationDelay: `${Math.min(i, 12) * 45}ms` }
                    : undefined
              }
            >
              <BlockView block={b} products={products} categories={categories} preview={preview} lazyImages={lazyImages} liveMotion={liveMotion} />
            </div>
          ))}
          {blocks.length === 0 && (
            <p className="s-muted py-10 text-center text-sm">{preview ? "Tambahkan blok dari panel kiri." : "Toko ini sedang disiapkan."}</p>
          )}
        </div>

        {branding && (
          preview ? (
            <>
              {branding && (
                <a
                  data-reveal={liveMotion ? "fade" : undefined}
                  href={BRAND.url}
                  target="_blank"
                  rel="noreferrer"
                  className="s-muted mx-auto mt-12 flex w-fit items-center gap-1.5 text-xs font-medium opacity-80 hover:opacity-100"
                >
                  Dibuat dengan <b>{BRAND.name}</b>
                </a>
              )}
            </>
          ) : (
            <footer>
              {branding && (
                <a
                  data-reveal={liveMotion ? "fade" : undefined}
                  href={BRAND.url}
                  target="_blank"
                  rel="noreferrer"
                  className="s-muted mx-auto mt-12 flex w-fit items-center gap-1.5 text-xs font-medium opacity-80 hover:opacity-100"
                >
                  Dibuat dengan <b>{BRAND.name}</b>
                </a>
              )}
            </footer>
          )
        )}
      </BodyTag>
    </div>
  );
}

function BlockView({ block: b, products, categories, preview, lazyImages, liveMotion }: { block: Block; products: Record<string, ProductView>; categories: CategoryView[]; preview?: boolean; lazyImages?: boolean; liveMotion?: boolean }) {
  const H2 = preview ? "p" : "h2";
  const H3 = preview ? "p" : "h3";
  switch (b.type) {
    case "heading":
      return <H2 className="pt-4 pb-1 text-center text-lg font-semibold break-words">{b.text}</H2>;
    case "text":
      return <p className="s-muted text-center text-[15px] leading-relaxed break-words whitespace-pre-line">{b.text}</p>;
    case "video": {
      const yt = youtubeEmbed(b.url);
      const sp = yt ? null : spotifyEmbed(b.url);
      if (!yt && !sp) return null;
      return (
        <div className="s-card overflow-hidden !p-0">
          {b.title && <p className="truncate border-b border-[var(--s-border)] px-4 py-2.5 text-sm font-semibold">{b.title}</p>}
          {yt ? (
            <iframe src={yt} title={b.title || "Video"} className="aspect-video w-full" allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />
          ) : (
            <iframe src={sp!} title={b.title || "Spotify"} className="h-[152px] w-full" allow="encrypted-media" loading="lazy" />
          )}
        </div>
      );
    }
    case "link": {
      return (
        <a
          href={go(`b/${b.id}`, b.url, preview)}
          target="_blank"
          rel="noreferrer"
          className={cx("s-card group flex min-h-14 items-center gap-3 px-4 py-3 transition hover:-translate-y-0.5", b.highlight && "s-highlight")}
        >
          {b.thumbKey ? (
            <img src={mediaSrc(b.thumbKey)} alt="" loading="lazy" decoding="async" className="size-10 shrink-0 object-cover" style={{ borderRadius: "calc(var(--s-radius) * .5)" }} />
          ) : (
            <span className="w-7 shrink-0 text-center text-xl">{b.emoji}</span>
          )}
          <span className="min-w-0 flex-1 text-center">
            <span className="block truncate font-semibold">{b.title}</span>
            {b.subtitle && <span className="s-muted mt-0.5 block truncate text-xs font-normal">{b.subtitle}</span>}
          </span>
          <ArrowUpRight className="size-4 shrink-0 opacity-40 transition group-hover:opacity-100" />
        </a>
      );
    }
    case "image": {
      const href = go(`b/${b.id}`, b.url, preview);
      const img = (
        <div data-reveal={liveMotion ? "zoom" : undefined} className="overflow-hidden">
          <span className="reveal-zoom-media block">
            <img
              src={mediaSrc(b.key)}
              alt={b.alt ?? ""}
              loading="lazy"
              decoding="async"
              className={cx("w-full object-cover transition duration-500 group-hover:scale-[1.03]", b.ratio === "square" ? "aspect-square" : b.ratio === "wide" ? "aspect-[16/9]" : "")}
            />
          </span>
        </div>
      );
      return (
        <div className="s-card group overflow-hidden !p-0">
          {href ? <a href={href} target="_blank" rel="noreferrer">{img}</a> : img}
        </div>
      );
    }
    case "gallery":
      if (b.keys.length === 0) return null;
      return <GalleryBlock keys={b.keys} cols={b.cols} preview={preview} />;
    case "divider":
      if (b.style === "space") return <div className="h-6" />;
      if (b.style === "dots") return <p className="s-muted py-2 text-center tracking-[.6em]">• • •</p>;
      return <hr className="my-3 border-0 border-t" style={{ borderColor: "var(--s-border)" }} />;
    case "faq":
      if (b.items.length === 0) return null;
      return (
        <section className="pt-2">
          {b.title && <H2 className="mb-3 text-center text-lg font-semibold">{b.title}</H2>}
          <div className="s-card divide-y divide-[var(--s-border)] overflow-hidden !p-0">
            {b.items.map((it, i) => (
              <details key={i} className="s-faq group">
                <summary className="flex items-center gap-3 px-4 py-3.5 font-semibold">
                  <span className="min-w-0 flex-1 break-words">{it.q}</span>
                  <Plus className="s-faq-icon size-4 shrink-0 opacity-60 transition" />
                </summary>
                <p className="s-muted px-4 pb-4 text-sm leading-relaxed break-words whitespace-pre-line">{it.a}</p>
              </details>
            ))}
          </div>
        </section>
      );
    case "testimonial":
      if (b.items.length === 0) return null;
      return (
        <div className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
          {b.items.map((it, i) => (
            <figure key={i} className={cx("s-card shrink-0 snap-center p-5", b.items.length === 1 ? "w-full" : "w-[85%]")}>
              <div className="flex items-center justify-between gap-2">
                <Quote className="size-5 opacity-40" style={{ color: "var(--s-accent)" }} />
                {it.rating && it.rating > 0 && (
                  <span className="flex items-center gap-0.5" aria-label={`${it.rating} dari 5 bintang`}>
                    {Array.from({ length: it.rating }).map((_, idx) => (
                      <Star key={idx} className="size-3.5 fill-current" style={{ color: "var(--s-accent)" }} />
                    ))}
                  </span>
                )}
              </div>
              <blockquote className="mt-2 text-[15px] leading-relaxed break-words">{it.text}</blockquote>
              <figcaption className="mt-3 flex items-center gap-2.5 text-sm">
                <span className="s-solid grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold">{it.name.slice(0, 1).toUpperCase()}</span>
                <span className="min-w-0">
                  <b className="block truncate leading-tight">{it.name}</b>
                  {it.role && <span className="s-muted block truncate text-xs">{it.role}</span>}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      );
    case "callout": {
      const url = b.url ? safeUrl(b.url) : null;
      const href = go(`b/${b.id}`, b.url, preview);
      return (
        <div
          className="s-card p-5"
          style={{
            borderColor: "color-mix(in srgb, var(--s-accent) 40%, var(--s-border))",
            background: "color-mix(in srgb, var(--s-accent) 9%, var(--s-surface))",
          }}
        >
          {b.badge && (
            <span className="s-solid inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold">
              {b.badge}
            </span>
          )}
          <H3 className={cx("text-base leading-snug font-semibold break-words", b.badge && "mt-2")}>{b.title}</H3>
          {b.text && <p className="s-muted mt-1 text-sm leading-relaxed break-words whitespace-pre-line">{b.text}</p>}
          {url && (
            <a href={href} target="_blank" rel="noreferrer" className="s-btn mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold">
              {b.label || "Selengkapnya"} <ArrowUpRight className="size-3.5" />
            </a>
          )}
        </div>
      );
    }
    case "stats": {
      const items = b.items.filter((it) => it.value || it.label);
      if (items.length === 0) return null;
      return (
        <div className={cx("grid gap-2.5", items.length === 2 ? "grid-cols-2" : items.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
          {items.map((it, i) => (
            <div key={i} className="s-card min-w-0 px-3 py-3.5 text-center">
              <p className="s-heading text-xl font-bold tracking-tight break-words tabular-nums" style={{ color: "var(--s-accent)" }}>{it.value}</p>
              <p className="s-muted mt-0.5 text-xs break-words">{it.label}</p>
            </div>
          ))}
        </div>
      );
    }
    case "pricelist": {
      if (b.items.length === 0) return null;
      return (
        <section className="pt-2">
          {b.title && <H2 className="mb-3 text-center text-lg font-semibold">{b.title}</H2>}
          <div className="s-card divide-y divide-[var(--s-border)] overflow-hidden !p-0">
            {b.items.map((it) => {
              const href = go(`b/${b.id}/${it.id}`, it.url, preview);
              const content = (
                <div className="flex items-start justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold leading-snug break-words">{it.name}</span>
                      {it.badge && (
                        <span className="s-solid rounded-full px-2 py-0.5 text-[10px] font-bold">{it.badge}</span>
                      )}
                    </div>
                    {it.desc && <p className="s-muted mt-0.5 text-xs leading-relaxed break-words">{it.desc}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-right">
                    <span className="font-bold whitespace-nowrap tabular-nums" style={{ color: "var(--s-accent)" }}>{it.price}</span>
                    {href && <ArrowUpRight className="size-4 opacity-50" />}
                  </div>
                </div>
              );
              return href ? (
                <a key={it.id} href={href} target="_blank" rel="noreferrer" className="block transition hover:bg-black/[.02]">
                  {content}
                </a>
              ) : (
                <div key={it.id}>{content}</div>
              );
            })}
          </div>
        </section>
      );
    }
    case "voucher":
      return <VoucherBlock block={b} />;
    case "location": {
      const href = go(`b/${b.id}`, b.mapUrl, preview);
      return (
        <div className="s-card space-y-2.5 p-5">
          <div className="flex items-start gap-3">
            <span className="s-solid grid size-9 shrink-0 place-items-center rounded-xl"><MapPin className="size-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug break-words">{b.name}</p>
              {b.address && <p className="s-muted mt-0.5 text-sm leading-relaxed break-words whitespace-pre-line">{b.address}</p>}
            </div>
          </div>
          {b.hours && (
            <p className="s-muted flex items-center gap-2 pl-12 text-xs font-medium break-words">
              <Clock className="size-3.5 shrink-0" /> {b.hours}
            </p>
          )}
          {href && (
            <div className="pt-1 pl-12">
              <a href={href} target="_blank" rel="noreferrer" className="s-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold">
                Buka di Google Maps <ArrowUpRight className="size-3.5" />
              </a>
            </div>
          )}
        </div>
      );
    }
    case "steps": {
      if (b.items.length === 0) return null;
      return (
        <section className="pt-2">
          {b.title && <H2 className="mb-3 text-center text-lg font-semibold">{b.title}</H2>}
          <div className="s-card p-5">
            <ol className="space-y-4">
              {b.items.map((it, i) => (
                <li key={i} className="flex items-start gap-3.5">
                  <span className="s-solid grid min-w-8 shrink-0 place-items-center rounded-full px-2 py-1 text-xs font-bold tabular-nums">
                    {it.step || i + 1}
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="font-semibold leading-snug break-words">{it.title}</p>
                    {it.desc && <p className="s-muted mt-0.5 text-sm leading-relaxed break-words">{it.desc}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      );
    }
    case "countdown":
      return <Countdown block={b} preview={preview} />;
    case "affiliate":
      return <AffiliateBlock block={b} preview={preview} />;
    case "product":
      return <ProductBlock block={b} products={products} preview={preview} lazyImages={lazyImages} liveMotion={liveMotion} />;
    case "catalog":
      return <CatalogBlock block={b} products={products} categories={categories} preview={preview} lazyImages={lazyImages} />;
  }
}

export function catalogHref(f: { q?: string; category?: string; type?: string; sort?: string }) {
  const sp = new URLSearchParams();
  if (f.q) sp.set("q", f.q);
  if (f.category) sp.set("kategori", f.category);
  if (f.type) sp.set("jenis", f.type);
  if (f.sort && f.sort !== "featured") sp.set("urut", f.sort);
  const qs = sp.toString();
  return `/katalog${qs ? `?${qs}` : ""}`;
}

function CatalogBlock({ block: b, products, categories, preview, lazyImages }: { block: Extract<Block, { type: "catalog" }>; products: Record<string, ProductView>; categories: CategoryView[]; preview?: boolean; lazyImages?: boolean }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | undefined>(undefined);
  const [sort, setSort] = useState<CatalogSort>(b.sort);
  useEffect(() => setSort(b.sort), [b.sort]);
  const H2 = preview ? "p" : "h2";

  const pool = useMemo(
    () => Object.values(products).filter((p) => p.published !== false && (!b.categoryId || p.categoryIds?.includes(b.categoryId)) && (!b.productType || p.type === b.productType)),
    [products, b.categoryId, b.productType],
  );
  const chips = useMemo(
    () => (b.chips && !b.categoryId ? categories.filter((c) => pool.some((p) => p.categoryIds?.includes(c.id))) : []),
    [b.chips, b.categoryId, categories, pool],
  );
  const results = useMemo(() => filterCatalog(pool, { q, categoryId: cat, sort }, categories), [pool, q, cat, sort, categories]);
  const [pages, setPages] = useState(1);
  useEffect(() => setPages(1), [q, cat, sort, b.limit]);
  const shown = results.slice(0, b.limit * pages);
  const left = results.length - shown.length;

  const logged = useRef("");
  useEffect(() => {
    const norm = normalizeQuery(q);
    if (preview || norm.length < 2 || norm === logged.current) return;
    const t = setTimeout(() => {
      logged.current = norm;
      navigator.sendBeacon?.("/api/cari", new Blob([JSON.stringify({ q: norm, n: results.length })], { type: "application/json" }));
    }, 1200);
    return () => clearTimeout(t);
  }, [q, results.length, preview]);

  if (pool.length === 0) {
    return preview ? <p className="s-card s-muted p-4 text-center text-sm">Katalog kosong. Tayangkan produk{b.categoryId ? " di kategori ini" : ""} supaya muncul di sini.</p> : null;
  }

  const categorySlug = categories.find((c) => c.id === (cat ?? b.categoryId))?.slug;
  const moreHref = preview ? undefined : catalogHref({ q, category: categorySlug, type: b.productType, sort });

  return (
    <section className="pt-2">
      {b.title && <H2 className="mb-3 text-center text-lg font-semibold break-words">{b.title}</H2>}
      {b.search && (
        <div className="mb-3 flex gap-2">
          <label className="s-card flex min-w-0 flex-1 items-center gap-2 !rounded-full px-4 py-2.5">
            <Search className="size-4 shrink-0 opacity-50" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Cari di ${pool.length} produk…`}
              aria-label="Cari produk"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:opacity-60 [&::-webkit-search-cancel-button]:appearance-none"
              style={{ color: "var(--s-text)" }}
            />
            {q && (
              <button type="button" onClick={() => setQ("")} aria-label="Hapus pencarian" className="shrink-0 opacity-50 hover:opacity-100">
                <X className="size-4" />
              </button>
            )}
          </label>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as CatalogSort)}
            aria-label="Urutkan produk"
            className="s-card shrink-0 !rounded-full bg-transparent px-3 text-sm font-semibold outline-none"
            style={{ color: "var(--s-text)" }}
          >
            {CATALOG_SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      )}
      {chips.length > 0 && (
        <div className="-mx-5 mb-3 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
          {[{ id: undefined, name: "Semua" } as { id?: string; name: string }, ...chips].map((c) => {
            const on = cat === c.id;
            return (
              <button
                key={c.id ?? "all"}
                type="button"
                aria-pressed={on}
                onClick={() => setCat(c.id)}
                className={cx("shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition", on ? "s-btn" : "s-card")}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="s-card s-muted p-5 text-center text-sm break-words">Tidak ada produk yang cocok{q ? <> dengan “{q}”</> : null}.</p>
      ) : (
        <ProductGrid items={shown} layout={b.layout} products={products} preview={preview} lazyImages={lazyImages} />
      )}
      {left > 0 && (
        <>
          <button
            type="button"
            onClick={() => setPages((n) => n + 1)}
            className="s-card mt-3 flex w-full items-center justify-center gap-1.5 px-4 py-3 text-sm font-semibold transition hover:-translate-y-0.5"
          >
            Tampilkan lagi ({left}) <ChevronDown className="size-4" />
          </button>
          <a href={moreHref} className="s-muted mt-2 flex items-center justify-center gap-1 text-xs font-semibold hover:underline">
            Buka katalog lengkap <ArrowUpRight className="size-3.5" />
          </a>
        </>
      )}
    </section>
  );
}

export function ProductGrid({ items, layout, products, preview, lazyImages }: { items: ProductView[]; layout: "grid" | "list"; products: Record<string, ProductView>; preview?: boolean; lazyImages?: boolean }) {
  if (layout === "list") {
    return (
      <div className="space-y-3">
        {items.map((p) => <ProductBlock key={p.id} block={{ id: p.id, type: "product", productId: p.id, style: "card" }} products={products} preview={preview} lazyImages />)}
      </div>
    );
  }
  const H3 = preview ? "p" : "h3";
  return (
    <div className="grid grid-cols-2 gap-3">
      {items.map((p) => {
        const off = p.comparePrice && p.comparePrice > p.price ? Math.round((1 - p.price / p.comparePrice) * 100) : 0;
        return (
          <a key={p.id} href={preview ? undefined : `/p/${p.slug}`} className="s-card group flex min-w-0 flex-col overflow-hidden !p-0 transition hover:-translate-y-0.5">
            <div className="relative aspect-square w-full overflow-hidden" style={{ background: "var(--s-border)" }}>
              {p.coverKey ? (
                <img src={mediaSrc(p.coverKey)} alt={p.title} width={400} height={400} loading={lazyImages ? "lazy" : undefined} decoding="async" className="size-full object-cover transition duration-500 group-hover:scale-[1.04]" />
              ) : (
                <CoverFallback title={p.title} />
              )}
              {p.sale ? (
                <span className="s-btn absolute top-2 left-2 px-2 py-0.5 text-[11px] font-bold">Flash sale</span>
              ) : off > 0 ? (
                <span className="s-btn absolute top-2 left-2 px-2 py-0.5 text-[11px] font-bold">-{off}%</span>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col p-3">
              <H3 className="line-clamp-2 text-sm leading-snug font-semibold break-words">{p.title}</H3>
              {p.rating && (
                <span className="s-muted mt-1 inline-flex items-center gap-1 text-[11px]"><Star className="size-3" style={{ color: "#f59e0b", fill: "#f59e0b" }} />{p.rating.avg.toFixed(1).replace(".", ",")} ({p.rating.count})</span>
              )}
              <p className="mt-auto pt-2 text-[15px] font-bold">
                {p.type === "donation" ? `Mulai ${rupiah(p.price)}` : priceLabel(p.price)}
              </p>
              {p.comparePrice && p.comparePrice > p.price ? <p className="s-muted text-xs line-through">{rupiah(p.comparePrice)}</p> : null}
            </div>
          </a>
        );
      })}
    </div>
  );
}

function GalleryBlock({ keys, cols, preview }: { keys: string[]; cols?: 2 | 3; preview?: boolean }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  useEffect(() => {
    if (!openKey) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenKey(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openKey]);

  return (
    <>
      <div className={cx("grid gap-2", cols === 2 ? "grid-cols-2" : "grid-cols-3")}>
        {keys.map((k) => {
          const img = <img src={mediaSrc(k)} alt="" loading="lazy" decoding="async" className="size-full object-cover transition duration-500 hover:scale-105" />;
          return preview ? (
            <div key={k} className="aspect-square overflow-hidden" style={{ borderRadius: "calc(var(--s-radius) * .7)", background: "var(--s-border)" }}>
              {img}
            </div>
          ) : (
            <button
              key={k}
              type="button"
              onClick={() => setOpenKey(k)}
              aria-label="Lihat foto lebih besar"
              className="aspect-square overflow-hidden text-left"
              style={{ borderRadius: "calc(var(--s-radius) * .7)", background: "var(--s-border)" }}
            >
              {img}
            </button>
          );
        })}
      </div>
      {openKey && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau foto"
          onClick={() => setOpenKey(null)}
          className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setOpenKey(null)}
            aria-label="Tutup foto"
            className="absolute top-4 right-4 grid size-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="size-5" />
          </button>
          <img
            src={mediaSrc(openKey)}
            alt=""
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] max-w-full rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  );
}

function VoucherBlock({ block: b }: { block: Extract<Block, { type: "voucher" }> }) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className="s-card p-4"
      style={{
        borderStyle: "dashed",
        borderWidth: "1.5px",
        borderColor: "color-mix(in srgb, var(--s-accent) 55%, var(--s-border))",
      }}
    >
      <div className="flex items-center gap-3">
        <span className="s-solid grid size-9 shrink-0 place-items-center rounded-xl">
          <TicketPercent className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{b.title}</p>
          {b.desc && <p className="s-muted truncate text-xs">{b.desc}</p>}
        </div>
      </div>
      {b.code && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-[calc(var(--s-radius)*0.55)] px-3 py-2" style={{ background: "color-mix(in srgb, var(--s-accent) 10%, transparent)" }}>
          <span className="min-w-0 flex-1">
            <code className="block font-mono text-sm font-bold tracking-wider uppercase break-all">{b.code}</code>
            <span className="s-muted block text-[11px]">Otomatis terpasang di checkout</span>
          </span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(b.code);
              try {
                sessionStorage.setItem("pj_promo", b.code.toUpperCase());
              } catch {}
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="s-btn inline-flex shrink-0 items-center gap-1 px-3 py-1.5 text-xs font-semibold"
          >
            {copied ? <><Check className="size-3.5" /> Tersalin</> : <><Copy className="size-3.5" /> Salin</>}
          </button>
        </div>
      )}
    </div>
  );
}

function Countdown({ block: b, preview }: { block: Extract<Block, { type: "countdown" }>; preview?: boolean }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!b.to) return null;
  const end = new Date(b.to + ":00+07:00").getTime();
  const left = now == null ? null : Math.max(0, end - now);
  const parts = left == null ? ["--", "--", "--", "--"] : [86400_000, 3600_000, 60_000, 1000].map((u, i, arr) => String(Math.floor((i === 0 ? left : left % arr[i - 1]) / u)).padStart(2, "0"));
  const url = b.url ? safeUrl(b.url) : null;
  const href = go(`b/${b.id}`, b.url, preview);
  return (
    <div className="s-card p-5 text-center">
      {b.title && <p className="font-semibold">{b.title}</p>}
      {left === 0 ? (
        <p className="s-muted mt-2 text-sm">Sudah dimulai!</p>
      ) : (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {parts.map((v, i) => (
            <div key={i} className="min-w-0 rounded-[calc(var(--s-radius)*.6)] py-2" style={{ background: "color-mix(in srgb, var(--s-accent) 12%, transparent)" }}>
              <span className="block text-xl font-bold tabular-nums s-heading sm:text-2xl">{v}</span>
              <span className="s-muted text-[11px]">{["hari", "jam", "menit", "detik"][i]}</span>
            </div>
          ))}
        </div>
      )}
      {url && (
        <a href={href} target="_blank" rel="noreferrer" className="s-btn mt-4 inline-flex px-5 py-2.5 text-sm font-semibold">
          {b.label || "Daftar sekarang"}
        </a>
      )}
    </div>
  );
}

function AffiliateBlock({ block: b, preview }: { block: Extract<Block, { type: "affiliate" }>; preview?: boolean }) {
  const items = b.items.filter((it) => it.title || it.imageKey);
  if (items.length === 0) return null;
  const grid = b.layout !== "list";
  const scroll = b.layout === "scroll";
  const H2 = preview ? "p" : "h2";
  const H3 = preview ? "p" : "h3";
  return (
    <section className="pt-2">
      {b.title && <H2 className="mb-3 text-center text-lg font-semibold">{b.title}</H2>}
      <div className={scroll ? "-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]" : grid ? "grid grid-cols-2 gap-3" : "space-y-3"}>
        {items.map((it) => {
          const m = marketOf(it.url);
          const off = discountPct(it.price, it.comparePrice);
          const tag = it.badge || (off ? `-${off}%` : "");
          const href = go(`b/${b.id}/${it.id}`, it.url, preview);
          const photo = (
            <div className={cx("relative shrink-0 overflow-hidden", grid ? "aspect-square w-full" : "size-20")} style={grid ? { background: "var(--s-border)" } : { borderRadius: "calc(var(--s-radius) * .7)", background: "var(--s-border)" }}>
              {it.imageKey ? <img src={mediaSrc(it.imageKey)} alt={it.title || "Produk affiliate"} width={grid ? 600 : 80} height={grid ? 600 : 80} loading="lazy" decoding="async" className="size-full object-cover transition duration-500 group-hover:scale-[1.04]" /> : <CoverFallback title={it.title || "?"} />}
              {tag && grid && <span className="s-btn absolute top-2 left-2 px-2 py-0.5 text-[11px] font-bold">{tag}</span>}
            </div>
          );
          const where = (
            <span className="s-muted flex items-center gap-1.5 text-[11px] font-semibold">
              <span className="size-2 shrink-0 rounded-full" style={{ background: m?.color ?? "var(--s-accent)" }} />
              {m?.label ?? "Toko online"}
            </span>
          );
          const price = it.price ? (
            <p className="text-[15px] font-bold">
              {rupiah(it.price)}
              {off > 0 && <span className="s-muted ml-1.5 text-xs font-normal line-through">{rupiah(it.comparePrice!)}</span>}
            </p>
          ) : null;
          if (!grid) {
            return (
              <a key={it.id} href={href} target="_blank" rel="noreferrer sponsored" className="s-card group flex items-center gap-4 p-3 transition hover:-translate-y-0.5">
                {photo}
                <div className="min-w-0 flex-1">
                  {where}
                  <H3 className="mt-0.5 line-clamp-2 leading-snug font-semibold break-words">{it.title}</H3>
                  <div className="mt-1 flex flex-wrap items-center gap-2">{price}{tag && <span className="s-btn px-1.5 py-0.5 text-[10px] font-bold">{tag}</span>}</div>
                </div>
                <ShoppingBag className="mr-1 size-5 shrink-0 opacity-40 transition group-hover:opacity-100" />
              </a>
            );
          }
          return (
            <a key={it.id} href={href} target="_blank" rel="noreferrer sponsored" className={cx("s-card group flex min-w-0 flex-col overflow-hidden !p-0 transition hover:-translate-y-0.5", scroll && "w-[40%] shrink-0 snap-start")}>
              {photo}
              <div className="flex min-w-0 flex-1 flex-col p-3">
                {where}
                <H3 className="mt-1 line-clamp-2 text-sm leading-snug font-semibold break-words">{it.title}</H3>
                <div className="mt-auto pt-2">{price}</div>
                <span className="s-btn mt-2 py-2 text-center text-xs font-semibold">{m ? `Beli di ${m.label}` : "Lihat produk"}</span>
              </div>
            </a>
          );
        })}
      </div>
    </section>
  );
}

function ProductBlock({ block: b, products, preview, lazyImages, liveMotion }: { block: Extract<Block, { type: "product" }>; products: Record<string, ProductView>; preview?: boolean; lazyImages?: boolean; liveMotion?: boolean }) {
  const p = products[b.productId];
  if (!p) return null;
  const H3 = preview ? "p" : "h3";
  const href = preview ? undefined : `/p/${p.slug}`;
  const price = p.type === "donation" ? `Mulai ${rupiah(p.price)}` : priceLabel(p.price);
  const strike = p.comparePrice && p.comparePrice > p.price ? <span className="s-muted ml-2 text-sm font-normal line-through">{rupiah(p.comparePrice)}</span> : null;
  const event = p.type === "event" && p.settings.eventAt ? (
    <span className="s-muted mt-1 flex items-center gap-1 text-xs"><CalendarDays className="size-3.5" />{formatDate(p.settings.eventAt + ":00+07:00", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
  ) : p.rating || p.sale ? (
    <span className="mt-1 flex items-center gap-2 text-xs">
      {p.sale && <span className="rounded-full px-1.5 py-0.5 font-bold" style={{ background: "var(--s-accent)", color: "var(--s-accent-text)" }}>Flash sale</span>}
      {p.rating && <span className="s-muted inline-flex items-center gap-1"><Star className="size-3.5" style={{ color: "#f59e0b", fill: "#f59e0b" }} />{p.rating.avg.toFixed(1).replace(".", ",")} ({p.rating.count})</span>}
    </span>
  ) : null;

  if (b.style === "featured") {
    return (
      <a href={href} className="s-card group block overflow-hidden !p-0 transition hover:-translate-y-0.5 active:scale-[0.99]">
        <div className="aspect-[16/10] overflow-hidden" style={{ background: "var(--s-border)" }}>
          {p.coverKey ? (
            <div data-reveal={liveMotion ? "zoom" : undefined} className="size-full overflow-hidden">
              <span className="reveal-zoom-media block size-full">
                <img src={mediaSrc(p.coverKey)} alt={p.title} width={960} height={600} loading={lazyImages ? "lazy" : undefined} fetchPriority={!preview && !lazyImages ? "high" : undefined} decoding="async" className="size-full object-cover transition duration-500 group-hover:scale-[1.03]" />
              </span>
            </div>
          ) : (
            <CoverFallback title={p.title} large />
          )}
        </div>
        <div className="p-5">
          <H3 className="text-xl leading-snug font-semibold break-words">{p.title}</H3>
          {p.tagline && <p className="s-muted mt-1 text-sm break-words">{p.tagline}</p>}
          {event}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-lg font-bold">{price}{strike}</p>
            <span className="s-btn shrink-0 px-5 py-2.5 text-sm font-semibold">{p.type === "donation" ? "Dukung" : "Beli"}</span>
          </div>
        </div>
      </a>
    );
  }
  if (b.style === "compact") {
    return (
      <a href={href} className="s-btn flex min-h-14 items-center justify-between gap-3 px-5 py-3 font-semibold">
        <span className="min-w-0 truncate">{p.title}</span>
        <span className="shrink-0 opacity-80">{price}</span>
      </a>
    );
  }
  return (
    <a href={href} className="s-card group flex items-center gap-4 p-3 transition hover:-translate-y-0.5">
      <div className="size-20 shrink-0 overflow-hidden" style={{ borderRadius: "calc(var(--s-radius) * .7)", background: "var(--s-border)" }}>
        {p.coverKey ? <img src={mediaSrc(p.coverKey)} alt={p.title} width={80} height={80} loading={lazyImages ? "lazy" : undefined} decoding="async" className="size-full object-cover" /> : <CoverFallback title={p.title} />}
      </div>
      <div className="min-w-0 flex-1">
        <H3 className="leading-snug font-semibold break-words">{p.title}</H3>
        {p.tagline && <p className="s-muted mt-0.5 line-clamp-1 text-[13px]">{p.tagline}</p>}
        {event}
        <p className="mt-1.5 text-[15px] font-bold">{price}{strike}</p>
      </div>
      <ArrowUpRight className="mr-1 size-5 shrink-0 opacity-40 transition group-hover:opacity-100" />
    </a>
  );
}

function CoverFallback({ title, large }: { title: string; large?: boolean }) {
  return (
    <div
      className={`s-heading grid size-full place-items-center font-semibold ${large ? "text-6xl" : "text-3xl"}`}
      style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--s-accent) 22%, var(--s-surface)), color-mix(in srgb, var(--s-accent) 6%, var(--s-surface)))", color: "var(--s-accent)" }}
    >
      {title.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function SocialIcon({ name, className = "size-[18px]" }: { name: string; className?: string }) {
  const common = { className, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, viewBox: "0 0 24 24", "aria-hidden": true };
  switch (name) {
    case "instagram":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r=".6" fill="currentColor" />
        </svg>
      );
    case "tiktok":
      return (
        <svg {...common}>
          <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" />
          <path d="M14 3c.4 2.6 2.2 4.4 5 4.6" />
        </svg>
      );
    case "youtube":
      return (
        <svg {...common}>
          <rect x="2.5" y="5" width="19" height="14" rx="4" />
          <path d="m10 9.5 4.5 2.5-4.5 2.5z" fill="currentColor" />
        </svg>
      );
    case "x":
      return (
        <svg {...common}>
          <path d="M4 4l16 16M20 4 4 20" />
        </svg>
      );
    case "whatsapp":
      return <MessageCircle className={className} />;
    case "email":
      return <Mail className={className} />;
    default:
      return <ArrowUpRight className={className} />;
  }
}
