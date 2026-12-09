import { and, asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { useEffect, useRef, useState } from "react";
import { data, Form, redirect, useFetcher, useNavigation, useSearchParams } from "react-router";
import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, FileText, GripVertical, Link2, Loader2, Pencil, Plus, Trash2, Upload, Video } from "lucide-react";
import { ImageUpload, uploadFile } from "~/components/Upload";
import { Alert, Badge, Button, Card, CardHeader, cx, Field, Input, LinkButton, Modal, Select, Switch, Textarea } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { fileSize, rupiah } from "~/lib/format";
import { appUrl } from "~/lib/host.server";
import { soldCount } from "~/lib/orders.server";
import { deleteProduct, saveLesson, saveProduct } from "~/lib/products.server";
import { createCategory, listCategories } from "~/lib/catalog.server";
import { typeLabel, WEEKDAYS } from "~/lib/products";
import { lessons, productFiles, products, type ProductSettings } from "~/lib/schema";
import type { Route } from "./+types/dash.product";
import { BRAND } from "~/lib/brand";

export const meta = ({ data }: Route.MetaArgs) => [{ title: `${data?.product.title ?? "Produk"} · ${BRAND.name}` }];

async function ownProduct(request: Request, env: Env, id: string) {
  const { store } = await requireStore(request, env);
  const product = await getDb(env).query.products.findFirst({ where: and(eq(products.id, id), eq(products.storeId, store.id)) });
  if (!product) throw new Response("Produk tidak ditemukan", { status: 404 });
  return { store, product };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store, product } = await ownProduct(request, env, params.id);
  const db = getDb(env);
  const [files, lessonList, sold, categoryList] = await Promise.all([
    db.select().from(productFiles).where(eq(productFiles.productId, product.id)).orderBy(asc(productFiles.createdAt)),
    db.select().from(lessons).where(eq(lessons.productId, product.id)).orderBy(asc(lessons.position)),
    soldCount(db, product.id),
    listCategories(db, store.id),
  ]);
  return {
    product,
    categories: categoryList,
    files,
    lessons: lessonList,
    sold,
    url: appUrl(env, `/p/${product.slug}`),
  };
}

const num = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/[^\d]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const str = (v: FormDataEntryValue | null, max = 2000) => String(v ?? "").trim().slice(0, max);

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store, product } = await ownProduct(request, env, params.id);
  const db = getDb(env);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "save") {
    const error = await saveProduct(db, store, product, {
      title: str(form.get("title"), 120),
      slug: str(form.get("slug")),
      tagline: str(form.get("tagline"), 160),
      description: str(form.get("description"), 8000),
      price: num(form.get("price")),
      comparePrice: num(form.get("comparePrice")),
      coverKey: str(form.get("coverKey")),
      published: form.get("published") === "on",
      thankYou: str(form.get("thankYou"), 500),
      salePrice: num(form.get("salePrice")),
      saleEndsAt: str(form.get("saleEndsAt"), 20),
      accessUrl: str(form.get("accessUrl"), 500),
      accessNote: str(form.get("accessNote"), 1000),
      eventAt: str(form.get("eventAt")),
      eventEndAt: str(form.get("eventEndAt"), 20),
      location: str(form.get("location"), 200),
      onlineUrl: str(form.get("onlineUrl"), 500),
      quota: num(form.get("quota")),
      durationMin: num(form.get("durationMin")),
      weekdays: form.getAll("weekdays").map(Number),
      times: str(form.get("times")).split(/[,\s]+/),
      daysAhead: num(form.get("daysAhead")),
      meetingUrl: str(form.get("meetingUrl"), 500),
      stock: str(form.get("stock")) === "" ? null : num(form.get("stock")),
      shippingFee: num(form.get("shippingFee")),
      watermark: form.get("watermark") === "on",
      certificate: form.get("certificate") === "on",
      suggested: str(form.get("suggested")).split(/[,\s]+/).map((x) => num(x)),
      categoryIds: form.getAll("categoryIds").map(String),
      featured: form.get("featured") === "on",
    });
    if (error) return data({ error }, { status: 400 });
    return { ok: true, savedAt: Date.now() };
  }

  if (intent === "category-create") {
    try {
      const category = await createCategory(db, store.id, str(form.get("name"), 40));
      return { category };
    } catch (e) {
      return data({ error: (e as Error).message }, { status: 400 });
    }
  }

  if (intent === "delete") {
    const error = await deleteProduct(env, db, store, product);
    if (error) return data({ error }, { status: 400 });
    return redirect("/dasbor/produk");
  }

  if (intent === "add-file") {
    const key = str(form.get("key"));
    if (!key.startsWith("files/")) return data({ error: "File tidak valid" }, { status: 400 });
    await db.insert(productFiles).values({ id: nanoid(12), productId: product.id, key, name: str(form.get("name"), 200), size: num(form.get("size")) });
    return { ok: true };
  }

  if (intent === "delete-file") {
    const f = await db.query.productFiles.findFirst({ where: and(eq(productFiles.id, str(form.get("fileId"))), eq(productFiles.productId, product.id)) });
    if (f) {
      await env.BUCKET.delete(f.key);
      await db.delete(productFiles).where(eq(productFiles.id, f.id));
    }
    return { ok: true };
  }

  if (intent === "lesson-save") {
    await saveLesson(db, product.id, str(form.get("lessonId")) || null, {
      section: str(form.get("section"), 120),
      title: str(form.get("title"), 160),
      content: str(form.get("content"), 20000),
      videoUrl: str(form.get("videoUrl"), 500),
      preview: form.get("preview") === "on",
    });
    return { ok: true, lessonSaved: true };
  }

  if (intent === "lesson-delete") {
    await db.delete(lessons).where(and(eq(lessons.id, str(form.get("lessonId"))), eq(lessons.productId, product.id)));
    return { ok: true };
  }

  if (intent === "lesson-move") {
    const list = await db.select({ id: lessons.id }).from(lessons).where(eq(lessons.productId, product.id)).orderBy(asc(lessons.position));
    const i = list.findIndex((l) => l.id === str(form.get("lessonId")));
    const j = i + (form.get("dir") === "up" ? -1 : 1);
    if (i >= 0 && j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      await db.batch(list.map((l, pos) => db.update(lessons).set({ position: pos }).where(eq(lessons.id, l.id))) as [never, ...never[]]);
    }
    return { ok: true };
  }

  return data({ error: "Aksi tidak dikenal" }, { status: 400 });
}

