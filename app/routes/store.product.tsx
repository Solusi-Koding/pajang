import { and, asc, avg, count, desc, eq } from "drizzle-orm";
import { useEffect, useMemo, useState } from "react";
import { data, Form, Link, redirect, useFetcher, useNavigation } from "react-router";
import { ArrowLeft, CalendarDays, Clock, FileText, Flame, Loader2, Lock, MapPin, Minus, PlayCircle, Plus, ShieldCheck, Star, TicketPercent, Users, X } from "lucide-react";
import { applyDiscount } from "~/lib/discounts.server";
import { StoreFonts } from "~/components/store/StorePage";
import { cx } from "~/components/ui";
import { youtubeEmbed } from "~/lib/blocks";
import { getDb } from "~/lib/db.server";
import { fileSize, formatDate, jakartaDay, priceLabel, rupiah } from "~/lib/format";
import { appUrl } from "~/lib/host.server";
import { bookedSlots, createOrder, remainingStock } from "~/lib/orders.server";
import { availableDays, effectivePrice, saleActive, strikePrice, WEEKDAYS } from "~/lib/products";
import { lessons, productFiles, products, reviews } from "~/lib/schema";
import { buildMeta, productJsonLd, safeJsonLd } from "~/lib/seo";
import { requireStorefront, toStoreView } from "~/lib/storefront.server";
import { trackView } from "~/lib/stats.server";
import { themeVars } from "~/lib/themes";
import type { Route } from "./+types/store.product";

async function load(request: Request, env: Env, slug: string) {
  const store = await requireStorefront(request, env);
  const product = await getDb(env).query.products.findFirst({
    where: and(eq(products.storeId, store.id), eq(products.slug, slug), eq(products.published, true)),
  });
  if (!product) throw new Response("Produk tidak ditemukan atau sudah tidak dijual.", { status: 404 });
  return { store, product };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env, ctx } = context.cloudflare;
  const { store, product } = await load(request, env, params.slug);
  const db = getDb(env);
  trackView(env, ctx, request, store.id, product.id);
  const s = product.settings;
  const [remaining, booked, curriculum, files, [rating], reviewList] = await Promise.all([
    remainingStock(db, product),
    product.type === "booking" ? bookedSlots(db, product.id) : Promise.resolve([]),
    product.type === "course"
      ? db.select({ id: lessons.id, section: lessons.section, title: lessons.title, video: lessons.videoUrl, preview: lessons.preview, content: lessons.content }).from(lessons).where(eq(lessons.productId, product.id)).orderBy(asc(lessons.position))
      : Promise.resolve([]),
    product.type === "digital" ? db.select({ name: productFiles.name, size: productFiles.size }).from(productFiles).where(eq(productFiles.productId, product.id)) : Promise.resolve([]),
    db.select({ avg: avg(reviews.rating), n: count() }).from(reviews).where(and(eq(reviews.productId, product.id), eq(reviews.hidden, false))),
    db.select({ name: reviews.buyerName, rating: reviews.rating, body: reviews.body, reply: reviews.reply, createdAt: reviews.createdAt }).from(reviews).where(and(eq(reviews.productId, product.id), eq(reviews.hidden, false))).orderBy(desc(reviews.createdAt)).limit(20),
  ]);
  const { accessUrl, accessNote, onlineUrl, meetingUrl, ...publicSettings } = product.settings;
  return {
    store: { name: store.name, avatarKey: store.avatarKey, theme: toStoreView(store).theme, ready: Boolean(store.qrisPayload) },
    product: { ...product, settings: publicSettings },
    price: effectivePrice(product),
    strike: strikePrice(product),
    saleEndsAt: saleActive(product) ? s.saleEndsAt! : null,
    rating: { avg: Number(rating?.avg ?? 0), count: rating?.n ?? 0 },
    reviews: reviewList.map((r) => ({ ...r, createdAt: r.createdAt.getTime() })),
    promo: new URL(request.url).searchParams.get("promo")?.toUpperCase().slice(0, 30) ?? "",
    remaining,
    booked,
    curriculum: curriculum.map((l) => ({
      id: l.id,
      section: l.section,
      title: l.title,
      preview: l.preview,
      video: Boolean(l.video),
      embed: l.preview && l.video ? youtubeEmbed(l.video) : null,
      content: l.preview ? l.content.slice(0, 1500) : "",
    })),
    files,
    origin: appUrl(env),
    appOrigin: new URL(env.APP_URL).origin,
    canonicalUrl: appUrl(env, `/p/${product.slug}`),
  };
}

