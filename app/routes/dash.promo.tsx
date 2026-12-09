import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { useEffect, useState } from "react";
import { data, useFetcher } from "react-router";
import { Copy, Pencil, Plus, TicketPercent, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, cx, EmptyState, Field, Input, Modal, PageHeader, Select, Switch } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { discountLabel, saveDiscount } from "~/lib/discounts.server";
import { formatDateTime, rupiah } from "~/lib/format";
import { appUrl } from "~/lib/host.server";
import { discounts, orders, products, type DiscountKind } from "~/lib/schema";
import type { Route } from "./+types/dash.promo";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Promo · ${BRAND.name}` }];

const toLocal = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "");
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(s + ":00+07:00") : null;
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const db = getDb(env);
  const [list, prods, usage] = await Promise.all([
    db.select().from(discounts).where(eq(discounts.storeId, store.id)).orderBy(desc(discounts.createdAt)),
    db.select({ id: products.id, title: products.title, type: products.type }).from(products).where(eq(products.storeId, store.id)),
    db
      .select({ code: orders.discountCode, status: orders.status, n: sql<number>`count(*)`, off: sql<number>`sum(${orders.discount})`, revenue: sql<number>`sum(${orders.total})` })
      .from(orders)
      .where(and(eq(orders.storeId, store.id), inArray(orders.status, ["pending", "review", "paid"]), sql`${orders.discountCode} is not null`))
      .groupBy(orders.discountCode, orders.status),
  ]);
  const stats = (code: string) => {
    const rows = usage.filter((u) => u.code === code);
    const paid = rows.filter((r) => r.status === "paid");
    return {
      used: rows.reduce((a, r) => a + Number(r.n), 0),
      paid: paid.reduce((a, r) => a + Number(r.n), 0),
      revenue: paid.reduce((a, r) => a + Number(r.revenue), 0),
      off: paid.reduce((a, r) => a + Number(r.off), 0),
    };
  };
  return {
    list: list.map((d) => ({ ...d, label: discountLabel(d), startsLocal: toLocal(d.startsAt), endsLocal: toLocal(d.endsAt), stats: stats(d.code) })),
    products: prods.filter((p) => p.type !== "donation"),
    base: appUrl(env),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const db = getDb(env);
  const form = await request.formData();
  const intent = form.get("intent");
  const id = String(form.get("id") ?? "");

  if (intent === "delete") {
    await db.delete(discounts).where(and(eq(discounts.id, id), eq(discounts.storeId, store.id)));
    return { ok: true };
  }
  if (intent === "toggle") {
    await db.update(discounts).set({ active: form.get("active") === "on" }).where(and(eq(discounts.id, id), eq(discounts.storeId, store.id)));
    return { ok: true };
  }

  const quotaRaw = String(form.get("quota") ?? "").replace(/\D/g, "");
  const error = await saveDiscount(db, store.id, id || null, {
    code: String(form.get("code") ?? ""),
    kind: form.get("kind") === "amount" ? "amount" : "percent",
    value: Number(String(form.get("value") ?? "").replace(/\D/g, "")),
    productIds: form.getAll("productIds").map(String),
    minOrder: Number(String(form.get("minOrder") ?? "").replace(/\D/g, "")) || 0,
    quota: quotaRaw ? Number(quotaRaw) : null,
    startsAt: fromLocal(form.get("startsAt")),
    endsAt: fromLocal(form.get("endsAt")),
    active: form.get("active") === "on",
  });
  if (error) return data({ error }, { status: 400 });
  return { ok: true, saved: true };
}

type D = Route.ComponentProps["loaderData"]["list"][number];

export default function Promo({ loaderData }: Route.ComponentProps) {
  const { list, products: prods, base } = loaderData;
  const [editing, setEditing] = useState<D | "new" | null>(null);

  return (
    <div className="animate-rise">
      <PageHeader
        title="Kode promo"
        desc="Potongan harga yang dipakai pembeli di halaman checkout. Flash sale per produk diatur di halaman produk."
        action={<Button onClick={() => setEditing("new")}><Plus className="size-4" /> Kode baru</Button>}
      />
      <Card>
        {list.length === 0 ? (
          <EmptyState
            icon={<TicketPercent className="size-6" />}
            title="Belum ada kode promo"
            desc="Buat kode seperti HEMAT20 untuk pengikutmu. Bagikan link yang otomatis memasang kodenya di checkout."
            action={<Button onClick={() => setEditing("new")}><Plus className="size-4" /> Buat kode pertama</Button>}
          />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((d) => <PromoRow key={d.id} d={d} base={base} onEdit={() => setEditing(d)} products={prods} />)}
          </ul>
        )}
      </Card>
      <PromoModal key={editing === "new" ? "new" : editing?.id ?? "none"} open={editing !== null} d={editing === "new" ? null : editing} products={prods} onClose={() => setEditing(null)} />
    </div>
  );
}

function PromoRow({ d, base, onEdit, products: prods }: { d: D; base: string; onEdit: () => void; products: { id: string; title: string }[] }) {
  const fetcher = useFetcher();
  const [copied, setCopied] = useState(false);
  const now = Date.now();
  const state = !d.active
    ? { label: "Nonaktif", tone: "neutral" as const }
    : d.endsAt && new Date(d.endsAt).getTime() < now
      ? { label: "Berakhir", tone: "bad" as const }
      : d.startsAt && new Date(d.startsAt).getTime() > now
        ? { label: "Terjadwal", tone: "warn" as const }
        : d.quota != null && d.stats.used >= d.quota
          ? { label: "Kuota habis", tone: "bad" as const }
          : { label: "Aktif", tone: "ok" as const };
  const scope = d.productIds.length ? d.productIds.map((id) => prods.find((p) => p.id === id)?.title).filter(Boolean).join(", ") : "Semua produk";
  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded-lg bg-paper px-2 py-0.5 font-mono text-sm font-bold break-all">{d.code}</code>
          <span className="text-sm font-semibold">-{d.label}</span>
          <Badge tone={state.tone}>{state.label}</Badge>
        </div>
        <p className="mt-1 truncate text-xs text-muted">
          {scope}
          {d.minOrder ? ` · min. ${rupiah(d.minOrder)}` : ""}
          {d.endsAt ? ` · s.d. ${formatDateTime(d.endsAt)}` : ""}
        </p>
        <p className="mt-1 text-xs text-muted">
          Dipakai {d.stats.used}{d.quota != null ? `/${d.quota}` : ""} · {d.stats.paid} lunas · omzet {rupiah(d.stats.revenue)} · potongan {rupiah(d.stats.off)}
        </p>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(`${base}/?promo=${d.code}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-muted hover:bg-ink/5 hover:text-ink"
        >
          <Copy className="size-3.5" /> {copied ? "Tersalin" : "Salin link"}
        </button>
        <fetcher.Form method="post" onChange={(e) => fetcher.submit(e.currentTarget)}>
          <input type="hidden" name="intent" value="toggle" />
          <input type="hidden" name="id" value={d.id} />
          <label className="flex cursor-pointer items-center px-1" aria-label="Aktifkan kode">
            <input type="checkbox" name="active" defaultChecked={d.active} className="peer sr-only" />
            <span className="relative h-6 w-10 rounded-full bg-line-2 transition peer-checked:bg-ink after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-4" />
          </label>
        </fetcher.Form>
        <button type="button" onClick={onEdit} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-ink/5 hover:text-ink" aria-label="Edit"><Pencil className="size-4" /></button>
      </div>
    </li>
  );
}