export default function ProductEditor({ loaderData, actionData }: Route.ComponentProps) {
  const { product: p, files, lessons: lessonList, sold, url } = loaderData;
  const s = p.settings;
  const nav = useNavigation();
  const saving = nav.state === "submitting" && nav.formData?.get("intent") === "save";
  const [cover, setCover] = useState(p.coverKey);
  const [published, setPublished] = useState(p.published);
  const [title, setTitle] = useState(p.title);
  const [price, setPrice] = useState(String(p.price));
  const [comparePrice, setComparePrice] = useState(p.comparePrice ? String(p.comparePrice) : "");
  const [params] = useSearchParams();
  const [savedFlash, setSavedFlash] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setCover(p.coverKey);
    setPublished(p.published);
    setTitle(p.title);
    setPrice(String(p.price));
    setComparePrice(p.comparePrice ? String(p.comparePrice) : "");
  }, [p.id, p.coverKey, p.published, p.title, p.price, p.comparePrice]);

  useEffect(() => {
    if (actionData && "savedAt" in actionData) {
      setSavedFlash(true);
      const t = setTimeout(() => setSavedFlash(false), 2200);
      return () => clearTimeout(t);
    }
  }, [actionData]);

  const error = actionData && "error" in actionData ? actionData.error : null;
  const isDonation = p.type === "donation";

  return (
    <div className="animate-rise">
      <div className="mb-4 flex items-center justify-between gap-3">
        <LinkButton to="/dasbor/produk" variant="ghost" size="sm" className="-ml-3"><ArrowLeft className="size-4" /> Produk</LinkButton>
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          Lihat halaman <ExternalLink className="size-3.5" />
        </a>
      </div>

      {params.get("baru") && !p.published && (
        <Alert tone="brand" className="mb-4">Produk dibuat sebagai draf. Lengkapi detailnya, lalu aktifkan <b>Tayangkan</b> supaya muncul di tokomu.</Alert>
      )}
      {error && <Alert tone="bad" className="mb-4 lg:hidden">{error}</Alert>}

      <Form method="post" id="product-form">
        <input type="hidden" name="intent" value="save" />
        <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader title="Info produk" desc={<Badge>{typeLabel(p.type)}</Badge>} />
              <div className="space-y-4 p-5">
                <Field label="Judul">
                  <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} />
                </Field>
                <Field label="Tagline singkat" hint="Satu kalimat yang muncul di kartu produk">
                  <Input name="tagline" defaultValue={p.tagline} maxLength={160} placeholder="mis. 50+ brush untuk lettering yang rapi" />
                </Field>
                <Field label="Deskripsi" hint="Ceritakan manfaatnya. Pisahkan paragraf dengan baris kosong.">
                  <Textarea name="description" defaultValue={p.description} rows={7} maxLength={8000} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={isDonation ? "Nominal minimal" : "Harga"} hint={isDonation ? undefined : "Isi 0 untuk produk gratis"}>
                    <Input name="price" inputMode="numeric" prefix="Rp" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} required />
                  </Field>
                  {!isDonation && (
                    <Field label="Harga coret (opsional)" hint="Ditampilkan dicoret sebagai harga normal">
                      <Input
                        name="comparePrice"
                        inputMode="numeric"
                        prefix="Rp"
                        value={comparePrice}
                        onChange={(e) => setComparePrice(e.target.value.replace(/\D/g, ""))}
                      />
                    </Field>
                  )}
                </div>
              </div>
            </Card>

            <CategoryPicker categories={loaderData.categories} initial={p.categoryIds} featured={p.featured} productId={p.id} />

            <TypeSettings type={p.type} s={s} />
            {!isDonation && <SalesSettings s={s} />}

            <Card>
              <CardHeader title="Pesan terima kasih" desc="Ditampilkan ke pembeli setelah pembayaran dikonfirmasi, juga dikirim lewat email" />
              <div className="p-5">
                <Textarea name="thankYou" defaultValue={s.thankYou ?? ""} rows={3} maxLength={500} placeholder="Terima kasih sudah mendukung! Kalau ada pertanyaan, DM aku di Instagram ya." />
              </div>
            </Card>
          </div>

          <div className="min-w-0 space-y-6">
            <div className="space-y-6 lg:sticky lg:top-6">
              <Card className="p-5">
                <Switch name="published" checked={published} onChange={setPublished} label="Tayangkan" desc={published ? "Tampil di tokomu" : "Hanya kamu yang bisa lihat"} />
                <div className="mt-4 border-t border-line pt-4">
                  {error && <Alert tone="bad" className="mb-3">{error}</Alert>}
                  <Button className="w-full" loading={saving}>{savedFlash ? "Tersimpan ✓" : "Simpan perubahan"}</Button>
                </div>
                <p className="mt-3 text-center text-xs text-muted">{sold} terjual{s.quota ? ` · kuota ${s.quota}` : ""}{p.type === "physical" && s.stock != null ? ` · stok ${s.stock}` : ""}</p>
              </Card>

              <Card className="p-5">
                <p className="mb-2 text-[13px] font-semibold text-ink-2">Gambar sampul</p>
                <ImageUpload name="coverKey" value={cover} onChange={setCover} aspect="aspect-[16/10]" label="Upload sampul (16:10)" />
                <Field label="Link produk" className="mt-4" hint={<span className="break-all">{url.replace(/\/p\/.*/, "")}/p/…</span>}>
                  <Input name="slug" defaultValue={p.slug} prefix="/p/" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
                </Field>
              </Card>

              <MiniPreview title={title} price={Number(price) || 0} cover={cover} isDonation={isDonation} compare={Number(comparePrice) || null} />
            </div>
          </div>
        </div>
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 mt-4 rounded-2xl border border-line bg-card/95 p-3 shadow-lg backdrop-blur lg:hidden">
          <Button className="w-full" loading={saving}>{savedFlash ? "Tersimpan ✓" : "Simpan perubahan"}</Button>
        </div>
      </Form>

      {p.type === "digital" && <FilesManager files={files} />}
      {p.type === "course" && <LessonsManager lessons={lessonList} />}

      <Card className="mt-6 border-bad/20">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="font-bold">Hapus produk</p>
            <p className="text-sm text-muted">Produk yang sudah punya order hanya bisa dijadikan draf.</p>
          </div>
          <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" /> Hapus</Button>
        </div>
      </Card>
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Hapus produk ini?">
        <p className="text-sm text-muted">“{p.title}” beserta file dan materinya akan dihapus permanen.</p>
        <Form method="post" className="mt-5 flex justify-end gap-2" onSubmit={() => setConfirmDelete(false)}>
          <Button type="button" variant="secondary" onClick={() => setConfirmDelete(false)}>Batal</Button>
          <Button name="intent" value="delete" className="bg-bad hover:bg-bad">Ya, hapus</Button>
        </Form>
      </Modal>
    </div>
  );
}

