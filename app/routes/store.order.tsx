import { asc, count, eq } from "drizzle-orm";
import { useEffect, useRef, useState } from "react";
import { data, Form, Link, useActionData, useFetcher, useNavigation, useRevalidator } from "react-router";
import { Award, ArrowRight, CalendarPlus, Check, CheckCircle2, Copy, Download, ExternalLink, FileText, Hourglass, ImagePlus, Loader2, MapPin, PartyPopper, Star, Ticket, Truck, XCircle } from "lucide-react";
import { nanoid } from "nanoid";
import { QrisCard } from "~/components/QrisCard";
import { StoreFonts } from "~/components/store/StorePage";
import { cx } from "~/components/ui";
import { getDb } from "~/lib/db.server";
import { fileSize, formatDate, formatDateTime, priceLabel, rupiah } from "~/lib/format";
import { claimPaid } from "~/lib/orders.server";
import { qrSvg } from "~/lib/qr.server";
import { toDynamicQris } from "~/lib/qris";
import { lessonProgress, lessons, orders, productFiles, products, reviews } from "~/lib/schema";
import { putUpload } from "~/lib/storage.server";
import { requireStorefront, toStoreView } from "~/lib/storefront.server";
import { themeVars } from "~/lib/themes";
import type { Route } from "./+types/store.order";

export const meta = ({ data }: Route.MetaArgs) => [{ title: `Pesanan ${data?.order.code ?? ""}` }, { name: "robots", content: "noindex" }];

async function load(request: Request, env: Env, id: string) {
  const store = await requireStorefront(request, env);
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: eq(orders.id, id) });
  if (!order || order.storeId !== store.id) throw new Response("Pesanan tidak ditemukan", { status: 404 });
  return { store, order, db };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store, order, db } = await load(request, env, params.id);
  const product = await db.query.products.findFirst({ where: eq(products.id, order.productId) });
  if (!product) throw new Response("Produk tidak ditemukan", { status: 404 });

  const status = order.status === "pending" && order.expiresAt.getTime() < Date.now() ? "expired" : order.status;
  let qris: { svg: string; payload: string } | null = null;
  if (status === "pending" && store.qrisPayload) {
    const payload = toDynamicQris(store.qrisPayload, order.total);
    qris = { payload, svg: await qrSvg(payload) };
  }

  const paid = order.status === "paid";
  const s = product.settings;
  const files = paid && product.type === "digital"
    ? await db.select({ id: productFiles.id, name: productFiles.name, size: productFiles.size }).from(productFiles).where(eq(productFiles.productId, product.id)).orderBy(asc(productFiles.createdAt))
    : [];

  let certificate = false;
  if (paid && product.type === "course" && s.certificate !== false) {
    const [[{ total }], [{ done }]] = await Promise.all([
      db.select({ total: count() }).from(lessons).where(eq(lessons.productId, product.id)),
      db.select({ done: count() }).from(lessonProgress).where(eq(lessonProgress.orderId, order.id)),
    ]);
    certificate = total > 0 && done >= total;
  }

  const review = paid && product.type !== "donation" ? await db.query.reviews.findFirst({ where: eq(reviews.orderId, order.id), columns: { rating: true, body: true, reply: true } }) : undefined;

  return {
    store: { name: store.name, theme: toStoreView(store).theme, merchant: store.qrisMerchant ?? store.name },
    order: {
      id: order.id, code: order.code, status, total: order.total, uniqueCode: order.uniqueCode, subtotal: order.subtotal, quantity: order.quantity, productTitle: order.productTitle,
      buyerName: order.buyerName, buyerEmail: order.buyerEmail, details: order.details, expiresAt: order.expiresAt.getTime(), hasProof: Boolean(order.proofKey),
      discount: order.discount, discountCode: order.discountCode, checkedInAt: order.checkedInAt?.getTime() ?? null,
    },
    product: {
      type: product.type,
      slug: product.slug,
      coverKey: product.coverKey,
      eventAt: s.eventAt,
      location: s.location,
      durationMin: s.durationMin,
      thankYou: paid ? s.thankYou : undefined,
      accessUrl: paid ? s.accessUrl : undefined,
      accessNote: paid ? s.accessNote : undefined,
      onlineUrl: paid ? s.onlineUrl : undefined,
      meetingUrl: paid ? s.meetingUrl : undefined,
    },
    files,
    ticketQr: paid && product.type === "event" ? await qrSvg(`PJT:${order.id}`) : null,
    certificate,
    review: review ?? null,
    canReview: paid && product.type !== "donation",
    qris,
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store, order, db } = await load(request, env, params.id);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "review") {
    if (order.status !== "paid") return data({ reviewError: "Ulasan hanya untuk pesanan yang sudah lunas." }, { status: 400 });
    const reviewed = await db.query.products.findFirst({ where: eq(products.id, order.productId), columns: { type: true } });
    if (reviewed?.type === "donation") return data({ reviewError: "Donasi tidak perlu ulasan." }, { status: 400 });
    const rating = Math.round(Number(form.get("rating")));
    if (!(rating >= 1 && rating <= 5)) return data({ reviewError: "Pilih jumlah bintang dulu ya." }, { status: 400 });
    const body = String(form.get("body") ?? "").trim().slice(0, 1000);
    await db
      .insert(reviews)
      .values({ id: nanoid(12), storeId: store.id, productId: order.productId, orderId: order.id, buyerName: order.buyerName, rating, body })
      .onConflictDoUpdate({ target: reviews.orderId, set: { rating, body, updatedAt: new Date() } });
    return { reviewed: true };
  }

  const proof = form.get("proof");
  let proofKey: string | null = null;
  if (proof instanceof File && proof.size > 0) {
    try {
      proofKey = (await putUpload(env, proof, "proofs", { maxMb: 6, imagesOnly: true })).key;
    } catch (e) {
      return data({ error: (e as Error).message }, { status: 400 });
    }
  }
  if (order.status === "pending" && order.expiresAt.getTime() < Date.now()) {
    return data({ error: "Batas waktu pembayaran sudah lewat. Kalau kamu sudah terlanjur bayar, hubungi penjual." }, { status: 400 });
  }
  await claimPaid(env, store, order, proofKey);
  return { ok: true };
}