function PromoModal({ open, d, products: prods, onClose }: { open: boolean; d: D | null; products: { id: string; title: string }[]; onClose: () => void }) {
  const fetcher = useFetcher<{ ok?: boolean; saved?: boolean; error?: string }>();
  const [kind, setKind] = useState<DiscountKind>(d?.kind ?? "percent");
  const [active, setActive] = useState(d?.active ?? true);
  const [scope, setScope] = useState<string[]>(d?.productIds ?? []);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onClose();
  }, [fetcher.state, fetcher.data]);

  return (
    <Modal open={open} onClose={onClose} title={d ? `Edit ${d.code}` : "Kode promo baru"} wide>
      <fetcher.Form method="post" className="space-y-4">
        <input type="hidden" name="id" value={d?.id ?? ""} />
        <input type="hidden" name="intent" value="save" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kode" hint="Huruf dan angka, mis. HEMAT20">
            <Input name="code" defaultValue={d?.code ?? ""} required className="font-mono uppercase" autoCapitalize="characters" maxLength={30} />
          </Field>
          <div className="grid grid-cols-[1fr_1.2fr] gap-2">
            <Field label="Jenis">
              <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value as DiscountKind)}>
                <option value="percent">Persen</option>
                <option value="amount">Nominal</option>
              </Select>
            </Field>
            <Field label="Besar diskon">
              <Input name="value" inputMode="numeric" defaultValue={d?.value ?? ""} required prefix={kind === "amount" ? "Rp" : undefined} suffix={kind === "percent" ? "%" : undefined} />
            </Field>
          </div>
          <Field label="Minimal pembelian (opsional)">
            <Input name="minOrder" inputMode="numeric" prefix="Rp" defaultValue={d?.minOrder || ""} />
          </Field>
          <Field label="Kuota pemakaian (opsional)" hint="Kosongkan jika tanpa batas">
            <Input name="quota" inputMode="numeric" defaultValue={d?.quota ?? ""} />
          </Field>
          <Field label="Mulai berlaku (WIB, opsional)">
            <Input name="startsAt" type="datetime-local" defaultValue={d?.startsLocal ?? ""} />
          </Field>
          <Field label="Berakhir (WIB, opsional)">
            <Input name="endsAt" type="datetime-local" defaultValue={d?.endsLocal ?? ""} />
          </Field>
        </div>
        <div>
          <p className="mb-2 text-[13px] font-semibold text-ink-2">Berlaku untuk</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setScope([])} className={cx("rounded-xl border px-3 py-1.5 text-sm font-semibold", scope.length === 0 ? "border-ink bg-ink text-white" : "border-line-2 text-muted")}>Semua produk</button>
            {prods.map((p) => (
              <label key={p.id} className={cx("max-w-full cursor-pointer truncate rounded-xl border px-3 py-1.5 text-sm font-semibold select-none", scope.includes(p.id) ? "border-ink bg-ink text-white" : "border-line-2 text-muted")}>
                <input type="checkbox" name="productIds" value={p.id} className="sr-only" checked={scope.includes(p.id)} onChange={(e) => setScope(e.target.checked ? [...scope, p.id] : scope.filter((x) => x !== p.id))} />
                {p.title}
              </label>
            ))}
          </div>
        </div>
        <Switch name="active" checked={active} onChange={setActive} label="Aktif" desc="Kode nonaktif tidak bisa dipakai pembeli" />
        {fetcher.data?.error && <Alert tone="bad">{fetcher.data.error}</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {d ? (
            confirmDelete ? (
              <span className="flex items-center gap-2">
                <span className="text-xs font-medium text-bad">Hapus kode ini?</span>
                <Button type="button" size="sm" className="bg-bad hover:bg-bad" onClick={() => fetcher.submit({ intent: "delete", id: d.id }, { method: "post" })}>Ya, hapus</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Batal</Button>
              </span>
            ) : (
              <Button type="button" size="sm" variant="danger" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" /> Hapus</Button>
            )
          ) : <span />}
          <Button loading={fetcher.state !== "idle"}>Simpan</Button>
        </div>
      </fetcher.Form>
    </Modal>
  );
}
