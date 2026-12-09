import { and, count, desc, eq, inArray } from "drizzle-orm";
import { Link, redirect, useSearchParams } from "react-router";
import { ArrowRight, AtSign, Check, Eye, Image as ImageIcon, Link2, MousePointerClick, Package, Palette, PartyPopper, QrCode, Receipt, Share2, ShoppingBag, Timer, TrendingUp, Wallet } from "lucide-react";
import { BarChart } from "~/components/BarChart";
import { Badge, Card, CardHeader, cx, LinkButton, statusTone } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { linkTargets, type LinkTarget } from "~/lib/blocks";
import { getDb } from "~/lib/db.server";
import { rupiah, STATUS_LABEL, timeAgo } from "~/lib/format";
import { appUrl } from "~/lib/host.server";
import { orders, products } from "~/lib/schema";
import { storeAnalytics } from "~/lib/stats.server";
import type { Route } from "./+types/dash.home";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Beranda · ${BRAND.name}` }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  if (store.setupStep < 99) throw redirect("/siapkan");
  const db = getDb(env);
  const [analytics, recent, prodList, [{ n: productCount }]] = await Promise.all([
    storeAnalytics(env, store.id, 30),
    db
      .select()
      .from(orders)
      .where(and(eq(orders.storeId, store.id), inArray(orders.status, ["review", "pending", "paid"])))
      .orderBy(desc(orders.createdAt))
      .limit(6),
    db.select({ id: products.id, title: products.title }).from(products).where(eq(products.storeId, store.id)),
    db.select({ n: count() }).from(products).where(and(eq(products.storeId, store.id), eq(products.published, true))),
  ]);
  const totals = analytics.series.reduce(
    (a, s) => ({ revenue: a.revenue + s.revenue, orders: a.orders + s.orders, views: a.views + s.views, clicks: a.clicks + s.clicks }),
    { revenue: 0, orders: 0, views: 0, clicks: 0 },
  );
  const links = linkTargets(store.blocks.filter((b) => !b.hidden), store.socials)
    .map((t) => ({ target: t.target, label: t.label, kind: t.kind, clicks: analytics.perTarget[t.target] ?? 0 }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 8);
  const top = prodList
    .map((p) => ({ ...p, ...(analytics.perProduct[p.id] ?? { views: 0, revenue: 0, orders: 0 }) }))
    .sort((a, b) => b.revenue - a.revenue || b.views - a.views)
    .slice(0, 5);

  return {
    storeName: store.name,
    url: appUrl(env),
    checklist: {
      qris: Boolean(store.qrisPayload),
      product: productCount > 0,
      design: Boolean(store.bio || store.avatarKey),
      sold: totals.orders > 0,
    },
    series: analytics.series,
    totals,
    recent,
    top,
    links,
  };
}

export default function DashHome({ loaderData }: Route.ComponentProps) {
  const { checklist, totals, series, recent, top, url, links } = loaderData;
  const [params] = useSearchParams();
  const steps = [
    { done: checklist.qris, title: "Hubungkan QRIS kamu", desc: "Upload foto QRIS, uang langsung masuk ke rekeningmu.", to: "/dasbor/pembayaran", icon: QrCode },
    { done: checklist.product, title: "Tambah produk pertama", desc: "File, kelas, tiket, jasa, atau barang fisik.", to: "/dasbor/produk/baru", icon: Package },
    { done: checklist.design, title: "Percantik halaman toko", desc: "Foto profil, bio, tema, dan urutan blok.", to: "/dasbor/tampilan", icon: Palette },
    { done: checklist.sold, title: "Bagikan link tokomu", desc: "Taruh di bio Instagram, TikTok, atau WhatsApp.", to: url, icon: Share2, external: true },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const conv = totals.views ? ((totals.orders / totals.views) * 100).toFixed(1).replace(".", ",") : "0";
  const hour = Number(new Intl.DateTimeFormat("en", { hour: "numeric", hour12: false, timeZone: "Asia/Jakarta" }).format(new Date()));
  const greet = hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : hour < 19 ? "Selamat sore" : "Selamat malam";

  return (
    <div className="space-y-6 animate-rise">
      <div>
        <p className="text-sm font-medium text-muted">{greet} 👋</p>
        <h1 className="text-2xl font-bold tracking-tight">{loaderData.storeName}</h1>
      </div>

      {params.get("welcome") && (
        <div className="flex items-center gap-3 rounded-2xl bg-ink p-4 text-white">
          <PartyPopper className="size-6 shrink-0 text-brand" />
          <p className="text-sm"><b>Tokomu sudah jadi!</b> Selesaikan langkah di bawah supaya siap menerima pembayaran.</p>
        </div>
      )}

      {doneCount < steps.length && (
        <Card>
          <CardHeader
            title="Siapkan tokomu"
            desc={`${doneCount} dari ${steps.length} langkah selesai`}
            action={
              <div className="mt-1 h-2 w-28 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
              </div>
            }
          />
          <div className="divide-y divide-line">
            {steps.map((s) => {
              const inner = (
                <>
                  <div className={cx("grid size-10 shrink-0 place-items-center rounded-xl", s.done ? "bg-ok-soft text-ok" : "bg-paper text-ink-2")}>
                    {s.done ? <Check className="size-5" /> : <s.icon className="size-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={cx("text-sm font-semibold", s.done && "text-muted line-through")}>{s.title}</p>
                    <p className="text-[13px] text-muted">{s.desc}</p>
                  </div>
                  {!s.done && <ArrowRight className="size-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-ink" />}
                </>
              );
              const cls = "group flex items-center gap-4 px-5 py-3.5 hover:bg-paper/60";
              return s.external ? (
                <a key={s.title} href={s.to} target="_blank" rel="noreferrer" className={cls}>{inner}</a>
              ) : (
                <Link key={s.title} to={s.to} className={cls}>{inner}</Link>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat icon={Wallet} label="Pendapatan 30 hari" value={rupiah(totals.revenue)} />
        <Stat icon={Receipt} label="Order lunas" value={String(totals.orders)} />
        <Stat icon={Eye} label="Kunjungan toko" value={totals.views.toLocaleString("id-ID")} />
        <Stat icon={TrendingUp} label="Konversi" value={`${conv}%`} />
        <Stat icon={MousePointerClick} label="Klik link" value={totals.clicks.toLocaleString("id-ID")} className="col-span-2 lg:col-span-1" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card className="min-w-0">
          <CardHeader title="Pendapatan" desc="30 hari terakhir" />
          <div className="p-5">
            <BarChart data={series} />
          </div>
        </Card>
        <Card className="min-w-0">
          <CardHeader title="Produk terlaris" desc="30 hari terakhir" />
          {top.length === 0 ? (
            <p className="p-5 text-sm text-muted">Belum ada produk.</p>
          ) : (
            <ul className="divide-y divide-line">
              {top.map((p, i) => (
                <li key={p.id}>
                  <Link to={`/dasbor/produk/${p.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper/60">
                    <span className="w-4 text-sm font-bold text-muted">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{p.title}</p>
                      <p className="text-xs text-muted">{p.views} dilihat · {p.orders} terjual</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{rupiah(p.revenue)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <LinkClicks links={links} views={totals.views} />

      <Card>
        <CardHeader title="Order terbaru" action={<LinkButton to="/dasbor/order" variant="ghost" size="sm">Semua <ArrowRight className="size-3.5" /></LinkButton>} />
        {recent.length === 0 ? (
          <p className="p-5 text-sm text-muted">Belum ada order. Bagikan link tokomu untuk mulai jualan.</p>
        ) : (
          <ul className="divide-y divide-line">
            {recent.map((o) => (
              <li key={o.id}>
                <Link to={`/dasbor/order/${o.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper/60">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{o.buyerName} <span className="font-normal text-muted">· {o.productTitle}</span></p>
                    <p className="text-xs text-muted">{o.code} · {timeAgo(o.createdAt)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums">{rupiah(o.total)}</p>
                    <Badge tone={statusTone(o.status)}>{STATUS_LABEL[o.status]}</Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const KIND: Record<LinkTarget["kind"], { label: string; icon: typeof Link2 }> = {
  link: { label: "Link", icon: Link2 },
  affiliate: { label: "Affiliate", icon: ShoppingBag },
  social: { label: "Sosial media", icon: AtSign },
  image: { label: "Gambar", icon: ImageIcon },
  countdown: { label: "Tombol promo", icon: Timer },
};

function LinkClicks({ links, views }: { links: { target: string; label: string; kind: LinkTarget["kind"]; clicks: number }[]; views: number }) {
  const max = Math.max(1, ...links.map((l) => l.clicks));
  return (
    <Card>
      <CardHeader title="Link paling banyak diklik" desc="Link, produk affiliate, dan sosial media · 30 hari terakhir" />
      {links.length === 0 ? (
        <p className="p-5 text-sm text-muted">Belum ada link di halaman tokomu. Tambahkan blok Link atau Affiliate di menu Tampilan.</p>
      ) : (
        <ul className="divide-y divide-line">
          {links.map((l) => {
            const k = KIND[l.kind];
            const ctr = views ? ((l.clicks / views) * 100).toFixed(1).replace(".", ",") : "0";
            return (
              <li key={l.target} className="flex items-center gap-3 px-5 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-paper"><k.icon className="size-4 text-ink-2" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{l.label}</p>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(l.clicks / max) * 100}%` }} />
                  </div>
                </div>
                <div className="shrink-0 text-right whitespace-nowrap">
                  <p className="text-sm font-bold tabular-nums">{l.clicks.toLocaleString("id-ID")}</p>
                  <p className="text-[11px] text-muted">{k.label} · {ctr}%</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Stat({ icon: Icon, label, value, className }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; className?: string }) {
  return (
    <Card className={cx("min-w-0 p-4", className)}>
      <Icon className="size-4 text-muted" />
      <p className="mt-3 truncate text-lg font-bold tracking-tight tabular-nums sm:text-2xl">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </Card>
  );
}
