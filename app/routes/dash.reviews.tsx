import { and, desc, eq } from "drizzle-orm";
import { useState } from "react";
import { data, useFetcher } from "react-router";
import { Eye, EyeOff, MessageSquareQuote, Quote, Reply, Star } from "lucide-react";
import { Badge, Button, Card, EmptyState, PageHeader, Textarea } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { featureReview } from "~/lib/reviews.server";
import { getDb } from "~/lib/db.server";
import { formatDate } from "~/lib/format";
import { products, reviews } from "~/lib/schema";
import type { Route } from "./+types/dash.reviews";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Ulasan · ${BRAND.name}` }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const list = await getDb(env)
    .select({ r: reviews, product: products.title })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .where(eq(reviews.storeId, store.id))
    .orderBy(desc(reviews.createdAt))
    .limit(200);
  const featured = new Set(
    store.blocks.flatMap((b) => (b.type === "testimonial" ? b.items.map((t) => `${t.name}|${t.text}`) : [])),
  );
  return { list: list.map(({ r, product }) => ({ ...r, product, featured: featured.has(`${r.buyerName.slice(0, 60)}|${r.body.slice(0, 500)}`) })) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const db = getDb(env);
  const form = await request.formData();
  const r = await db.query.reviews.findFirst({ where: and(eq(reviews.id, String(form.get("id"))), eq(reviews.storeId, store.id)) });
  if (!r) return data({ error: "Ulasan tidak ditemukan" }, { status: 404 });
  const intent = form.get("intent");
  if (intent === "hide") await db.update(reviews).set({ hidden: form.get("hidden") === "1" }).where(eq(reviews.id, r.id));
  if (intent === "reply") await db.update(reviews).set({ reply: String(form.get("reply") ?? "").trim().slice(0, 600) }).where(eq(reviews.id, r.id));
  if (intent === "feature") {
    const error = await featureReview(db, store, r);
    if (error) return data({ error }, { status: 400 });
  }
  return { ok: true };
}

type R = Route.ComponentProps["loaderData"]["list"][number];

export default function Reviews({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const avg = list.length ? list.reduce((a, r) => a + r.rating, 0) / list.length : 0;
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: list.filter((r) => r.rating === n).length }));
  return (
    <div className="animate-rise space-y-6">
      <PageHeader title="Ulasan pembeli" desc="Hanya pembeli dengan pesanan lunas yang bisa memberi ulasan, jadi semuanya terverifikasi." />
      {list.length > 0 && (
        <Card className="flex flex-wrap items-center gap-6 p-5">
          <div>
            <p className="text-4xl font-bold tracking-tight">{avg.toFixed(1).replace(".", ",")}</p>
            <p className="mt-1 flex gap-0.5">{[1, 2, 3, 4, 5].map((i) => <Star key={i} className="size-4" style={{ color: "#f59e0b", fill: avg >= i - 0.25 ? "#f59e0b" : "transparent" }} />)}</p>
            <p className="mt-1 text-xs text-muted">{list.length} ulasan</p>
          </div>
          <div className="w-full min-w-0 flex-1 space-y-1 sm:w-auto sm:min-w-48">
            {dist.map((d) => (
              <div key={d.n} className="flex items-center gap-2 text-xs">
                <span className="w-3 text-muted">{d.n}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-paper"><div className="h-full rounded-full bg-[#f59e0b]" style={{ width: `${(d.count / list.length) * 100}%` }} /></div>
                <span className="w-6 text-right text-muted tabular-nums">{d.count}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card>
        {list.length === 0 ? (
          <EmptyState icon={<MessageSquareQuote className="size-6" />} title="Belum ada ulasan" desc="Setelah pesanan dikonfirmasi, pembeli bisa memberi bintang dan ulasan dari halaman pesanannya." />
        ) : (
          <ul className="divide-y divide-line">{list.map((r) => <ReviewRow key={r.id} r={r} />)}</ul>
        )}
      </Card>
    </div>
  );
}

function ReviewRow({ r }: { r: R }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const [replying, setReplying] = useState(false);
  return (
    <li className="space-y-2 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{r.buyerName}</span>
        <span className="flex gap-0.5">{[1, 2, 3, 4, 5].map((i) => <Star key={i} className="size-3.5" style={{ color: "#f59e0b", fill: r.rating >= i ? "#f59e0b" : "transparent" }} />)}</span>
        {r.hidden && <Badge>Disembunyikan</Badge>}
        {r.featured && <Badge tone="brand">Testimoni</Badge>}
        <span className="ml-auto max-w-full truncate text-xs text-muted">{r.product} · {formatDate(r.createdAt)}</span>
      </div>
      {r.body ? <p className="text-sm leading-relaxed break-words whitespace-pre-line">{r.body}</p> : <p className="text-sm text-muted italic">Tanpa komentar</p>}
      {r.reply && !replying && <p className="border-l-2 border-line-2 pl-3 text-[13px] break-words text-muted"><b>Balasanmu:</b> {r.reply}</p>}
      {replying && (
        <fetcher.Form method="post" className="space-y-2" onSubmit={() => setReplying(false)}>
          <input type="hidden" name="intent" value="reply" />
          <input type="hidden" name="id" value={r.id} />
          <Textarea name="reply" defaultValue={r.reply} rows={2} maxLength={600} placeholder="Terima kasih atas ulasannya!" autoFocus />
          <div className="flex gap-2">
            <Button size="sm">Simpan balasan</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setReplying(false)}>Batal</Button>
          </div>
        </fetcher.Form>
      )}
      {fetcher.data?.error && <p className="text-xs text-bad">{fetcher.data.error}</p>}
      <div className="flex flex-wrap gap-1">
        {!replying && <Button size="sm" variant="ghost" onClick={() => setReplying(true)}><Reply className="size-3.5" /> {r.reply ? "Ubah balasan" : "Balas"}</Button>}
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="hide" />
          <input type="hidden" name="id" value={r.id} />
          <Button size="sm" variant="ghost" name="hidden" value={r.hidden ? "0" : "1"}>{r.hidden ? <><Eye className="size-3.5" /> Tampilkan</> : <><EyeOff className="size-3.5" /> Sembunyikan</>}</Button>
        </fetcher.Form>
        {!r.featured && r.body && (
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value="feature" />
            <input type="hidden" name="id" value={r.id} />
            <Button size="sm" variant="ghost" loading={fetcher.state !== "idle" && fetcher.formData?.get("intent") === "feature"}><Quote className="size-3.5" /> Jadikan testimoni di toko</Button>
          </fetcher.Form>
        )}
      </div>
    </li>
  );
}