export function meta({ data }: Route.MetaArgs) {
  if (!data) return buildMeta({ title: "Produk tidak ditemukan", noindex: true });
  const p = data.product;
  const rawDesc = p.tagline
    ? p.description
      ? `${p.tagline} — ${p.description}`
      : p.tagline
    : p.description || `${p.title} dari ${data.store.name}. Bayar langsung via QRIS.`;
  const image = p.coverKey
    ? `${data.origin}/media/${p.coverKey}`
    : data.store.avatarKey
      ? `${data.origin}/media/${data.store.avatarKey}`
      : `${data.appOrigin}/og.png`;
  return buildMeta({
    title: `${p.title} · ${data.store.name}`,
    description: rawDesc,
    canonical: data.canonicalUrl,
    ogType: "product",
    siteName: data.store.name,
    image,
    imageAlt: p.title,
    imageSize: !p.coverKey && !data.store.avatarKey ? { width: 1200, height: 630 } : undefined,
    extra: [
      { property: "product:price:amount", content: String(data.price) },
      { property: "product:price:currency", content: "IDR" },
    ],
  });
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store, product } = await load(request, env, params.slug);
  const f = await request.formData();
  if (f.get("intent") === "promo") {
    try {
      const value = Number(f.get("value") ?? 0);
      const d = await applyDiscount(getDb(env), store.id, String(f.get("code") ?? ""), product.id, Math.max(effectivePrice(product), value));
      return { promo: { code: d.code, label: d.label, amount: d.amount, value } };
    } catch (e) {
      return data({ promoError: (e as Error).message }, { status: 400 });
    }
  }
  const email = String(f.get("email") ?? "").trim();
  const name = String(f.get("name") ?? "").trim();
  if (!name) return data({ error: "Nama wajib diisi" }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return data({ error: "Email tidak valid" }, { status: 400 });
  try {
    const order = await createOrder(env, store, product, {
      name,
      email,
      phone: String(f.get("phone") ?? "").trim(),
      quantity: Number(f.get("quantity") ?? 1),
      amount: Number(String(f.get("amount") ?? "").replace(/\D/g, "")),
      discountCode: String(f.get("discountCode") ?? "") || undefined,
      details: {
        note: String(f.get("note") ?? "") || undefined,
        address: String(f.get("address") ?? "") || undefined,
        city: String(f.get("city") ?? "") || undefined,
        postalCode: String(f.get("postalCode") ?? "") || undefined,
        slotDate: String(f.get("slotDate") ?? "") || undefined,
        slotTime: String(f.get("slotTime") ?? "") || undefined,
      },
    });
    return redirect(`/o/${order.id}`);
  } catch (e) {
    return data({ error: (e as Error).message }, { status: 400 });
  }
}