function CategoryPicker({ categories, initial, featured: initialFeatured, productId }: { categories: { id: string; name: string }[]; initial: string[]; featured: boolean; productId: string }) {
  const [selected, setSelected] = useState(initial);
  const [featured, setFeatured] = useState(initialFeatured);
  const [name, setName] = useState("");
  const fetcher = useFetcher<{ category?: { id: string }; error?: string }>();

  useEffect(() => {
    setSelected(initial);
    setFeatured(initialFeatured);
  }, [productId]);

  useEffect(() => {
    const id = fetcher.data?.category?.id;
    if (fetcher.state === "idle" && id) {
      setSelected((s) => (s.includes(id) ? s : [...s, id]));
      setName("");
    }
  }, [fetcher.state, fetcher.data]);

  function addCategory() {
    if (!name.trim()) return;
    fetcher.submit({ intent: "category-create", name }, { method: "post" });
  }

  return (
    <Card>
      <CardHeader title="Kategori & sorotan" desc="Dipakai untuk filter dan urutan di katalog toko" />
      <div className="p-5">
        {selected.map((id) => <input key={id} type="hidden" name="categoryIds" value={id} />)}
        {categories.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => {
              const on = selected.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSelected(on ? selected.filter((x) => x !== c.id) : [...selected, c.id])}
                  className={cx("max-w-full truncate rounded-full border px-3 py-1 text-xs font-semibold transition", on ? "border-ink bg-ink text-white" : "border-line text-muted hover:border-line-2 hover:text-ink")}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted">Kelompokkan produk supaya pembeli mudah memfilter di katalog toko.</p>
        )}
        <div className="mt-3 flex gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCategory();
              }
            }}
            placeholder="Kategori baru"
            maxLength={40}
            aria-label="Nama kategori baru"
          />
          <Button type="button" variant="secondary" size="sm" className="shrink-0" loading={fetcher.state !== "idle"} onClick={addCategory}><Plus className="size-4" /></Button>
        </div>
        {fetcher.data?.error && <p className="mt-2 text-xs text-bad">{fetcher.data.error}</p>}
        <div className="mt-4 border-t border-line pt-3">
          <Switch name="featured" checked={featured} onChange={setFeatured} label="Produk unggulan" desc="Tampil paling atas di katalog" />
        </div>
      </div>
    </Card>
  );
}