export default function OrderPage({ loaderData }: Route.ComponentProps) {
  const { store, order: o, product, qris } = loaderData;
  const revalidator = useRevalidator();

  useEffect(() => {
    if (o.status !== "review" && o.status !== "pending") return;
    const t = setInterval(() => document.visibilityState === "visible" && revalidator.revalidate(), o.status === "review" ? 8000 : 20000);
    return () => clearInterval(t);
  }, [o.status]);

  return (
    <div className="store-root min-h-dvh" style={themeVars(store.theme)}>
      <StoreFonts theme={store.theme} />
      <div className="mx-auto max-w-[480px] px-5 pt-8 pb-16">
        <div className="text-center">
          <Link to="/" className="s-muted text-sm font-semibold hover:opacity-80">{store.name}</Link>
          <p className="s-muted mt-1 text-xs">Pesanan {o.code}</p>
        </div>

        {o.status === "pending" && qris && <PendingView o={o} qris={qris} merchant={store.merchant} />}
        {o.status === "review" && <ReviewView o={o} />}
        {o.status === "paid" && <PaidView data={loaderData} />}
        {(o.status === "rejected" || o.status === "expired") && (
          <div className="s-card mt-6 p-6 text-center">
            <XCircle className="mx-auto size-12 opacity-60" />
            <h1 className="mt-3 text-xl font-semibold">{o.status === "expired" ? "Pesanan kedaluwarsa" : "Pembayaran belum diterima"}</h1>
            <p className="s-muted mt-2 text-sm">
              {o.status === "expired" ? "Batas waktu pembayaran sudah lewat. Silakan pesan ulang. Kalau sudah terlanjur bayar, balas email pesananmu supaya penjual bisa mengecek." : (o.details.rejectReason ?? "Penjual belum menemukan pembayaranmu.")}
            </p>
            <Link to={`/p/${product.slug}`} className="s-btn mt-5 inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold">Pesan ulang <ArrowRight className="size-4" /></Link>
          </div>
        )}

        <div className="s-card mt-4 divide-y divide-[var(--s-border)] text-sm">
          <Line label={o.productTitle + (o.quantity > 1 ? ` × ${o.quantity}` : "")} value={rupiah(o.subtotal - (o.details.shippingFee ?? 0) + o.discount)} />
          {o.details.shippingFee ? <Line label="Ongkir" value={rupiah(o.details.shippingFee)} /> : null}
          {o.discount > 0 && <Line label={`Promo ${o.discountCode ?? ""}`} value={`-${rupiah(o.discount)}`} />}
          {o.uniqueCode > 0 && <Line label="Kode unik" value={`+${o.uniqueCode}`} />}
          <Line label="Total" value={<b>{priceLabel(o.total)}</b>} />
        </div>
      </div>
    </div>
  );
}