export default function ProductPage({ loaderData, actionData }: Route.ComponentProps) {
  const { store, product: p, remaining, booked, curriculum, files, price, strike, saleEndsAt, rating, reviews: reviewList } = loaderData;
  const s = p.settings;
  const promoFetcher = useFetcher<{ promo?: { code: string; label: string; amount: number; value: number }; promoError?: string }>();
  const [promoOpen, setPromoOpen] = useState(Boolean(loaderData.promo));
  const [promoCode, setPromoCode] = useState(loaderData.promo);
  const [promo, setPromo] = useState<{ code: string; label: string; amount: number } | null>(null);
  const nav = useNavigation();
  const submitting = nav.state !== "idle";
  const [qty, setQty] = useState(1);
  const [amount, setAmount] = useState(s.suggested?.[1] ?? s.suggested?.[0] ?? p.price);
  const [slotDate, setSlotDate] = useState<string | null>(null);
  const [slotTime, setSlotTime] = useState<string | null>(null);
  const [openLesson, setOpenLesson] = useState<string | null>(null);
  const soldOut = remaining === 0;
  const eventPast = p.type === "event" && s.eventAt && new Date(s.eventAt + ":00+07:00").getTime() < Date.now();

  const multi = p.type === "physical" || p.type === "event";
  const unit = p.type === "donation" ? amount : price;
  const value = unit * (multi ? qty : 1);
  const discount = promo ? Math.min(promo.amount, value - 1000) : 0;
  const shipping = p.type === "physical" ? (s.shippingFee ?? 0) : 0;
  const total = value - discount + shipping;
  const free = total === 0;

  const applyPromo = (code: string) => code.trim() && promoFetcher.submit({ intent: "promo", code, value: String(value) }, { method: "post" });
  useEffect(() => {
    if (p.type === "donation") return;
    let code = loaderData.promo;
    try {
      code ||= sessionStorage.getItem("pj_promo") ?? "";
    } catch {}
    if (code) {
      setPromoCode(code);
      setPromoOpen(true);
      applyPromo(code);
    }
  }, []);
  useEffect(() => {
    if (promoFetcher.data?.promo) setPromo(promoFetcher.data.promo);
    if (promoFetcher.data?.promoError) setPromo(null);
  }, [promoFetcher.data]);
  useEffect(() => {
    if (promo && promoFetcher.state === "idle" && promoFetcher.data?.promo?.value !== value) applyPromo(promo.code);
  }, [value]);
  const canBuy = (store.ready || free) && !soldOut && !eventPast && (p.type !== "booking" || (slotDate && slotTime)) && (p.type !== "donation" || amount >= p.price);

  return (
    <div className="store-root min-h-dvh" style={themeVars(store.theme)}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(
            productJsonLd({
              origin: loaderData.origin,
              canonicalUrl: loaderData.canonicalUrl,
              storeName: store.name,
              storeAvatarKey: store.avatarKey,
              product: {
                title: p.title,
                slug: p.slug,
                tagline: p.tagline,
                description: p.description,
                type: p.type,
                coverKey: p.coverKey,
                eventAt: s.eventAt,
                eventEndAt: s.eventEndAt,
                location: s.location,
              },
              price,
              saleEndsAt,
              soldOut,
              rating,
              reviews: reviewList,
            }),
          ),
        }}
      />
      <StoreFonts theme={store.theme} />
      <main className="mx-auto max-w-[1040px] px-5 pt-6 pb-32 lg:pb-16">
        <nav aria-label="Breadcrumb">
          <Link to="/" className="s-muted inline-flex max-w-full items-center gap-2 text-sm font-semibold hover:opacity-80">
            <ArrowLeft className="size-4 shrink-0" />
            <span className="size-6 shrink-0 overflow-hidden rounded-full" style={{ background: "var(--s-accent)" }}>
              {store.avatarKey && <img src={`/media/${store.avatarKey}`} alt="" className="size-full object-cover" />}
            </span>
            <span className="truncate">{store.name}</span>
          </Link>
        </nav>

        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_400px]">
          <div className="min-w-0">
            {p.coverKey && (
              <div className="s-card overflow-hidden !p-0">
                <img
                  src={`/media/${p.coverKey}`}
                  alt={p.title}
                  width={960}
                  height={600}
                  fetchPriority="high"
                  decoding="async"
                  className="aspect-[16/10] w-full object-cover"
                />
              </div>
            )}
            <h1 className="mt-6 text-3xl leading-tight font-semibold tracking-tight break-words sm:text-4xl">{p.title}</h1>
            {p.tagline && <p className="s-muted mt-2 text-lg break-words">{p.tagline}</p>}
            {rating.count > 0 && (
              <a href="#ulasan" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold">
                <Stars value={rating.avg} /> {rating.avg.toFixed(1).replace(".", ",")} <span className="s-muted font-normal">· {rating.count} ulasan</span>
              </a>
            )}

            <div className="mt-5 flex flex-wrap gap-2 text-sm">
              {p.type === "event" && s.eventAt && <Chip icon={CalendarDays}>{formatDate(s.eventAt + ":00+07:00", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} WIB</Chip>}
              {p.type === "event" && s.location && <Chip icon={MapPin}>{s.location}</Chip>}
              {remaining !== null && remaining > 0 && remaining <= 20 && <Chip icon={Users}>Sisa {remaining}</Chip>}
              {p.type === "booking" && <Chip icon={Clock}>{s.durationMin ?? 60} menit</Chip>}
              {p.type === "course" && curriculum.length > 0 && <Chip icon={PlayCircle}>{curriculum.length} materi</Chip>}
              {p.type === "digital" && files.length > 0 && <Chip icon={FileText}>{files.length} file</Chip>}
            </div>

            {p.description && (
              <div className="prose-plain mt-6 text-[16px] leading-relaxed break-words whitespace-pre-line">
                {p.description.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}
              </div>
            )}

            {curriculum.length > 0 && (
              <section className="mt-8">
                <h2 className="text-xl font-semibold">Isi kelas</h2>
                <div className="s-card mt-3 divide-y divide-[var(--s-border)] overflow-hidden !p-0">
                  {curriculum.map((l, i) => {
                    const header = l.section && l.section !== curriculum[i - 1]?.section ? l.section : null;
                    return (
                      <div key={l.id}>
                        {header && <p className="s-muted px-4 pt-4 pb-1 text-xs font-bold tracking-wide uppercase">{header}</p>}
                        {l.preview && (l.embed || l.content) ? (
                          <button type="button" onClick={() => setOpenLesson(openLesson === l.id ? null : l.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-black/[.03]">
                            {l.video ? <PlayCircle className="size-4 shrink-0" style={{ color: "var(--s-accent)" }} /> : <FileText className="size-4 shrink-0" style={{ color: "var(--s-accent)" }} />}
                            <span className="min-w-0 flex-1 break-words font-medium">{l.title}</span>
                            <span className="shrink-0 text-xs font-semibold" style={{ color: "var(--s-accent)" }}>{openLesson === l.id ? "Tutup" : "Tonton gratis"}</span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-3 px-4 py-3 text-sm">
                            {l.video ? <PlayCircle className="s-muted size-4 shrink-0" /> : <FileText className="s-muted size-4 shrink-0" />}
                            <span className="min-w-0 flex-1 break-words">{l.title}</span>
                            <Lock className="s-muted size-3.5 shrink-0" />
                          </div>
                        )}
                        {openLesson === l.id && (
                          <div className="space-y-3 px-4 pb-4">
                            {l.embed && <iframe src={l.embed} title={l.title} className="aspect-video w-full rounded-[calc(var(--s-radius)*.6)]" allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen />}
                            {l.content && <p className="s-muted text-sm leading-relaxed whitespace-pre-line">{l.content}</p>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {files.length > 0 && (
              <section className="mt-8">
                <h2 className="text-xl font-semibold">Yang kamu dapat</h2>
                <ul className="mt-3 space-y-2">
                  {files.map((f, i) => (
                    <li key={i} className="s-card flex items-center gap-3 px-4 py-3 text-sm">
                      <FileText className="s-muted size-4 shrink-0" /> <span className="min-w-0 flex-1 truncate">{f.name}</span> <span className="s-muted shrink-0 text-xs">{fileSize(f.size)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {reviewList.length > 0 && (
              <section className="mt-8 scroll-mt-6" id="ulasan">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <h2 className="text-xl font-semibold">Ulasan pembeli</h2>
                  <p className="flex items-center gap-2 text-sm font-semibold"><Stars value={rating.avg} /> {rating.avg.toFixed(1).replace(".", ",")} dari {rating.count}</p>
                </div>
                <ul className="mt-3 space-y-3">
                  {reviewList.map((r, i) => (
                    <li key={i} className="s-card p-4 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate font-semibold">{r.name}</span>
                        <Stars value={r.rating} />
                      </div>
                      {r.body && <p className="mt-2 leading-relaxed break-words whitespace-pre-line">{r.body}</p>}
                      {r.reply && <p className="s-muted mt-3 border-l-2 border-[var(--s-border)] pl-3 text-[13px] break-words"><b>Balasan penjual:</b> {r.reply}</p>}
                      <p className="s-muted mt-2 flex items-center gap-1 text-xs"><ShieldCheck className="size-3" /> Pembeli terverifikasi · {formatDate(r.createdAt, { day: "numeric", month: "short", year: "numeric" })}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <div className="min-w-0">
            <Form method="post" className="s-card space-y-5 p-5 lg:sticky lg:top-6" id="checkout">
              {p.type === "donation" ? (
                <div>
                  <p className="text-sm font-semibold">Pilih nominal</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {(s.suggested?.length ? s.suggested : [p.price, p.price * 2, p.price * 5]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setAmount(v)}
                        className={cx("rounded-[calc(var(--s-radius)*.6)] border px-3 py-3 text-sm font-bold transition", amount === v ? "s-btn border-transparent" : "border-[var(--s-border)]")}
                      >
                        {rupiah(v)}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center overflow-hidden rounded-[calc(var(--s-radius)*0.6)] border border-[var(--s-border)] bg-[color-mix(in_srgb,var(--s-surface)_70%,transparent)] focus-within:outline-2 focus-within:outline-[var(--s-accent)]">
                    <span className="s-muted flex shrink-0 items-center border-r border-[var(--s-border)] px-3 py-2.5 text-sm font-medium select-none">Rp</span>
                    <input
                      name="amount"
                      inputMode="numeric"
                      aria-label="Nominal donasi"
                      className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-[var(--s-text)] placeholder:opacity-70 focus:outline-none"
                      value={amount || ""}
                      onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, "")))}
                      placeholder="Nominal lain"
                    />
                  </div>
                  <p className={cx("mt-1.5 text-xs", amount >= p.price && "s-muted")} style={amount < p.price ? { color: "#dc2626" } : undefined}>Minimal {rupiah(p.price)}</p>
                </div>
              ) : (
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    {saleEndsAt && <SaleTimer to={saleEndsAt} />}
                    {strike && (
                      <p className="s-muted text-sm">
                        <span className="line-through">{rupiah(strike)}</span>{" "}
                        <span className="rounded-full px-1.5 py-0.5 text-xs font-bold" style={{ background: "var(--s-accent)", color: "var(--s-accent-text)" }}>
                          -{Math.round((1 - price / strike) * 100)}%
                        </span>
                      </p>
                    )}
                    <p className="text-3xl font-bold tracking-tight">{priceLabel(price)}</p>
                  </div>
                  {multi && !soldOut && (
                    <div className="flex items-center gap-1 rounded-full border border-[var(--s-border)] p-1">
                      <button type="button" aria-label="Kurangi" onClick={() => setQty(Math.max(1, qty - 1))} className="grid size-8 place-items-center rounded-full hover:bg-black/5"><Minus className="size-4" /></button>
                      <span className="w-6 text-center font-bold tabular-nums">{qty}</span>
                      <button type="button" aria-label="Tambah" onClick={() => setQty(Math.min(remaining ?? 20, 20, qty + 1))} className="grid size-8 place-items-center rounded-full hover:bg-black/5"><Plus className="size-4" /></button>
                    </div>
                  )}
                  <input type="hidden" name="quantity" value={qty} />
                </div>
              )}

              {p.type === "booking" && (
                <SlotPicker settings={s} booked={booked} date={slotDate} time={slotTime} onDate={(d) => { setSlotDate(d); setSlotTime(null); }} onTime={setSlotTime} />
              )}

              <div className="space-y-3">
                <label className="block">
                  <span className="s-muted mb-1 block text-xs font-semibold">Nama lengkap</span>
                  <input name="name" required className="s-input" placeholder="Nama kamu" autoComplete="name" />
                </label>
                <label className="block">
                  <span className="s-muted mb-1 block text-xs font-semibold">Email</span>
                  <input name="email" type="email" required className="s-input" placeholder="Produk dikirim ke email ini" autoComplete="email" />
                </label>
                <label className="block">
                  <span className="s-muted mb-1 block text-xs font-semibold">
                    No. WhatsApp{p.type === "physical" || p.type === "booking" ? "" : " (opsional)"}
                  </span>
                  <input name="phone" type="tel" className="s-input" placeholder="08123456789" required={p.type === "physical" || p.type === "booking"} autoComplete="tel" />
                </label>
                {p.type === "physical" && (
                  <>
                    <label className="block">
                      <span className="s-muted mb-1 block text-xs font-semibold">Alamat lengkap</span>
                      <textarea name="address" required className="s-input min-h-20" placeholder="Jalan, RT/RW, kelurahan, kecamatan" autoComplete="street-address" />
                    </label>
                    <div className="grid grid-cols-[1fr_120px] gap-2.5">
                      <label className="block min-w-0">
                        <span className="s-muted mb-1 block text-xs font-semibold">Kota/Kabupaten</span>
                        <input name="city" required className="s-input" placeholder="Kota/Kabupaten" autoComplete="address-level2" />
                      </label>
                      <label className="block min-w-0">
                        <span className="s-muted mb-1 block text-xs font-semibold">Kode pos</span>
                        <input name="postalCode" className="s-input" placeholder="12345" inputMode="numeric" autoComplete="postal-code" />
                      </label>
                    </div>
                  </>
                )}
                {(p.type === "donation" || p.type === "booking" || p.type === "physical") && (
                  <label className="block">
                    <span className="s-muted mb-1 block text-xs font-semibold">
                      {p.type === "donation" ? "Pesan untuk kreator (opsional)" : "Catatan (opsional)"}
                    </span>
                    <input name="note" className="s-input" placeholder={p.type === "donation" ? "Tulis dukunganmu…" : "Catatan tambahan…"} />
                  </label>
                )}
              </div>

              {p.type !== "donation" && value > 0 && (
                <div>
                  <input type="hidden" name="discountCode" value={promo?.code ?? ""} />
                  {promo ? (
                    <div className="flex items-center justify-between gap-2 rounded-[calc(var(--s-radius)*.6)] px-3 py-2.5 text-sm" style={{ background: "color-mix(in srgb, var(--s-accent) 10%, transparent)" }}>
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold"><TicketPercent className="size-4 shrink-0" style={{ color: "var(--s-accent)" }} /> <span className="break-all">{promo.code}</span> <span className="s-muted font-normal">hemat {rupiah(discount)}</span></span>
                      <button type="button" aria-label="Hapus kode promo" onClick={() => { setPromo(null); setPromoCode(""); }} className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-black/5"><X className="size-4" /></button>
                    </div>
                  ) : promoOpen ? (
                    <div>
                      <div className="flex gap-2">
                        <input
                          value={promoCode}
                          onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyPromo(promoCode); } }}
                          className="s-input min-w-0 flex-1 font-mono uppercase"
                          placeholder="KODEPROMO"
                          aria-label="Kode promo"
                          autoCapitalize="characters"
                        />
                        <button type="button" onClick={() => applyPromo(promoCode)} disabled={promoFetcher.state !== "idle"} className="shrink-0 rounded-[var(--s-btn)] border border-[var(--s-border)] px-4 text-sm font-semibold disabled:opacity-50">
                          {promoFetcher.state !== "idle" ? <Loader2 className="size-4 animate-spin" /> : "Pakai"}
                        </button>
                      </div>
                      {promoFetcher.data?.promoError && <p className="mt-1.5 text-xs" style={{ color: "#dc2626" }}>{promoFetcher.data.promoError}</p>}
                    </div>
                  ) : (
                    <button type="button" onClick={() => setPromoOpen(true)} className="s-muted flex items-center gap-1.5 text-sm font-semibold hover:opacity-80">
                      <TicketPercent className="size-4" /> Punya kode promo?
                    </button>
                  )}
                </div>
              )}

              {(discount > 0 || shipping > 0) && (
                <div className="space-y-1.5 border-t border-[var(--s-border)] pt-4 text-sm">
                  <Row label={multi && qty > 1 ? `${p.title} × ${qty}` : p.title} value={rupiah(value)} />
                  {shipping > 0 && <Row label="Ongkir" value={rupiah(shipping)} />}
                  {discount > 0 && promo && <Row label={`Promo ${promo.code}`} value={`-${rupiah(discount)}`} accent />}
                  <Row label="Total" value={<b>{priceLabel(total)}</b>} />
                </div>
              )}

              {actionData && "error" in actionData && <p className="rounded-xl px-3 py-2 text-sm" style={{ background: "rgba(220,38,38,.1)", color: "#dc2626" }}>{actionData.error}</p>}

              <div className="hidden lg:block">
                <CheckoutButton total={total} disabled={!canBuy} submitting={submitting} label={soldOut ? "Habis" : eventPast ? "Event sudah lewat" : !store.ready && !free ? "Pembayaran belum aktif" : undefined} />
              </div>
              <p className="s-muted flex items-center justify-center gap-1.5 text-center text-xs"><ShieldCheck className="size-3.5 shrink-0" /> {free ? "Gratis, tanpa pembayaran. Akses langsung terbuka." : "Bayar via QRIS: semua e-wallet & m-banking"}</p>
            </Form>
          </div>
        </div>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--s-border)] p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden" style={{ background: "color-mix(in srgb, var(--s-surface) 85%, transparent)" }}>
        <CheckoutButton form="checkout" total={total} disabled={!canBuy} submitting={submitting} label={soldOut ? "Habis" : eventPast ? "Event sudah lewat" : !store.ready && !free ? "Pembayaran belum aktif" : p.type === "booking" && !slotTime ? "Pilih jadwal dulu" : undefined} />
      </div>
    </div>
  );
}

function CheckoutButton({ total, disabled, submitting, label, form }: { total: number; disabled: boolean; submitting: boolean; label?: string; form?: string }) {
  return (
    <button form={form} disabled={disabled || submitting} className="s-btn flex h-13 w-full items-center justify-center gap-2 px-5 py-3.5 text-[15px] font-bold disabled:opacity-50">
      {submitting && <Loader2 className="size-4 animate-spin" />}
      {label ?? (total === 0 ? "Dapatkan gratis" : `Bayar ${rupiah(total)}`)}
    </button>
  );
}

function Row({ label, value, accent }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="s-muted min-w-0 truncate">{label}</span>
      <span className="shrink-0 tabular-nums" style={accent ? { color: "var(--s-accent)" } : undefined}>{value}</span>
    </div>
  );
}

function Stars({ value, size = "size-3.5" }: { value: number; size?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value.toFixed(1)} dari 5 bintang`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={size} style={{ color: "#f59e0b", fill: value >= i - 0.25 ? "#f59e0b" : "transparent" }} />
      ))}
    </span>
  );
}

function SaleTimer({ to }: { to: string }) {
  const end = new Date(to + ":00+07:00").getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, end - (now ?? end - 1));
  const d = Math.floor(left / 86400_000);
  const h = Math.floor((left % 86400_000) / 3600_000);
  const m = Math.floor((left % 3600_000) / 60_000);
  const sec = Math.floor((left % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <p className="mb-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: "var(--s-accent)", color: "var(--s-accent-text)" }}>
      <Flame className="size-3.5" /> Flash sale berakhir {now === null ? "" : `${d > 0 ? `${d}h ` : ""}${pad(h)}:${pad(m)}:${pad(sec)}`}
    </p>
  );
}

function Chip({ icon: Icon, children }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <span className="s-card inline-flex max-w-full items-center gap-1.5 !rounded-full px-3 py-1.5 text-[13px] font-medium">
      <Icon className="size-3.5 shrink-0 opacity-70" /> <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

function SlotPicker({
  settings: s,
  booked,
  date,
  time,
  onDate,
  onTime,
}: {
  settings: { weekdays?: number[]; times?: string[]; daysAhead?: number };
  booked: string[];
  date: string | null;
  time: string | null;
  onDate: (d: string) => void;
  onTime: (t: string) => void;
}) {
  const days = useMemo(
    () =>
      availableDays(s).map((day) => ({
        day,
        dow: new Date(day + "T12:00:00+07:00").getUTCDay(),
        label: Number(day.slice(8)),
        month: formatDate(day + "T12:00:00+07:00", { month: "short" }),
      })),
    [s.daysAhead, s.weekdays],
  );

  const freeTimes = (day: string) =>
    (s.times ?? []).filter((t) => !booked.includes(`${day} ${t}`) && new Date(`${day}T${t}:00+07:00`).getTime() > Date.now() + 30 * 60_000);

  return (
    <div>
      <p className="text-sm font-semibold">Pilih jadwal</p>
      <input type="hidden" name="slotDate" value={date ?? ""} />
      <input type="hidden" name="slotTime" value={time ?? ""} />
      {days.length === 0 ? (
        <p className="s-muted mt-2 text-sm">Belum ada jadwal tersedia.</p>
      ) : (
        <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {days.map((d) => {
            const full = freeTimes(d.day).length === 0;
            return (
              <button
                key={d.day}
                type="button"
                disabled={full}
                onClick={() => onDate(d.day)}
                className={cx(
                  "flex w-14 shrink-0 flex-col items-center rounded-[calc(var(--s-radius)*.6)] border py-2 transition disabled:opacity-35",
                  date === d.day ? "s-btn border-transparent" : "border-[var(--s-border)]",
                )}
              >
                <span className="text-[11px] opacity-70">{WEEKDAYS[d.dow]}</span>
                <span className="text-lg leading-tight font-bold">{d.label}</span>
                <span className="text-[10px] opacity-70">{d.month}</span>
              </button>
            );
          })}
        </div>
      )}
      {date && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {freeTimes(date).map((t) => (
            <button key={t} type="button" onClick={() => onTime(t)} className={cx("rounded-[calc(var(--s-radius)*.6)] border py-2 text-sm font-semibold", time === t ? "s-btn border-transparent" : "border-[var(--s-border)]")}>
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
