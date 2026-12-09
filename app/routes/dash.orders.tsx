import { and, desc, eq, inArray, like, or, sql, type SQL } from "drizzle-orm";
import { Form, Link, useFetcher, useSearchParams, useSubmit } from "react-router";
import { Check, Inbox, MessageCircle, Search } from "lucide-react";
import { Alert, Badge, Button, Card, cx, EmptyState, Input, PageHeader, statusTone } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { rupiah, STATUS_LABEL, timeAgo } from "~/lib/format";
import { confirmOrder } from "~/lib/orders.server";
import { orders, type OrderStatus } from "~/lib/schema";
import { appUrl } from "~/lib/host.server";
import { followUpText, waLink } from "~/lib/wa";
import type { Route } from "./+types/dash.orders";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Order · ${BRAND.name}` }];

const TABS: { key: string; label: string; statuses?: OrderStatus[] }[] = [
  { key: "review", label: "Perlu dicek", statuses: ["review"] },
  { key: "pending", label: "Menunggu bayar", statuses: ["pending"] },
  { key: "paid", label: "Lunas", statuses: ["paid"] },
  { key: "closed", label: "Batal", statuses: ["rejected", "expired"] },
  { key: "all", label: "Semua" },
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const url = new URL(request.url);
  const db = getDb(env);
  const counts = await db
    .select({ status: orders.status, n: sql<number>`count(*)` })
    .from(orders)
    .where(and(eq(orders.storeId, store.id)))
    .groupBy(orders.status);
  const countBy = Object.fromEntries(counts.map((c) => [c.status, Number(c.n)]));
  const defaultTab = countBy.review ? "review" : "all";
  const tab = TABS.find((t) => t.key === url.searchParams.get("tab")) ?? TABS.find((t) => t.key === defaultTab)!;
  const q = url.searchParams.get("q")?.trim() ?? "";

  const where: SQL[] = [eq(orders.storeId, store.id)];
  if (tab.statuses) where.push(inArray(orders.status, tab.statuses));
  if (q) {
    const digits = q.replace(/\D/g, "");
    const conds = [like(orders.buyerName, `%${q}%`), like(orders.buyerEmail, `%${q}%`), like(orders.code, `%${q.toUpperCase()}%`)];
    if (digits.length >= 3) conds.push(like(sql`cast(${orders.total} as text)`, `%${digits}%`));
    where.push(or(...conds)!);
  }
  const list = await db.select().from(orders).where(and(...where)).orderBy(desc(orders.createdAt)).limit(100);
  return { list, tab: tab.key, q, countBy, storeName: store.name, base: appUrl(env) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const form = await request.formData();
  try {
    await confirmOrder(env, store, String(form.get("id")));
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export default function Orders({ loaderData }: Route.ComponentProps) {
  const { list, tab, q, countBy } = loaderData;
  const [params] = useSearchParams();
  const submit = useSubmit();
  const count = (t: (typeof TABS)[number]) => (t.statuses ? t.statuses.reduce((a, s) => a + (countBy[s] ?? 0), 0) : Object.values(countBy).reduce((a, b) => a + b, 0));

  return (
    <div className="animate-rise">
      <PageHeader
        title="Order"
        desc="Cocokkan nominal dengan mutasi QRIS-mu, lalu konfirmasi."
      />

      <div className="-mx-4 mb-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {TABS.map((t) => {
          const p = new URLSearchParams(params);
          p.set("tab", t.key);
          const n = count(t);
          return (
            <Link
              key={t.key}
              to={`?${p}`}
              replace
              className={cx(
                "inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition",
                tab === t.key ? "bg-ink text-white" : "bg-card text-ink-2 ring-1 ring-line hover:ring-line-2",
              )}
            >
              {t.label}
              {n > 0 && <span className={cx("rounded-full px-1.5 text-xs", tab === t.key ? "bg-white/20" : t.key === "review" ? "bg-brand text-white" : "bg-ink/5")}>{n}</span>}
            </Link>
          );
        })}
      </div>

      <Form method="get" className="mb-4" onChange={(e) => submit(e.currentTarget, { replace: true })}>
        <input type="hidden" name="tab" value={tab} />
        <Input
          name="q"
          type="search"
          icon={<Search className="size-4" />}
          defaultValue={q}
          placeholder="Cari nama, email, kode order, atau nominal (mis. 50137)"
          aria-label="Cari order"
        />
      </Form>

      <Card>
        {list.length === 0 ? (
          <EmptyState icon={<Inbox className="size-6" />} title={q ? "Tidak ada hasil" : tab === "review" ? "Semua sudah beres" : "Belum ada order"} desc={q ? "Coba kata kunci lain." : "Order baru akan muncul di sini, dan kamu akan dapat notifikasi."} />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((o) => (
              <OrderRow key={o.id} o={o} storeName={loaderData.storeName} base={loaderData.base} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function OrderRow({ o, storeName, base }: { o: Route.ComponentProps["loaderData"]["list"][number]; storeName: string; base: string }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const confirming = fetcher.state !== "idle";
  const status = confirming || fetcher.data?.ok ? "paid" : o.status;
  const total = rupiah(o.total);
  const tail = total.slice(-3);
  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex items-center gap-3">
        <Link to={`/dasbor/order/${o.id}`} className="flex min-w-0 flex-1 items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-paper text-sm font-bold text-ink-2">{o.buyerName.slice(0, 1).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{o.buyerName}</p>
            <p className="truncate text-xs text-muted">{o.productTitle} · {o.code} · {timeAgo(o.createdAt)}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-sm font-bold tabular-nums">
              {o.uniqueCode ? (<>{total.slice(0, -3)}<span className="rounded bg-brand-soft px-0.5 text-brand-ink">{tail}</span></>) : total}
            </p>
            <Badge tone={statusTone(status)}>{STATUS_LABEL[status]}</Badge>
          </div>
        </Link>
        {o.status === "pending" && o.buyerPhone && o.expiresAt.getTime() > Date.now() && (
          <a href={waLink(o.buyerPhone, followUpText(o, storeName, `${base}/o/${o.id}`))} target="_blank" rel="noreferrer" aria-label="Follow-up via WhatsApp" className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#25d366]/10 text-[#128c4a] hover:bg-[#25d366]/20">
            <MessageCircle className="size-4" />
          </a>
        )}
        {o.status === "review" && (
          <fetcher.Form method="post">
            <input type="hidden" name="id" value={o.id} />
            <Button size="sm" variant="brand" loading={confirming} aria-label="Konfirmasi lunas" className="w-9 px-0 sm:w-auto sm:px-3">
              {!confirming && <Check className="size-4" />}
              <span className="hidden sm:inline">Konfirmasi</span>
            </Button>
          </fetcher.Form>
        )}
      </div>
      {fetcher.data?.error && <Alert tone="bad" className="mt-2 py-2 text-xs">{fetcher.data.error}</Alert>}
    </li>
  );
}