function Line({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-3">
      <span className="s-muted min-w-0 break-words">{label}</span>
      <span className="shrink-0 text-right tabular-nums">{value}</span>
    </div>
  );
}

type O = Route.ComponentProps["loaderData"]["order"];

function useCountdown(to: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, to - now);
  const h = Math.floor(left / 3600_000);
  const m = Math.floor((left % 3600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function PendingView({ o, qris, merchant }: { o: O; qris: { svg: string; payload: string }; merchant: string }) {
  const left = useCountdown(o.expiresAt);
  const nav = useNavigation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [proofName, setProofName] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const result = useActionData() as { error?: string } | undefined;
  const total = rupiah(o.total);

  return (
    <div className="mt-6 animate-rise">
      <h1 className="text-center text-2xl font-semibold">Scan untuk membayar</h1>
      <p className="s-muted mt-1 text-center text-sm">Bayar sebelum <span className="font-mono font-semibold tabular-nums" style={{ color: "var(--s-text)" }}>{left}</span></p>

      <div className="mt-5">
        <QrisCard svg={qris.svg} payload={qris.payload} merchant={merchant} amount={o.total} />
      </div>

      {o.uniqueCode > 0 && (
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(String(o.total));
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="s-card mx-auto mt-4 flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span className="min-w-0 text-sm">
            <span className="s-muted block text-xs">Nominal harus persis</span>
            <span className="text-lg font-bold tabular-nums">{total.slice(0, -3)}<span className="underline decoration-2 underline-offset-4" style={{ textDecorationColor: "var(--s-accent)" }}>{total.slice(-3)}</span></span>
          </span>
          <span className="s-muted flex shrink-0 items-center gap-1 text-xs font-semibold">{copied ? <><Check className="size-3.5" /> Tersalin</> : <><Copy className="size-3.5" /> Salin</>}</span>
        </button>
      )}

      <ol className="s-muted mt-5 space-y-2 text-sm">
        <li>1. Buka aplikasi m-banking atau e-wallet, pilih <b>Scan QRIS</b>.</li>
        <li>2. Scan kode di atas atau upload gambar QRIS yang sudah disimpan.</li>
        <li>3. Pastikan nominal {total} lalu bayar.</li>
      </ol>

      <Form method="post" encType="multipart/form-data" className="mt-6 space-y-3">
        {result?.error && <p className="rounded-xl px-3 py-2 text-sm" style={{ background: "rgba(220,38,38,.1)", color: "#dc2626" }}>{result.error}</p>}
        <input ref={fileRef} name="proof" type="file" accept="image/*" hidden onChange={(e) => setProofName(e.target.files?.[0]?.name ?? null)} />
        <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full min-w-0 items-center justify-center gap-2 rounded-[var(--s-btn)] border border-dashed border-[var(--s-border)] px-4 py-3 text-sm font-semibold">
          <ImagePlus className="size-4 shrink-0" /> {proofName ? <span className="min-w-0 truncate">{proofName}</span> : "Lampirkan bukti bayar (opsional)"}
        </button>
        <button className="s-btn flex w-full items-center justify-center gap-2 px-5 py-4 text-[15px] font-bold" disabled={nav.state !== "idle"}>
          {nav.state !== "idle" ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-5" />} Saya sudah bayar
        </button>
      </Form>
      <p className="s-muted mt-3 break-words text-center text-xs">Link pesanan ini juga sudah dikirim ke <span className="break-all">{o.buyerEmail}</span></p>
    </div>
  );
}

function ReviewView({ o }: { o: O }) {
  return (
    <div className="s-card mt-6 p-6 text-center animate-rise">
      <div className="relative mx-auto grid size-16 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full opacity-20" style={{ background: "var(--s-accent)" }} />
        <span className="relative grid size-16 place-items-center rounded-full" style={{ background: "var(--s-accent)", color: "var(--s-accent-text)" }}>
          <Hourglass className="size-7" />
        </span>
      </div>
      <h1 className="mt-5 text-xl font-semibold">Menunggu konfirmasi penjual</h1>
      <p className="s-muted mt-2 text-sm leading-relaxed break-words">
        Terima kasih, {o.buyerName.split(" ")[0]}! Penjual sedang mengecek pembayaran {rupiah(o.total)}. Halaman ini akan otomatis berubah, dan kami juga akan mengirim email ke <b className="break-all">{o.buyerEmail}</b>.
      </p>
    </div>
  );
}

type LD = Route.ComponentProps["loaderData"];

function PaidView({ data: ld }: { data: LD }) {
  const { order: o, product: p, files } = ld;
  const d = o.details;
  const result = useActionData() as { error?: string } | undefined;
  return (
    <div className="mt-6 space-y-4 animate-rise">
      <div className="text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full" style={{ background: "var(--s-accent)", color: "var(--s-accent-text)" }}>
          {p.type === "donation" ? <PartyPopper className="size-8" /> : <Check className="size-8" strokeWidth={3} />}
        </div>
        <h1 className="mt-4 text-2xl font-semibold">{p.type === "donation" ? "Terima kasih banyak!" : o.total === 0 ? "Pesanan berhasil" : "Pembayaran diterima"}</h1>
        {p.thankYou && <p className="s-muted mx-auto mt-2 max-w-sm text-sm leading-relaxed whitespace-pre-line">{p.thankYou}</p>}
      </div>
      {result?.error && <p className="rounded-xl px-3 py-2 text-sm" style={{ background: "rgba(220,38,38,.1)", color: "#dc2626" }}>{result.error}</p>}

      {p.type === "digital" && <FileList orderId={o.id} files={files} />}

      {p.type === "course" && (
        <div className="space-y-2">
          <Link to={`/o/${o.id}/kelas`} className="s-btn flex w-full items-center justify-center gap-2 px-5 py-4 font-bold">
            Mulai belajar <ArrowRight className="size-4" />
          </Link>
          {ld.certificate && (
            <a href={`/o/${o.id}/sertifikat`} target="_blank" rel="noreferrer" className="s-card flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-bold">
              <Award className="size-4" style={{ color: "var(--s-accent)" }} /> Unduh sertifikat kelulusan
            </a>
          )}
        </div>
      )}

      {p.type === "link" && p.accessUrl && <AccessCard url={p.accessUrl} note={p.accessNote} />}

      {p.type === "event" && (
        <div className="s-card overflow-hidden !p-0">
          <div className="flex items-center gap-3 px-5 py-4" style={{ background: "var(--s-accent)", color: "var(--s-accent-text)" }}>
            <Ticket className="size-5 shrink-0" />
            <span className="min-w-0 font-bold">E-tiket · {o.quantity} orang</span>
            <span className="ml-auto shrink-0 font-mono text-sm font-bold">{o.code}</span>
          </div>
          {ld.ticketQr && (
            <div className="border-b border-dashed border-[var(--s-border)] p-5 text-center">
              <div className="mx-auto w-full max-w-48 rounded-xl bg-white p-3 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: ld.ticketQr }} />
              <p className="s-muted mt-2 text-xs">{o.checkedInAt ? `Sudah check-in ${formatDateTime(o.checkedInAt)}` : "Tunjukkan QR ini ke panitia saat check-in"}</p>
            </div>
          )}
          <div className="space-y-2 p-5 text-sm">
            <p className="font-semibold break-words">{o.productTitle}</p>
            {p.eventAt && <p className="s-muted">{formatDate(p.eventAt + ":00+07:00", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })} WIB</p>}
            {p.location && <p className="s-muted flex items-start gap-1.5"><MapPin className="mt-0.5 size-3.5 shrink-0" /> <span className="min-w-0 break-words">{p.location}</span></p>}
            {p.onlineUrl && (
              <a href={p.onlineUrl} target="_blank" rel="noreferrer" className="s-btn mt-3 flex items-center justify-center gap-2 px-4 py-3 font-semibold">
                Gabung event <ExternalLink className="size-4" />
              </a>
            )}
            {p.eventAt && <CalendarLink title={o.productTitle} start={p.eventAt} minutes={120} details={p.onlineUrl ?? p.location ?? ""} />}
          </div>
        </div>
      )}

      {p.type === "booking" && d.slotDate && (
        <div className="s-card space-y-2 p-5 text-sm">
          <p className="s-muted text-xs font-bold tracking-wide uppercase">Jadwalmu</p>
          <p className="text-lg font-semibold">{formatDate(`${d.slotDate}T${d.slotTime}:00+07:00`, { weekday: "long", day: "numeric", month: "long" })}</p>
          <p>{d.slotTime} WIB · {p.durationMin ?? 60} menit</p>
          {p.meetingUrl && (
            <a href={p.meetingUrl} target="_blank" rel="noreferrer" className="s-btn mt-3 flex items-center justify-center gap-2 px-4 py-3 font-semibold">
              Link meeting <ExternalLink className="size-4" />
            </a>
          )}
          <CalendarLink title={o.productTitle} start={`${d.slotDate}T${d.slotTime}`} minutes={p.durationMin ?? 60} details={p.meetingUrl ?? ""} />
        </div>
      )}

      {p.type === "physical" && (
        <div className="s-card space-y-2 p-5 text-sm">
          <p className="flex items-center gap-2 font-semibold"><Truck className="size-4" /> {d.trackingNumber ? "Sudah dikirim" : "Sedang dikemas"}</p>
          {d.trackingNumber && <p className="break-all">Resi: <b className="font-mono">{d.trackingNumber}</b></p>}
          <p className="s-muted break-words whitespace-pre-line">{d.address}{"\n"}{d.city} {d.postalCode}</p>
        </div>
      )}

      {ld.canReview && <ReviewForm review={ld.review} />}
    </div>
  );
}

function FileList({ orderId, files, bare }: { orderId: string; files: { id: string; name: string; size: number }[]; bare?: boolean }) {
  return (
    <div className={cx("divide-y divide-[var(--s-border)] overflow-hidden", bare ? "rounded-[calc(var(--s-radius)*.6)] border border-[var(--s-border)]" : "s-card")}>
      {files.map((f) => (
        <a key={f.id} href={`/o/${orderId}/unduh/${f.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-black/[.03]">
          <FileText className="size-5 shrink-0 opacity-60" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{f.name}</span>
            <span className="s-muted text-xs">{fileSize(f.size)}</span>
          </span>
          <Download className="size-4 shrink-0" />
        </a>
      ))}
      {files.length === 0 && <p className="s-muted p-4 text-sm">Penjual belum mengunggah file. Hubungi penjual ya.</p>}
    </div>
  );
}

function AccessCard({ url, note, bare }: { url: string; note?: string; bare?: boolean }) {
  return (
    <div className={cx("space-y-3", !bare && "s-card p-4")}>
      <a href={url} target="_blank" rel="noreferrer" className="s-btn flex w-full items-center justify-center gap-2 px-5 py-4 font-bold">
        Buka akses <ExternalLink className="size-4" />
      </a>
      {note && <p className="s-muted break-words text-sm whitespace-pre-line">{note}</p>}
    </div>
  );
}

function ReviewForm({ review }: { review: LD["review"] }) {
  const fetcher = useFetcher<{ reviewed?: boolean; reviewError?: string }>();
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [editing, setEditing] = useState(!review);
  const saved = fetcher.state === "idle" && fetcher.data?.reviewed;
  useEffect(() => {
    if (saved) setEditing(false);
  }, [saved]);

  if (!editing && (review || saved)) {
    return (
      <div className="s-card p-4 text-sm">
        <div className="flex items-center justify-between gap-3">
          <p className="font-semibold">Ulasanmu</p>
          <button type="button" onClick={() => setEditing(true)} className="s-muted text-xs font-semibold underline underline-offset-4">Ubah</button>
        </div>
        <p className="mt-2 flex gap-0.5">{[1, 2, 3, 4, 5].map((i) => <Star key={i} className="size-4" style={{ color: "#f59e0b", fill: rating >= i ? "#f59e0b" : "transparent" }} />)}</p>
        {review?.reply && <p className="s-muted mt-3 border-l-2 border-[var(--s-border)] pl-3 text-[13px]"><b>Balasan penjual:</b> {review.reply}</p>}
        <p className="s-muted mt-2 text-xs">Terima kasih! Ulasanmu membantu pembeli lain.</p>
      </div>
    );
  }
  return (
    <fetcher.Form method="post" className="s-card space-y-3 p-4">
      <input type="hidden" name="intent" value="review" />
      <input type="hidden" name="rating" value={rating} />
      <p className="text-sm font-semibold">Gimana produknya? Beri ulasan</p>
      <div className="flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((i) => (
          <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i} bintang`} onClick={() => setRating(i)} className="grid size-11 place-items-center rounded-full hover:bg-black/5">
            <Star className="size-7" style={{ color: "#f59e0b", fill: rating >= i ? "#f59e0b" : "transparent" }} />
          </button>
        ))}
      </div>
      <textarea name="body" defaultValue={review?.body ?? ""} maxLength={1000} rows={3} className="s-input" placeholder="Ceritakan pengalamanmu (opsional)" aria-label="Isi ulasan" />
      {fetcher.data?.reviewError && <p className="text-xs" style={{ color: "#dc2626" }}>{fetcher.data.reviewError}</p>}
      <button className="s-btn flex w-full items-center justify-center gap-2 px-4 py-3 text-sm font-bold" disabled={fetcher.state !== "idle" || rating === 0}>
        {fetcher.state !== "idle" && <Loader2 className="size-4 animate-spin" />} Kirim ulasan
      </button>
    </fetcher.Form>
  );
}

function CalendarLink({ title, start, minutes, details }: { title: string; start: string; minutes: number; details: string }) {
  const s = new Date(start + ":00+07:00");
  const e = new Date(s.getTime() + minutes * 60_000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const href = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${fmt(s)}/${fmt(e)}&details=${encodeURIComponent(details)}`;
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cx("s-muted mt-1 inline-flex items-center gap-1.5 text-xs font-semibold hover:opacity-80")}>
      <CalendarPlus className="size-3.5" /> Tambah ke Google Calendar
    </a>
  );
}
