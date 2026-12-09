import { and, asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { useEffect, useMemo, useState } from "react";
import { data, Form, redirect, useFetcher, useNavigation, useSubmit } from "react-router";
import {
  ArrowLeft, ArrowRight, CalendarClock, Check, Copy, ExternalLink, FileDown, FileUp, GraduationCap, HeartHandshake, KeyRound,
  Link2, Loader2, Package, PartyPopper, QrCode, Share2, Ticket, Wallet, type LucideIcon,
} from "lucide-react";
import { QrisUploader } from "~/components/QrisUploader";
import { SocialIcon, StorePage, type StoreView } from "~/components/store/StorePage";
import { ImageUpload, uploadFile } from "~/components/Upload";
import { Alert, Button, cx, Field, Input, Logo, Textarea } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { safeUrl } from "~/lib/blocks";
import { getDb } from "~/lib/db.server";
import { mediaKey, sanitizeTheme } from "~/lib/design";
import { fileSize, rupiah } from "~/lib/format";
import { appUrl } from "~/lib/host.server";
import { PRODUCT_DEFAULTS, PRODUCT_TYPES } from "~/lib/products";
import { createProduct, publishBlocker } from "~/lib/products.server";
import { qrSvg } from "~/lib/qr.server";
import { productFiles, products, stores, type ProductType } from "~/lib/schema";
import { toProductView, toStoreView } from "~/lib/storefront.server";
import { TEMPLATES } from "~/lib/templates";
import { getPreset } from "~/lib/themes";
import type { Route } from "./+types/setup";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Siapkan toko · ${BRAND.name}` }, { name: "robots", content: "noindex, nofollow" }];

const STEPS = ["Profil", "Gaya", "Produk", "Pembayaran", "Bagikan"];
const ICONS: Record<string, LucideIcon> = { FileDown, GraduationCap, KeyRound, Ticket, CalendarClock, Package, HeartHandshake };
const ACCENTS = ["#17140f", "#ff5b24", "#e11d48", "#7c3aed", "#2563eb", "#0d9488", "#16a34a"];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  if (store.setupStep >= 99) throw redirect("/dasbor");
  const list = await getDb(env).select().from(products).where(eq(products.storeId, store.id)).orderBy(asc(products.createdAt));
  const url = appUrl(env);
  return {
    step: Math.min(store.setupStep, STEPS.length - 1),
    view: toStoreView(store),
    products: Object.fromEntries(list.map((p) => [p.id, toProductView(p)])),
    published: list.filter((p) => p.published).map((p) => p.title),
    qris: store.qrisMerchant,
    branding: true,
    url,
    qr: await qrSvg(url),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const db = getDb(env);
  const f = await request.formData();
  const intent = String(f.get("intent"));
  const go = (step: number) => db.update(stores).set({ setupStep: step }).where(eq(stores.id, store.id));
  const str = (k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);

  if (intent === "back") {
    await go(Math.max(0, store.setupStep - 1));
    return { ok: true };
  }
  if (intent === "profile") {
    const name = str("name", 60);
    if (!name) return data({ error: "Nama toko wajib diisi" }, { status: 400 });
    const socials = { ...store.socials };
    for (const k of ["instagram", "tiktok", "whatsapp"]) {
      const v = str(k, 200);
      if (v) socials[k] = v;
      else delete socials[k];
    }
    await db.update(stores).set({ name, bio: str("bio", 300), avatarKey: mediaKey(str("avatarKey", 100)) ?? null, socials, setupStep: 1 }).where(eq(stores.id, store.id));
    return { ok: true };
  }
  if (intent === "style") {
    const tpl = TEMPLATES.find((t) => t.id === str("template", 20)) ?? TEMPLATES[0];
    const theme = sanitizeTheme({ ...tpl.theme, accent: str("accent", 7) || undefined });
    const list = await db.select({ id: products.id, type: products.type }).from(products).where(eq(products.storeId, store.id));
    await db.update(stores).set({ theme, blocks: tpl.build(list), setupStep: 2 }).where(eq(stores.id, store.id));
    return { ok: true };
  }
  if (intent === "product") {
    const type = str("type", 20) as ProductType;
    if (!Object.hasOwn(PRODUCT_DEFAULTS, type)) return data({ error: "Pilih jenis produk" }, { status: 400 });
    const title = str("title", 120);
    const price = Number(str("price", 12).replace(/\D/g, ""));
    if (!title) return data({ error: "Nama produk wajib diisi" }, { status: 400 });
    if (!(price >= 1000)) return data({ error: "Harga minimal Rp1.000" }, { status: 400 });
    const settings: Record<string, unknown> = {};
    if (type === "link") {
      const raw = str("accessUrl", 500);
      const url = raw ? safeUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : null;
      if (!url) return data({ error: "Isi link akses yang valid (https://…)" }, { status: 400 });
      settings.accessUrl = url;
    }
    const hasBlocks = store.blocks.some((b) => b.type === "product");
    const id = await createProduct(db, store, type, { title, price, settings, blockStyle: hasBlocks ? "card" : "featured" });
    const key = str("fileKey", 100);
    if (type === "digital" && key.startsWith("files/")) {
      await db.insert(productFiles).values({ id: nanoid(12), productId: id, key, name: str("fileName", 200) || "file", size: Number(str("fileSize", 12)) || 0 });
    }
    const product = await db.query.products.findFirst({ where: and(eq(products.id, id), eq(products.storeId, store.id)) });
    if (product && !(await publishBlocker(db, product.type, product.id, product.settings))) {
      await db.update(products).set({ published: true }).where(eq(products.id, id));
    }
    await go(3);
    return { ok: true };
  }
  if (intent === "skip") {
    await go(Math.min(STEPS.length - 1, store.setupStep + 1));
    return { ok: true };
  }
  if (intent === "finish") {
    await go(99);
    throw redirect(f.get("next") === "design" ? "/dasbor/tampilan" : "/dasbor?welcome=1");
  }
  return data({ error: "Aksi tidak dikenal" }, { status: 400 });
}

export default function Setup({ loaderData: d, actionData }: Route.ComponentProps) {
  const [preview, setPreview] = useState<StoreView>(d.view);
  useEffect(() => setPreview(d.view), [d.view]);
  const error = actionData && "error" in actionData ? actionData.error : null;

  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-20 border-b border-line bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-5 py-3">
          <Logo />
          <ol className="hidden flex-1 items-center justify-center gap-1 md:flex">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-1">
                <span className={cx("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", i === d.step ? "bg-ink text-white" : i < d.step ? "text-ok" : "text-muted")}>
                  <span className={cx("grid size-4 place-items-center rounded-full text-[10px]", i < d.step ? "bg-ok text-white" : i === d.step ? "bg-white text-ink" : "bg-line")}>{i < d.step ? <Check className="size-3" /> : i + 1}</span>
                  {s}
                </span>
                {i < STEPS.length - 1 && <span className="h-px w-5 bg-line-2" />}
              </li>
            ))}
          </ol>
          <span className="ml-auto text-xs font-semibold text-muted md:hidden">Langkah {d.step + 1}/{STEPS.length}</span>
          {d.step < STEPS.length - 1 && (
            <Form method="post">
              <input type="hidden" name="intent" value="finish" />
              <button className="text-xs font-semibold text-muted hover:text-ink">Lewati semua</button>
            </Form>
          )}
        </div>
        <div className="h-1 bg-line md:hidden"><div className="h-full bg-brand transition-all" style={{ width: `${((d.step + 1) / STEPS.length) * 100}%` }} /></div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-8 lg:grid-cols-[1fr_400px] lg:py-12">
        <div key={d.step} className="min-w-0 animate-rise">
          {error && <Alert tone="bad" className="mb-5">{error}</Alert>}
          {d.step === 0 && <ProfileStep d={d} onPreview={setPreview} />}
          {d.step === 1 && <StyleStep d={d} onPreview={setPreview} />}
          {d.step === 2 && <ProductStep d={d} />}
          {d.step === 3 && <PaymentStep d={d} />}
          {d.step === 4 && <ShareStep d={d} />}
        </div>
        <aside className="hidden lg:block">
          <div className="sticky top-24">
            <p className="mb-3 text-center text-xs font-semibold tracking-wide text-muted uppercase">Pratinjau langsung</p>
            <div className="mx-auto h-[700px] w-[350px] overflow-hidden rounded-[46px] border-[10px] border-ink bg-ink shadow-2xl">
              <div className="h-full overflow-y-auto rounded-[36px] [scrollbar-width:none]">
                <StorePage preview store={preview} products={d.products} branding={d.branding} />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

type D = Route.ComponentProps["loaderData"];

function StepHead({ n, title, desc }: { n: number; title: string; desc: string }) {
  return (
    <div className="mb-8">
      <p className="text-sm font-semibold text-brand">Langkah {n + 1} dari {STEPS.length}</p>
      <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 max-w-lg text-muted">{desc}</p>
    </div>
  );
}

function Nav({ next = "Lanjut", skip, back = true, disabled }: { next?: string; skip?: boolean; back?: boolean; disabled?: boolean }) {
  const nav = useNavigation();
  const busy = nav.state !== "idle";
  const submit = useSubmit();
  return (
    <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-line pt-6">
      {back && (
        <Button type="button" variant="ghost" onClick={() => submit({ intent: "back" }, { method: "post" })}>
          <ArrowLeft className="size-4" /> Kembali
        </Button>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-3">
        {skip && (
          <Button type="button" variant="ghost" onClick={() => submit({ intent: "skip" }, { method: "post" })}>Nanti saja</Button>
        )}
        <Button size="lg" loading={busy && nav.formData?.get("intent") !== "back"} disabled={disabled}>
          {next} <ArrowRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function ProfileStep({ d, onPreview }: { d: D; onPreview: (v: StoreView) => void }) {
  const [v, setV] = useState({ name: d.view.name, bio: d.view.bio, avatarKey: d.view.avatarKey, instagram: d.view.socials.instagram ?? "", tiktok: d.view.socials.tiktok ?? "", whatsapp: d.view.socials.whatsapp ?? "" });
  useEffect(() => {
    onPreview({ ...d.view, name: v.name || "Nama tokomu", bio: v.bio, avatarKey: v.avatarKey, socials: { ...d.view.socials, instagram: v.instagram, tiktok: v.tiktok, whatsapp: v.whatsapp } });
  }, [v]);
  const bioIdeas = ["Ilustrator & pembuat template. Bantu kamu tampil lebih rapi di sosmed ✨", "Kelas & konsultasi untuk kamu yang baru mulai jualan online.", "Produk handmade dari Bandung. Dikirim ke seluruh Indonesia 📦"];
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="profile" />
      <StepHead n={0} title="Kenalkan dirimu" desc="Pembeli lebih percaya pada toko yang jelas pemiliknya. Foto dan bio singkat sudah cukup." />
      <div className="flex items-center gap-5">
        <ImageUpload name="avatarKey" value={v.avatarKey} onChange={(k) => setV({ ...v, avatarKey: k })} round className="w-24 shrink-0" label="Foto profil" />
        <div className="text-sm text-muted">
          <p className="font-semibold text-ink">Foto profil atau logo</p>
          Persegi, minimal 400×400 px. Wajah yang tersenyum biasanya paling banyak diklik.
        </div>
      </div>
      <div className="mt-6 space-y-5">
        <Field label="Nama toko">
          <Input name="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required maxLength={60} />
        </Field>
        <Field label="Bio singkat" hint={`${v.bio.length}/300`}>
          <Textarea name="bio" value={v.bio} onChange={(e) => setV({ ...v, bio: e.target.value })} rows={3} maxLength={300} placeholder="Siapa kamu dan apa yang kamu jual?" />
        </Field>
        {!v.bio && (
          <div className="-mt-2 flex flex-wrap gap-2">
            {bioIdeas.map((b) => (
              <button type="button" key={b} onClick={() => setV({ ...v, bio: b })} className="rounded-full border border-line-2 bg-card px-3 py-1.5 text-left text-xs text-ink-2 hover:border-ink">{b}</button>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            name="instagram"
            value={v.instagram}
            onChange={(e) => setV({ ...v, instagram: e.target.value })}
            aria-label="Instagram"
            prefix={<span title="Instagram" className="grid size-5 place-items-center"><SocialIcon name="instagram" className="size-[18px]" /></span>}
            placeholder="Instagram"
          />
          <Input
            name="tiktok"
            value={v.tiktok}
            onChange={(e) => setV({ ...v, tiktok: e.target.value })}
            aria-label="TikTok"
            prefix={<span title="TikTok" className="grid size-5 place-items-center"><SocialIcon name="tiktok" className="size-[18px]" /></span>}
            placeholder="TikTok"
          />
          <Input
            name="whatsapp"
            value={v.whatsapp}
            onChange={(e) => setV({ ...v, whatsapp: e.target.value })}
            aria-label="WhatsApp"
            prefix={<span title="WhatsApp" className="grid size-5 place-items-center"><SocialIcon name="whatsapp" className="size-[18px]" /></span>}
            placeholder="0812…"
            inputMode="tel"
          />
        </div>
      </div>
      <Nav back={false} />
    </Form>
  );
}

function StyleStep({ d, onPreview }: { d: D; onPreview: (v: StoreView) => void }) {
  const [tid, setTid] = useState(TEMPLATES[0].id);
  const [accent, setAccent] = useState("");
  const list = useMemo(() => Object.values(d.products), [d.products]);
  const tpl = TEMPLATES.find((t) => t.id === tid)!;
  useEffect(() => {
    onPreview({ ...d.view, theme: { ...tpl.theme, accent: accent || undefined }, blocks: tpl.build(list).concat(list.length ? [] : sampleBlocks()) });
  }, [tid, accent]);
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="style" />
      <input type="hidden" name="template" value={tid} />
      <input type="hidden" name="accent" value={accent} />
      <StepHead n={1} title="Pilih gaya tokomu" desc="Setiap gaya sudah lengkap dengan susunan blok yang cocok. Detailnya bisa diubah kapan saja di menu Tampilan." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TEMPLATES.map((t) => {
          const p = getPreset(t.theme.preset);
          return (
            <button
              type="button"
              key={t.id}
              onClick={() => setTid(t.id)}
              className={cx("overflow-hidden rounded-2xl border-2 bg-card text-left transition", tid === t.id ? "border-ink shadow-lg" : "border-line hover:border-line-2")}
            >
              <div
                className="flex h-24 flex-col items-center justify-center gap-1.5 p-3"
                style={{ background: t.theme.bg?.kind === "gradient" ? `linear-gradient(${t.theme.bg.angle}deg, ${t.theme.bg.from}, ${t.theme.bg.to})` : t.theme.bg?.kind === "color" ? t.theme.bg.color : p.bg }}
              >
                <span className="size-6 rounded-full" style={{ background: accent || t.theme.accent || p.accent }} />
                <span className="h-2.5 w-24 rounded-full opacity-90" style={{ background: p.surface, border: `1px solid ${p.border}` }} />
                <span className="h-2.5 w-24" style={{ background: accent || t.theme.accent || p.accent, borderRadius: t.theme.button === "square" ? 2 : 99 }} />
              </div>
              <div className="px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-sm font-bold" style={{ fontFamily: t.theme.headingFont }}>
                  {t.name} {t.isNew && <span className="rounded-full bg-brand-soft px-1.5 font-sans text-[10px] font-bold text-brand-ink">Baru</span>}
                </p>
                <p className="mt-0.5 text-xs text-muted">{t.desc}</p>
              </div>
            </button>
          );
        })}
      </div>
      <p className="mt-6 mb-2 text-[13px] font-semibold text-ink-2">Warna aksen</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setAccent("")} className={cx("h-8 rounded-full border-2 px-3 text-xs font-semibold", !accent ? "border-ink" : "border-line")}>Bawaan</button>
        {ACCENTS.map((c) => (
          <button type="button" key={c} onClick={() => setAccent(c)} aria-label={c} className={cx("size-8 rounded-full border-2 transition", accent === c ? "scale-110 border-ink" : "border-white shadow")} style={{ background: c }} />
        ))}
      </div>
      <Nav />
    </Form>
  );
}

function sampleBlocks() {
  return [{ id: "sample", type: "link" as const, title: "Produk pertamamu akan muncul di sini", url: "", emoji: "🛍️" }];
}

function ProductStep({ d }: { d: D }) {
  const [type, setType] = useState<ProductType>("digital");
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [file, setFile] = useState<{ key: string; name: string; size: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const def = PRODUCT_DEFAULTS[type];
  const existing = d.published.length;

  async function pick(f: File) {
    setUploading(true);
    setUploadError(null);
    try {
      setFile(await uploadFile(f, "file"));
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  const needsDetail = !["digital", "link", "donation", "booking"].includes(type);
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="product" />
      <input type="hidden" name="type" value={type} />
      {file && (<><input type="hidden" name="fileKey" value={file.key} /><input type="hidden" name="fileName" value={file.name} /><input type="hidden" name="fileSize" value={file.size} /></>)}
      <StepHead n={2} title="Produk pertamamu" desc={existing ? `Kamu sudah punya ${existing} produk aktif. Tambah satu lagi, atau lanjut saja.` : "Mulai dari satu produk dulu. Kamu bisa menambah lebih banyak dari dasbor."} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PRODUCT_TYPES.map((t) => {
          const Icon = ICONS[t.icon];
          return (
            <button type="button" key={t.type} onClick={() => setType(t.type)} className={cx("flex flex-col items-start gap-2 rounded-2xl border-2 bg-card p-3 text-left transition", type === t.type ? "border-ink" : "border-line hover:border-line-2")}>
              <Icon className="size-5" />
              <span className="text-[13px] leading-tight font-bold">{t.label}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-muted">{PRODUCT_TYPES.find((t) => t.type === type)?.desc}</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-[1fr_200px]">
        <Field label="Nama produk">
          <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={def.title} required maxLength={120} />
        </Field>
        <Field label={type === "donation" ? "Nominal minimal" : "Harga"}>
          <Input name="price" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} prefix="Rp" inputMode="numeric" placeholder={String(def.price)} required />
        </Field>
      </div>
      <p className="mt-1.5 min-h-4 text-xs text-muted">
        {Number(price) >= 1000 ? `Pembeli bayar ${rupiah(Number(price))} + kode unik, langsung masuk ke QRIS-mu tanpa potongan.` : "Uang dari pembeli langsung masuk ke QRIS-mu tanpa potongan."}
      </p>

      {type === "digital" && (
        <div className="mt-5">
          <label className={cx("flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed p-4 transition", file ? "border-ok bg-ok-soft" : "border-line-2 bg-card hover:border-ink")}>
            {uploading ? <Loader2 className="size-5 animate-spin" /> : file ? <Check className="size-5 text-ok" /> : <FileUp className="size-5" />}
            <span className="min-w-0 flex-1 text-sm">
              <b className="block truncate">{file ? file.name : "Upload file yang dijual"}</b>
              <span className="text-muted">{file ? fileSize(file.size) : "PDF, ZIP, PSD, apa saja, maks 95 MB. Bisa juga nanti."}</span>
            </span>
            <input type="file" hidden onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
          </label>
          {uploadError && <p className="mt-1.5 text-xs text-bad">{uploadError}</p>}
        </div>
      )}
      {type === "link" && (
        <div className="mt-5">
          <Field label="Link yang didapat pembeli" hint="Grup WhatsApp/Telegram, Notion, Google Drive, dsb. Hanya terlihat setelah lunas.">
            <Input name="accessUrl" type="url" prefix={<Link2 className="size-4" />} placeholder="https://chat.whatsapp.com/…" required />
          </Field>
        </div>
      )}
      {(needsDetail || (type === "digital" && !file)) && (
        <Alert tone="brand" className="mt-5">
          {type === "digital" ? "Tanpa file, produk disimpan sebagai draf dulu. Upload file-nya nanti dari menu Produk." : "Produk disimpan sebagai draf. Lengkapi detail (jadwal, materi, stok) dari menu Produk, lalu tayangkan."}
        </Alert>
      )}
      <Nav skip disabled={uploading} next="Simpan produk" />
    </Form>
  );
}

function PaymentStep({ d }: { d: D }) {
  const fetcher = useFetcher();
  const [done, setDone] = useState(Boolean(d.qris));
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="skip" />
      <StepHead n={3} title="Hubungkan QRIS-mu" desc="Pembeli akan bayar langsung ke QRIS ini, tanpa perantara dan tanpa potongan per transaksi. Cukup foto atau screenshot QRIS statis dari aplikasi merchant-mu." />
      {done ? (
        <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-ok/30 bg-ok-soft p-5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ok text-white"><Wallet className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-bold">QRIS terhubung</p>
            <p className="break-words text-sm text-ink-2">Pembayaran akan masuk ke merchant <b>{d.qris ?? "kamu"}</b>.</p>
          </div>
          <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={() => setDone(false)}>Ganti</Button>
        </div>
      ) : (
        <QrisUploader onDone={() => { setDone(true); fetcher.load("/siapkan"); }} canCancel={Boolean(d.qris)} onCancel={() => setDone(true)} />
      )}
      <ul className="mt-6 grid gap-3 text-sm text-ink-2 sm:grid-cols-3">
        {[
          ["Dari mana QRIS-nya?", "GoPay/GoBiz Merchant, ShopeePay, DANA Bisnis, OVO, atau QRIS dari bank (BRI, BCA, Mandiri)."],
          ["Aman?", `Kami hanya membaca kode QRIS untuk membuat tagihan. Uang tidak pernah lewat ${BRAND.name}.`],
          ["Belum punya?", "Lewati dulu. Tokomu tetap bisa ditata, tapi pembeli belum bisa checkout."],
        ].map(([q, a]) => (
          <li key={q} className="rounded-2xl bg-card p-4"><b className="block">{q}</b><span className="text-muted">{a}</span></li>
        ))}
      </ul>
      <Nav next={done ? "Lanjut" : "Lewati dulu"} />
    </Form>
  );
}

function ShareStep({ d }: { d: D }) {
  const [copied, setCopied] = useState(false);
  const busy = useNavigation().state !== "idle";
  const host = d.url.replace(/^https?:\/\//, "");
  const text = encodeURIComponent(`Cek tokoku di ${d.url}`);
  return (
    <div>
      <div className="relative overflow-hidden rounded-3xl bg-ink p-8 text-white">
        <Confetti />
        <PartyPopper className="size-10 text-brand" />
        <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight">Tokomu sudah online!</h1>
        <p className="mt-2 max-w-md text-white/70">Taruh link ini di bio Instagram, TikTok, atau kirim ke grup WhatsApp. Setiap pembayaran langsung masuk ke QRIS-mu.</p>
        <div className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl bg-white/10 p-2 pl-4">
          <span className="min-w-0 flex-1 truncate font-mono text-sm">{host}</span>
          <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={() => { navigator.clipboard.writeText(d.url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? <><Check className="size-4" /> Tersalin</> : <><Copy className="size-4" /> Salin link</>}
          </Button>
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-[180px_1fr]">
        <div className="min-w-0 rounded-2xl bg-white p-3 shadow-sm">
          <div className="[&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: d.qr }} />
          <p className="mt-1 flex items-center justify-center gap-1 text-[11px] font-semibold text-muted"><QrCode className="size-3" /> Scan ke tokomu</p>
        </div>
        <div className="grid min-w-0 content-start gap-2">
          <a href={`https://wa.me/?text=${text}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 font-semibold hover:border-ink"><Share2 className="size-5 shrink-0" /> Bagikan ke WhatsApp</a>
          <a href={d.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 font-semibold hover:border-ink"><ExternalLink className="size-5 shrink-0" /> Lihat tokoku</a>
          <ul className="mt-2 space-y-1.5 text-sm text-muted">
            <li className="flex items-center gap-2"><Check className={cx("size-4", d.published.length ? "text-ok" : "opacity-30")} /> {d.published.length ? `${d.published.length} produk tayang` : "Belum ada produk tayang"}</li>
            <li className="flex items-center gap-2"><Check className={cx("size-4", d.qris ? "text-ok" : "opacity-30")} /> {d.qris ? "QRIS terhubung" : "QRIS belum terhubung"}</li>
          </ul>
        </div>
      </div>

      <Form method="post" className="mt-8 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-6">
        <input type="hidden" name="intent" value="finish" />
        <button name="next" value="design" className="text-sm font-semibold text-muted hover:text-ink">Atur tampilan lebih detail</button>
        <Button size="lg" loading={busy}>Ke dasbor <ArrowRight className="size-4" /></Button>
      </Form>
    </div>
  );
}

function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 28 }, (_, i) => ({ left: (i * 37) % 100, delay: (i % 7) * 0.35, color: ["#ff5b24", "#ffd166", "#06d6a0", "#8b93ff", "#ef476f"][i % 5], rot: (i * 47) % 360 })), []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {pieces.map((p, i) => (
        <span key={i} className="absolute top-[-10%] h-3 w-1.5 animate-[fall_3.2s_linear_infinite] rounded-sm" style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, transform: `rotate(${p.rot}deg)` }} />
      ))}
    </div>
  );
}