function MiniPreview({ title, price, cover, isDonation, compare }: { title: string; price: number; cover: string | null; isDonation: boolean; compare: number | null }) {
  return (
    <div className="hidden lg:block">
      <p className="mb-2 text-center text-xs font-semibold tracking-wide text-muted uppercase">Pratinjau kartu</p>
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 shadow-sm">
        <div className="size-14 shrink-0 overflow-hidden rounded-xl bg-paper">{cover && <img src={`/media/${cover}`} alt="" className="size-full object-cover" />}</div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{title || "Judul produk"}</p>
          <p className="text-sm">
            {isDonation ? `Mulai ${rupiah(price)}` : rupiah(price)}
            {compare && compare > price ? <span className="ml-1.5 text-xs text-muted line-through">{rupiah(compare)}</span> : null}
          </p>
        </div>
      </div>
    </div>
  );
}

function SalesSettings({ s }: { s: ProductSettings }) {
  return (
    <Card>
      <CardHeader title="Promosi" desc="Flash sale dengan hitung mundur" />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Harga flash sale (opsional)" hint="Berlaku otomatis sampai waktu berakhir, dengan hitung mundur">
          <Input name="salePrice" inputMode="numeric" prefix="Rp" defaultValue={s.salePrice ?? ""} />
        </Field>
        <Field label="Flash sale berakhir (WIB)">
          <Input name="saleEndsAt" type="datetime-local" defaultValue={s.saleEndsAt ?? ""} />
        </Field>
      </div>
    </Card>
  );
}

function ToggleField({ name, label, desc, defaultChecked }: { name: string; label: string; desc: string; defaultChecked: boolean }) {
  const [v, setV] = useState(defaultChecked);
  return <Switch name={name} checked={v} onChange={setV} label={label} desc={desc} />;
}

