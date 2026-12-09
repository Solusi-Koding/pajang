import { and, count, eq } from "drizzle-orm";
import { Form, NavLink, Outlet, useLocation, useNavigation } from "react-router";
import { BarChart3, Copy, ExternalLink, Home, LogOut, MessageSquareQuote, Package, Palette, QrCode, Receipt, ScanLine, Settings, TicketPercent } from "lucide-react";
import { useState } from "react";
import { cx, Logo } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { appUrl } from "~/lib/host.server";
import { orders } from "~/lib/schema";
import type { Route } from "./+types/dash";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { user, store } = await requireStore(request, env);
  const [{ n }] = await getDb(env)
    .select({ n: count() })
    .from(orders)
    .where(and(eq(orders.storeId, store.id), eq(orders.status, "review")));
  return {
    user: { name: user.name, email: user.email, image: user.image },
    store: { name: store.name, username: store.username, hasQris: Boolean(store.qrisPayload) },
    storeUrl: appUrl(env),
    reviewCount: n,
  };
}

const NAV = [
  { to: "/dasbor", label: "Beranda", icon: Home, end: true },
  { to: "/dasbor/order", label: "Order", icon: Receipt },
  { to: "/dasbor/produk", label: "Produk", icon: Package },
  { to: "/dasbor/statistik", label: "Statistik", icon: BarChart3 },
  { to: "/dasbor/promo", label: "Promo", icon: TicketPercent, group: "Jualan lebih banyak" },
  { to: "/dasbor/ulasan", label: "Ulasan", icon: MessageSquareQuote },
  { to: "/dasbor/checkin", label: "Check-in event", icon: ScanLine },
  { to: "/dasbor/tampilan", label: "Tampilan", icon: Palette, group: "Toko" },
  { to: "/dasbor/pembayaran", label: "QRIS", icon: QrCode },
  { to: "/dasbor/pengaturan", label: "Pengaturan", icon: Settings },
];
const MOBILE = ["/dasbor", "/dasbor/order", "/dasbor/produk", "/dasbor/tampilan", "/dasbor/pengaturan"].map((to) => NAV.find((n) => n.to === to)!);

export default function DashLayout({ loaderData }: Route.ComponentProps) {
  const { store, user, reviewCount } = loaderData;
  const loc = useLocation();
  const navigating = useNavigation().state === "loading";
  const fullBleed = loc.pathname.startsWith("/dasbor/tampilan");
  const [copied, setCopied] = useState(false);
  const displayUrl = loaderData.storeUrl.replace(/^https?:\/\//, "");

  return (
    <div className="min-h-dvh lg:pl-64">
      <div className={cx("fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-brand transition-transform duration-500", navigating ? "scale-x-75" : "scale-x-0")} />

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-card lg:flex">
        <div className="px-5 pt-5 pb-4">
          <Logo />
        </div>
        <div className="mx-3 rounded-2xl border border-line bg-paper p-3">
          <p className="truncate text-sm font-bold">{store.name}</p>
          <div className="mt-1 flex items-center gap-1">
            <a href={loaderData.storeUrl} target="_blank" rel="noreferrer" className="truncate text-xs text-muted hover:text-ink">
              {displayUrl}
            </a>
            <button
              type="button"
              aria-label="Salin link toko"
              className="ml-auto rounded-md p-1 text-muted hover:bg-ink/5 hover:text-ink"
              onClick={() => {
                navigator.clipboard.writeText(loaderData.storeUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <span className="text-[11px] font-semibold text-ok">Tersalin</span> : <Copy className="size-3.5" />}
            </button>
          </div>
        </div>
        <nav className="mt-4 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
          {NAV.map((n) => [
            n.group && <p key={n.group} className="px-3 pt-4 pb-1 text-[11px] font-bold tracking-wide text-muted uppercase">{n.group}</p>,
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              prefetch="intent"
              className={({ isActive }) =>
                cx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition", isActive ? "bg-ink text-white" : "text-ink-2 hover:bg-ink/5")
              }
            >
              <n.icon className="size-[18px]" />
              {n.label}
              {n.to === "/dasbor/order" && reviewCount > 0 && <span className="ml-auto rounded-full bg-brand px-1.5 text-[11px] leading-5 text-white">{reviewCount}</span>}
              {n.to === "/dasbor/pembayaran" && !store.hasQris && <span className="ml-auto size-2 rounded-full bg-brand" />}
            </NavLink>,
          ])}
        </nav>
        <div className="flex items-center gap-3 border-t border-line p-4">
          <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-soft text-sm font-bold text-brand-ink">
            {user.image ? <img src={user.image} alt="" className="size-full object-cover" /> : user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <Form method="post" action="/keluar">
            <button className="rounded-lg p-2 text-muted hover:bg-ink/5 hover:text-ink" aria-label="Keluar">
              <LogOut className="size-4" />
            </button>
          </Form>
        </div>
      </aside>

      {!fullBleed && (
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-paper/85 px-4 py-3 backdrop-blur lg:hidden">
          <Logo />
          <a href={loaderData.storeUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-card px-3 py-1.5 text-xs font-semibold">
            Lihat toko <ExternalLink className="size-3" />
          </a>
        </header>
      )}

      <main className={cx(fullBleed ? "" : "mx-auto max-w-5xl px-4 pt-6 pb-28 sm:px-6 lg:px-10 lg:pt-10 lg:pb-12")}>
        <Outlet />
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {MOBILE.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) => cx("relative flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[10px] font-semibold sm:text-[11px]", isActive ? "text-ink" : "text-muted")}
          >
            <n.icon className="size-5 shrink-0" />
            <span className="max-w-full truncate">{n.label}</span>
            {n.to === "/dasbor/order" && reviewCount > 0 && (
              <span className="absolute top-1.5 left-1/2 ml-2 rounded-full bg-brand px-1.5 text-[10px] leading-4 text-white">{reviewCount}</span>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
