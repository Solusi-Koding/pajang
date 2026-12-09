import { and, count, desc, eq, sql } from "drizzle-orm";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { data, Link, useFetcher } from "react-router";
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, FolderPlus, Package, Pencil, Plus, Search, Star, Tags, Trash2, X } from "lucide-react";
import { Alert, Badge, Button, Card, cx, EmptyState, Input, LinkButton, Modal, PageHeader, Select } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { filterCatalog } from "~/lib/catalog";
import { bulkUpdateProducts, categoryCounts, createCategory, deleteCategory, listCategories, moveCategory, renameCategory, type BulkAction, type BulkResult } from "~/lib/catalog.server";
import { getDb } from "~/lib/db.server";
import { rupiah } from "~/lib/format";
import { PRODUCT_TYPES, typeLabel } from "~/lib/products";
import { orders, products, type ProductType } from "~/lib/schema";
import { setPublished } from "~/lib/products.server";
import type { Route } from "./+types/dash.products";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Produk · ${BRAND.name}` }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const db = getDb(env);
  const [list, sales, cats, counts] = await Promise.all([
    db.select().from(products).where(eq(products.storeId, store.id)).orderBy(desc(products.createdAt)),
    db
      .select({ productId: orders.productId, n: count(), revenue: sql<number>`sum(${orders.total})` })
      .from(orders)
      .where(and(eq(orders.storeId, store.id), eq(orders.status, "paid")))
      .groupBy(orders.productId),
    listCategories(db, store.id),
    categoryCounts(db, store.id),
  ]);
  const byId = Object.fromEntries(sales.map((s) => [s.productId, s]));
  return {
    products: list.map((p) => ({
      id: p.id,
      type: p.type,
      title: p.title,
      tagline: p.tagline,
      description: p.description,
      price: p.price,
      coverKey: p.coverKey,
      published: p.published,
      featured: p.featured,
      categoryIds: p.categoryIds,
      createdAt: p.createdAt.getTime(),
      sold: byId[p.id]?.n ?? 0,
      revenue: Number(byId[p.id]?.revenue ?? 0),
    })),
    categories: cats.map((c) => ({ ...c, count: counts[c.id]?.total ?? 0 })),
  };
}

const BULK_ACTIONS = ["publish", "unpublish", "feature", "unfeature", "add_category", "remove_category", "delete"] as const;

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const form = await request.formData();
  const db = getDb(env);
  const intent = String(form.get("intent") ?? "toggle");
  try {
    switch (intent) {
      case "bulk": {
        const op = String(form.get("op"));
        if (!BULK_ACTIONS.includes(op as (typeof BULK_ACTIONS)[number])) return data({ error: "Aksi tidak dikenal" }, { status: 400 });
        const categoryId = String(form.get("categoryId") ?? "");
        const action = (op === "add_category" || op === "remove_category" ? { action: op, categoryId } : { action: op }) as BulkAction;
        const results = await bulkUpdateProducts(env, db, store, form.getAll("ids").map(String), action);
        return { bulk: { op, results } };
      }
      case "category-create":
        return { category: await createCategory(db, store.id, String(form.get("name") ?? "")) };
      case "category-rename":
        return { category: await renameCategory(db, store.id, String(form.get("id")), String(form.get("name") ?? "")) };
      case "category-delete":
        return { deleted: await deleteCategory(db, store.id, String(form.get("id"))) };
      case "category-move":
        return { moved: await moveCategory(db, store.id, String(form.get("id")), Number(form.get("position"))) };
      default: {
        const product = await db.query.products.findFirst({ where: and(eq(products.id, String(form.get("id"))), eq(products.storeId, store.id)) });
        if (!product) return { error: "Produk tidak ditemukan" };
        const error = await setPublished(db, store, product, form.get("published") === "1");
        if (error) return { error };
        return { ok: true };
      }
    }
  } catch (e) {
    return data({ error: (e as Error).message }, { status: 400 });
  }
}

type Data = Route.ComponentProps["loaderData"];
type Row = Data["products"][number];
type Category = Data["categories"][number];

const SORTS = [
  { value: "newest", label: "Terbaru" },
  { value: "sold", label: "Terlaris" },
  { value: "revenue", label: "Omzet terbesar" },
  { value: "title", label: "Nama A–Z" },
  { value: "price_asc", label: "Termurah" },
  { value: "price_desc", label: "Termahal" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

const BULK_LABEL: Record<string, string> = {
  publish: "ditayangkan",
  unpublish: "dijadikan draf",
  feature: "dijadikan unggulan",
  unfeature: "dilepas dari unggulan",
  add_category: "ditambahkan ke kategori",
  remove_category: "dikeluarkan dari kategori",
  delete: "dihapus",
};

export default function Products({ loaderData, actionData }: Route.ComponentProps) {
  const { products: list, categories } = loaderData;
  const active = list.filter((p) => p.published).length;
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | "published" | "draft" | "featured">("all");
  const [category, setCategory] = useState("");
  const [type, setType] = useState<ProductType | "">("");
  const [sort, setSort] = useState<Sort>("newest");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [managing, setManaging] = useState(false);

  const filtered = useMemo(() => {
    const byStatus = list.filter(
      (p) =>
        (status === "all" || (status === "published" ? p.published : status === "draft" ? !p.published : p.featured)) &&
        (!category || (category === "none" ? p.categoryIds.length === 0 : p.categoryIds.includes(category))),
    );
    const hits = filterCatalog(byStatus, { q, type: type || undefined, sort: "newest" }, categories);
    if (q) return hits;
    const by: Record<Sort, (a: Row, b: Row) => number> = {
      newest: (a, b) => b.createdAt - a.createdAt,
      sold: (a, b) => b.sold - a.sold,
      revenue: (a, b) => b.revenue - a.revenue,
      title: (a, b) => a.title.localeCompare(b.title, "id"),
      price_asc: (a, b) => a.price - b.price,
      price_desc: (a, b) => b.price - a.price,
    };
    return [...hits].sort(by[sort]);
  }, [list, q, status, category, type, sort, categories]);

  useEffect(() => {
    const ids = new Set(list.map((p) => p.id));
    setSelected((s) => new Set([...s].filter((id) => ids.has(id))));
  }, [list]);

  const toggle = (id: string) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const allShownSelected = filtered.length > 0 && filtered.every((p) => selected.has(p.id));
  const filtering = Boolean(q || status !== "all" || category || type);

  return (
    <div className="animate-rise pb-24">
      <PageHeader
        title="Produk"
        desc={`${active} produk aktif`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setManaging(true)}><Tags className="size-4" /> Kategori</Button>
            <LinkButton to="/dasbor/produk/baru"><Plus className="size-4" /> Produk baru</LinkButton>
          </div>
        }
      />
      {actionData && "error" in actionData && actionData.error && (
        <Alert tone="warn" className="mb-4">{actionData.error}</Alert>
      )}
      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Package className="size-6" />}
            title="Belum ada produk"
            desc="Mulai dari yang paling mudah: e-book, template, atau tombol traktir kopi."
            action={<LinkButton to="/dasbor/produk/baru"><Plus className="size-4" /> Buat produk pertama</LinkButton>}
          />
        </Card>
      ) : (
        <>
          <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari judul, tagline, kategori…" prefix={<Search className="size-4" />} aria-label="Cari produk" type="search" />
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Filter status">
              <option value="all">Semua status</option>
              <option value="published">Tayang</option>
              <option value="draft">Draf</option>
              <option value="featured">Unggulan</option>
            </Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter kategori">
              <option value="">Semua kategori</option>
              <option value="none">Tanpa kategori</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.count})</option>)}
            </Select>
            <Select value={type} onChange={(e) => setType(e.target.value as ProductType | "")} aria-label="Filter jenis">
              <option value="">Semua jenis</option>
              {PRODUCT_TYPES.filter((t) => list.some((p) => p.type === t.type)).map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Urutkan" disabled={Boolean(q)}>
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                className="size-4 accent-ink"
                checked={allShownSelected}
                onChange={() => setSelected((s) => {
                  const next = new Set(s);
                  for (const p of filtered) {
                    if (allShownSelected) next.delete(p.id);
                    else next.add(p.id);
                  }
                  return next;
                })}
              />
              Pilih semua{filtering ? " hasil" : ""}
            </label>
            <p className="text-muted">
              {filtering ? `${filtered.length} dari ${list.length} produk` : `${list.length} produk`}
              {filtering && (
                <button type="button" onClick={() => { setQ(""); setStatus("all"); setCategory(""); setType(""); }} className="ml-2 font-semibold text-ink underline">Reset filter</button>
              )}
            </p>
          </div>

          {filtered.length === 0 ? (
            <Card className="p-10 text-center text-sm text-muted">Tidak ada produk yang cocok dengan filter ini.</Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((p) => (
                <ProductTile key={p.id} p={p} categories={categories} selected={selected.has(p.id)} onSelect={() => toggle(p.id)} />
              ))}
            </div>
          )}
        </>
      )}

      {selected.size > 0 && <BulkBar ids={[...selected]} categories={categories} onClear={() => setSelected(new Set())} />}
      <CategoryManager open={managing} onClose={() => setManaging(false)} categories={categories} />
    </div>
  );
}

function ProductTile({ p, categories, selected, onSelect }: { p: Row; categories: Category[]; selected: boolean; onSelect: () => void }) {
  const fetcher = useFetcher();
  const published = fetcher.formData ? fetcher.formData.get("published") === "1" : p.published;
  const cats = p.categoryIds.map((id) => categories.find((c) => c.id === id)).filter(Boolean) as Category[];
  return (
    <Card className={cx("group relative min-w-0 overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lg", selected && "ring-2 ring-ink")}>
      <label className="absolute top-3 right-3 z-10 grid size-8 cursor-pointer place-items-center rounded-lg bg-card/90 shadow backdrop-blur">
        <input type="checkbox" className="size-4 accent-ink" checked={selected} onChange={onSelect} aria-label={`Pilih ${p.title}`} />
      </label>
      <Link to={`/dasbor/produk/${p.id}`} className="block">
        <div className="relative aspect-[16/10] bg-paper">
          {p.coverKey ? (
            <img src={`/media/${p.coverKey}`} alt="" loading="lazy" className="size-full object-cover" />
          ) : (
            <div className="grid size-full place-items-center bg-[linear-gradient(135deg,#fff0e9,#f7f5f0)] font-display text-3xl text-brand/60">{p.title.slice(0, 1)}</div>
          )}
          <div className="absolute top-3 left-3 flex gap-1.5">
            <Badge tone="dark">{typeLabel(p.type)}</Badge>
            {p.featured && <Badge tone="brand"><Star className="size-3" /> Unggulan</Badge>}
          </div>
        </div>
        <div className="p-4 pb-2">
          <p className="truncate font-bold">{p.title}</p>
          <p className="text-sm text-muted">{p.type === "donation" ? `Mulai ${rupiah(p.price)}` : rupiah(p.price)}</p>
          {cats.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {cats.slice(0, 3).map((c) => <span key={c.id} className="max-w-full truncate rounded-full bg-ink/5 px-2 py-0.5 text-[11px] font-semibold text-ink-2">{c.name}</span>)}
              {cats.length > 3 && <span className="text-[11px] text-muted">+{cats.length - 3}</span>}
            </div>
          )}
        </div>
      </Link>
      <div className="flex items-center justify-between gap-2 px-4 pb-4">
        <p className="min-w-0 truncate text-xs text-muted">{p.sold} terjual · {rupiah(p.revenue)}</p>
        <fetcher.Form method="post">
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="published" value={published ? "0" : "1"} />
          <button className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition", published ? "bg-ok-soft text-ok" : "bg-ink/5 text-muted hover:text-ink")}>
            {published ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            {published ? "Tayang" : "Draf"}
          </button>
        </fetcher.Form>
      </div>
    </Card>
  );
}

function BulkBar({ ids, categories, onClear }: { ids: string[]; categories: Category[]; onClear: () => void }) {
  const fetcher = useFetcher<{ bulk?: { op: string; results: BulkResult[] }; error?: string }>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [categoryOp, setCategoryOp] = useState("");
  const busy = fetcher.state !== "idle";
  const run = (op: string, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.set("intent", "bulk");
    fd.set("op", op);
    for (const id of ids) fd.append("ids", id);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    fetcher.submit(fd, { method: "post" });
  };
  const result = fetcher.state === "idle" ? fetcher.data : undefined;
  const failed = result?.bulk?.results.filter((r) => !r.ok) ?? [];
  const okCount = (result?.bulk?.results.length ?? 0) - failed.length;

  return (
    <>
      {createPortal(<div className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-4xl rounded-2xl border border-line bg-card/95 p-3 shadow-xl backdrop-blur lg:right-8 lg:bottom-6 lg:left-[calc(16rem+2rem)]">
        {result?.bulk && (
          <div className="mb-2 text-xs">
            {okCount > 0 && <p className="font-semibold text-ok">{okCount} produk {BULK_LABEL[result.bulk.op]}.</p>}
            {failed.slice(0, 3).map((r) => <p key={r.id} className="truncate text-bad">{r.title || r.id}: {r.message}</p>)}
            {failed.length > 3 && <p className="text-bad">+{failed.length - 3} lainnya gagal</p>}
          </div>
        )}
        {result?.error && <p className="mb-2 text-xs text-bad">{result.error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm font-bold">{ids.length} dipilih</span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("publish")}><Eye className="size-4" /> Tayangkan</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("unpublish")}><EyeOff className="size-4" /> Draf</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("feature")}><Star className="size-4" /> Unggulan</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("unfeature")}>Lepas unggulan</Button>
          {categories.length > 0 && (
            <Select
              value={categoryOp}
              disabled={busy}
              onChange={(e) => {
                const [op, id] = e.target.value.split(":");
                setCategoryOp("");
                if (op && id) run(op, { categoryId: id });
              }}
              className="!h-8 !w-auto min-w-40 text-[13px]"
              aria-label="Atur kategori produk terpilih"
            >
              <option value="">Atur kategori…</option>
              <optgroup label="Tambahkan ke">
                {categories.map((c) => <option key={c.id} value={`add_category:${c.id}`}>{c.name}</option>)}
              </optgroup>
              <optgroup label="Keluarkan dari">
                {categories.map((c) => <option key={c.id} value={`remove_category:${c.id}`}>{c.name}</option>)}
              </optgroup>
            </Select>
          )}
          <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" /> Hapus</Button>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={onClear} aria-label="Batalkan pilihan"><X className="size-4" /></Button>
        </div>
      </div>, document.body)}
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Hapus ${ids.length} produk?`}>
        <p className="text-sm text-muted">Produk beserta file dan materinya dihapus permanen. Produk yang sudah punya order tidak dihapus, hanya dijadikan draf.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Batal</Button>
          <Button className="bg-bad hover:bg-bad" onClick={() => { run("delete"); setConfirmDelete(false); }}>Ya, hapus</Button>
        </div>
      </Modal>
    </>
  );
}