function TypeSettings({ type, s }: { type: string; s: ProductSettings }) {
  const [weekdays, setWeekdays] = useState<number[]>(s.weekdays ?? [1, 2, 3, 4, 5]);
  if (type === "digital")
    return (
      <Card className="p-5">
        <ToggleField name="watermark" defaultChecked={Boolean(s.watermark)} label="Watermark PDF otomatis" desc="Setiap file PDF yang diunduh diberi nama, email, dan kode order pembeli di tiap halaman. Mencegah file disebar." />
      </Card>
    );
  if (type === "course")
    return (
      <Card className="p-5">
        <ToggleField name="certificate" defaultChecked={s.certificate !== false} label="Sertifikat kelulusan" desc="Pembeli bisa mengunduh sertifikat setelah menyelesaikan semua materi" />
      </Card>
    );
  if (type === "link")
    return (
      <Card>
        <CardHeader title="Akses yang diberikan" desc="Hanya terlihat oleh pembeli setelah pembayaran dikonfirmasi" />
        <div className="space-y-4 p-5">
          <Field label="Link akses">
            <Input name="accessUrl" type="url" prefix={<Link2 className="size-4" />} defaultValue={s.accessUrl ?? ""} placeholder="https://chat.whatsapp.com/…" required />
          </Field>
          <Field label="Instruksi tambahan (opsional)">
            <Textarea name="accessNote" defaultValue={s.accessNote ?? ""} rows={3} placeholder="Password Notion: belajar2026" />
          </Field>
        </div>
      </Card>
    );
  if (type === "event")
    return (
      <Card>
        <CardHeader title="Detail event" />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Mulai (WIB)">
            <Input name="eventAt" type="datetime-local" defaultValue={s.eventAt ?? ""} required />
          </Field>
          <Field label="Selesai (opsional)">
            <Input name="eventEndAt" type="datetime-local" defaultValue={s.eventEndAt ?? ""} />
          </Field>
          <Field label="Lokasi" hint="Nama tempat, atau 'Online via Zoom'">
            <Input name="location" defaultValue={s.location ?? ""} placeholder="Online via Zoom" />
          </Field>
          <Field label="Kuota peserta" hint="Kosongkan jika tanpa batas">
            <Input name="quota" inputMode="numeric" defaultValue={s.quota ?? ""} />
          </Field>
          <Field label="Link meeting (rahasia)" hint="Hanya terlihat oleh pembeli yang sudah lunas" className="sm:col-span-2">
            <Input name="onlineUrl" type="url" prefix={<Link2 className="size-4" />} defaultValue={s.onlineUrl ?? ""} placeholder="https://zoom.us/j/…" />
          </Field>
        </div>
      </Card>
    );
  if (type === "booking")
    return (
      <Card>
        <CardHeader title="Jadwal tersedia" desc="Pembeli memilih tanggal dan jam. Slot yang sudah dipesan otomatis tertutup." />
        <div className="space-y-5 p-5">
          <div>
            <span className="mb-2 block text-[13px] font-semibold text-ink-2">Hari buka</span>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d, i) => (
                <label key={d} className={cx("cursor-pointer rounded-xl border px-3.5 py-2 text-sm font-semibold transition select-none", weekdays.includes(i) ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-muted")}>
                  <input type="checkbox" name="weekdays" value={i} className="sr-only" checked={weekdays.includes(i)} onChange={(e) => setWeekdays(e.target.checked ? [...weekdays, i] : weekdays.filter((x) => x !== i))} />
                  {d}
                </label>
              ))}
            </div>
          </div>
          <Field label="Jam mulai tiap sesi (WIB)" hint="Pisahkan dengan koma, mis. 09:00, 13:00, 19:30">
            <Input name="times" defaultValue={(s.times ?? []).join(", ")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Durasi sesi">
              <Select name="durationMin" defaultValue={String(s.durationMin ?? 60)}>
                {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} menit</option>)}
              </Select>
            </Field>
            <Field label="Bisa dipesan sampai">
              <Select name="daysAhead" defaultValue={String(s.daysAhead ?? 14)}>
                {[7, 14, 30, 60].map((m) => <option key={m} value={m}>{m} hari ke depan</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Link meeting (opsional)" hint="Dikirim ke pembeli setelah lunas">
            <Input name="meetingUrl" type="url" prefix={<Link2 className="size-4" />} defaultValue={s.meetingUrl ?? ""} placeholder="https://meet.google.com/…" />
          </Field>
        </div>
      </Card>
    );
  if (type === "physical")
    return (
      <Card>
        <CardHeader title="Stok & pengiriman" />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Stok" hint="Kosongkan jika tidak dibatasi">
            <Input name="stock" inputMode="numeric" defaultValue={s.stock ?? ""} />
          </Field>
          <Field label="Ongkir flat per order" hint="Pakai 0 untuk gratis ongkir">
            <Input name="shippingFee" inputMode="numeric" prefix="Rp" defaultValue={s.shippingFee ?? 0} />
          </Field>
        </div>
      </Card>
    );
  if (type === "donation")
    return (
      <Card>
        <CardHeader title="Pilihan nominal" desc="Tombol cepat untuk pendukung. Mereka tetap bisa isi nominal sendiri." />
        <div className="p-5">
          <Field label="Nominal pilihan" hint="Pisahkan dengan koma, mis. 10000, 25000, 50000">
            <Input name="suggested" defaultValue={(s.suggested ?? []).join(", ")} />
          </Field>
        </div>
      </Card>
    );
  return null;
}

function FilesManager({ files }: { files: Route.ComponentProps["loaderData"]["files"] }) {
  const fetcher = useFetcher();
  const ref = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onPick(list: FileList) {
    setError(null);
    for (const f of Array.from(list)) {
      setUploading(f.name);
      try {
        const up = await uploadFile(f, "file");
        await fetcher.submit({ intent: "add-file", key: up.key, name: up.name, size: String(up.size) }, { method: "post" });
      } catch (e) {
        setError(`${f.name}: ${(e as Error).message}`);
      }
    }
    setUploading(null);
  }

  return (
    <Card className="mt-6">
      <CardHeader
        title="File yang dijual"
        desc="Pembeli bisa mengunduh setelah pembayaran dikonfirmasi. Maks 95 MB per file."
        action={
          <Button size="sm" variant="secondary" onClick={() => ref.current?.click()} loading={!!uploading}>
            <Upload className="size-4" /> Upload
          </Button>
        }
      />
      <input ref={ref} type="file" multiple hidden onChange={(e) => e.target.files && onPick(e.target.files)} />
      {error && <Alert tone="bad" className="m-5 mb-0">{error}</Alert>}
      {files.length === 0 && !uploading ? (
        <button type="button" onClick={() => ref.current?.click()} className="m-5 flex w-[calc(100%-2.5rem)] flex-col items-center rounded-2xl border-2 border-dashed border-line-2 px-4 py-8 text-center text-sm text-muted hover:border-ink">
          <Upload className="mb-2 size-5" /> Upload file pertama (PDF, ZIP, PSD, apa saja)
        </button>
      ) : (
        <ul className="divide-y divide-line">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-5 py-3">
              <FileText className="size-5 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{f.name}</p>
                <p className="text-xs text-muted">{fileSize(f.size)}</p>
              </div>
              <fetcher.Form method="post">
                <input type="hidden" name="intent" value="delete-file" />
                <input type="hidden" name="fileId" value={f.id} />
                <button className="rounded-lg p-2 text-muted hover:bg-bad-soft hover:text-bad" aria-label="Hapus file"><Trash2 className="size-4" /></button>
              </fetcher.Form>
            </li>
          ))}
          {uploading && (
            <li className="flex items-center gap-3 px-5 py-3 text-sm text-muted">
              <Loader2 className="size-5 shrink-0 animate-spin" /> <span className="min-w-0 flex-1 truncate">Mengunggah {uploading}…</span>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

type Lesson = Route.ComponentProps["loaderData"]["lessons"][number];

function LessonsManager({ lessons: list }: { lessons: Lesson[] }) {
  const [editing, setEditing] = useState<Lesson | "new" | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const fetcher = useFetcher<{ ok?: boolean; lessonSaved?: boolean; error?: string }>();
  const mover = useFetcher();

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data && "lessonSaved" in fetcher.data) {
      setEditing(null);
      setConfirmingDelete(false);
    }
  }, [fetcher.state, fetcher.data]);

  const current = editing === "new" ? null : editing;
  let lastSection = "";

  return (
    <Card className="mt-6">
      <CardHeader
        title="Materi kelas"
        desc={`${list.length} materi · tandai “Pratinjau gratis” agar calon pembeli bisa mencicipi`}
        action={<Button size="sm" variant="secondary" onClick={() => { setConfirmingDelete(false); setEditing("new"); }}><Plus className="size-4" /> Materi</Button>}
      />
      {list.length === 0 ? (
        <p className="p-5 text-sm text-muted">Belum ada materi. Tambahkan bab pertama, misalnya “Perkenalan”.</p>
      ) : (
        <ul>
          {list.map((l, i) => {
            const header = l.section && l.section !== lastSection ? l.section : null;
            if (l.section) lastSection = l.section;
            return (
              <li key={l.id}>
                {header && <p className="border-t border-line bg-paper/60 px-5 py-2 text-xs font-bold tracking-wide text-muted uppercase">{header}</p>}
                <div className="flex items-center gap-3 border-t border-line px-5 py-3">
                  <GripVertical className="size-4 shrink-0 text-line-2" />
                  {l.videoUrl ? <Video className="size-4 shrink-0 text-muted" /> : <FileText className="size-4 shrink-0 text-muted" />}
                  <p className="min-w-0 flex-1 truncate text-sm font-semibold">{l.title}</p>
                  {l.preview && <Badge tone="brand">Pratinjau</Badge>}
                  <div className="flex shrink-0">
                    {(["up", "down"] as const).map((dir) => (
                      <button
                        type="button"
                        key={dir}
                        disabled={(dir === "up" && i === 0) || (dir === "down" && i === list.length - 1)}
                        onClick={() => mover.submit({ intent: "lesson-move", lessonId: l.id, dir }, { method: "post" })}
                        className="rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30"
                        aria-label={dir === "up" ? "Naikkan" : "Turunkan"}
                      >
                        {dir === "up" ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}
                      </button>
                    ))}
                    <button type="button" onClick={() => { setConfirmingDelete(false); setEditing(l); }} className="rounded-lg p-1.5 text-muted hover:bg-ink/5" aria-label="Edit"><Pencil className="size-4" /></button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={editing !== null} onClose={() => { setConfirmingDelete(false); setEditing(null); }} title={current ? "Edit materi" : "Materi baru"} wide>
        <fetcher.Form method="post" className="space-y-4" key={current?.id ?? "new"}>
          <input type="hidden" name="intent" value="lesson-save" />
          <input type="hidden" name="lessonId" value={current?.id ?? ""} />
          {fetcher.data?.error && <Alert tone="bad">{fetcher.data.error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bab / bagian" hint="Materi dengan bab sama dikelompokkan">
              <Input name="section" defaultValue={current?.section ?? list.at(-1)?.section ?? ""} placeholder="Bab 1: Dasar" />
            </Field>
            <Field label="Judul materi">
              <Input name="title" defaultValue={current?.title ?? ""} required />
            </Field>
          </div>
          <Field label="Link video (YouTube / Vimeo)" hint="Gunakan video unlisted agar tidak tersebar">
            <Input name="videoUrl" type="url" prefix={<Video className="size-4" />} defaultValue={current?.videoUrl ?? ""} placeholder="https://youtu.be/…" />
          </Field>
          <Field label="Isi materi">
            <Textarea name="content" defaultValue={current?.content ?? ""} rows={8} />
          </Field>
          <PreviewSwitch defaultChecked={current?.preview ?? false} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            {current ? (
              confirmingDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-bad">Hapus materi ini?</span>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-bad hover:bg-bad"
                    onClick={() => {
                      mover.submit({ intent: "lesson-delete", lessonId: current.id }, { method: "post" });
                      setConfirmingDelete(false);
                      setEditing(null);
                    }}
                  >
                    Ya, hapus
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingDelete(false)}>Batal</Button>
                </div>
              ) : (
                <Button type="button" variant="danger" size="sm" onClick={() => setConfirmingDelete(true)}>
                  <Trash2 className="size-4" /> Hapus
                </Button>
              )
            ) : <span />}
            <Button loading={fetcher.state !== "idle"}>Simpan materi</Button>
          </div>
        </fetcher.Form>
      </Modal>
    </Card>
  );
}

function PreviewSwitch({ defaultChecked }: { defaultChecked: boolean }) {
  const [v, setV] = useState(defaultChecked);
  return <Switch name="preview" checked={v} onChange={setV} label="Pratinjau gratis" desc="Bisa ditonton tanpa membeli" />;
}