function CategoryManager({ open, onClose, categories }: { open: boolean; onClose: () => void; categories: Category[] }) {
  const fetcher = useFetcher<{ error?: string }>();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const send = (fields: Record<string, string>) => fetcher.submit(fields, { method: "post" });
  const error = fetcher.state === "idle" ? fetcher.data?.error : undefined;

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data && !fetcher.data.error) {
      setName("");
      setEditing(null);
      setConfirmId(null);
    }
  }, [fetcher.state, fetcher.data]);

  return (
    <Modal open={open} onClose={onClose} title="Kategori produk">
      <p className="text-sm text-muted">Kategori muncul sebagai filter di blok Katalog dan halaman katalog tokomu. Urutan di sini menjadi urutan tombol kategori.</p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) send({ intent: "category-create", name });
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama kategori, mis. E-book" maxLength={40} aria-label="Nama kategori baru" />
        <Button className="shrink-0" loading={fetcher.state !== "idle" && fetcher.formData?.get("intent") === "category-create"}><FolderPlus className="size-4" /> Tambah</Button>
      </form>
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
        {categories.length === 0 && <li className="p-4 text-center text-sm text-muted">Belum ada kategori.</li>}
        {categories.map((c, i) => (
          <li key={c.id} className="flex items-center gap-2 p-2.5">
            {editing?.id === c.id ? (
              <form
                className="flex min-w-0 flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  send({ intent: "category-rename", id: c.id, name: editing.name });
                }}
              >
                <Input value={editing.name} onChange={(e) => setEditing({ id: c.id, name: e.target.value })} maxLength={40} autoFocus aria-label="Nama kategori" />
                <Button size="sm" className="shrink-0 self-center" aria-label="Simpan nama"><Check className="size-4" /></Button>
              </form>
            ) : confirmId === c.id ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">Hapus “{c.name}”? Produknya tetap ada.</span>
                <Button size="sm" variant="secondary" onClick={() => setConfirmId(null)}>Batal</Button>
                <Button size="sm" variant="danger" onClick={() => send({ intent: "category-delete", id: c.id })}>Hapus</Button>
              </div>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{c.name} <span className="font-normal text-muted">· {c.count} produk</span></span>
                <button type="button" disabled={i === 0} onClick={() => send({ intent: "category-move", id: c.id, position: String(i - 1) })} className="rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Naikkan"><ArrowUp className="size-4" /></button>
                <button type="button" disabled={i === categories.length - 1} onClick={() => send({ intent: "category-move", id: c.id, position: String(i + 1) })} className="rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Turunkan"><ArrowDown className="size-4" /></button>
                <button type="button" onClick={() => setEditing({ id: c.id, name: c.name })} className="rounded-lg p-1.5 text-muted hover:bg-ink/5" aria-label="Ubah nama"><Pencil className="size-4" /></button>
                <button type="button" onClick={() => setConfirmId(c.id)} className="rounded-lg p-1.5 text-muted hover:bg-bad-soft hover:text-bad" aria-label="Hapus kategori"><Trash2 className="size-4" /></button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
