import { and, eq } from "drizzle-orm";
import { useState } from "react";
import { data, Form, useNavigation } from "react-router";
import { ArrowLeft, BellRing, CalendarClock, Check, Clock, Copy, Mail, MapPin, MessageCircle, Phone, ScanLine, Send, StickyNote, TicketPercent, Truck, X } from "lucide-react";
import { deliveryText, followUpText, waLink } from "~/lib/wa";
import { Alert, Badge, Button, Card, CardHeader, Field, Input, LinkButton, Modal, statusTone, Textarea } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { formatDateTime, rupiah, STATUS_LABEL } from "~/lib/format";
import { confirmOrder, rejectOrder, setTracking } from "~/lib/orders.server";
import { orders, products } from "~/lib/schema";
import { appUrl } from "~/lib/host.server";
import type { Route } from "./+types/dash.order";
import { BRAND } from "~/lib/brand";

export const meta = ({ data }: Route.MetaArgs) => [{ title: `Order ${data?.order.code ?? ""} · ${BRAND.name}` }];

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: and(eq(orders.id, params.id), eq(orders.storeId, store.id)) });
  if (!order) throw new Response("Order tidak ditemukan", { status: 404 });
  const product = await db.query.products.findFirst({ where: eq(products.id, order.productId), columns: { type: true } });
  return {
    order,
    type: product?.type ?? "digital",
    buyerUrl: appUrl(env, `/o/${order.id}`),
    storeName: store.name,
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const form = await request.formData();
  const intent = form.get("intent");
  try {
    if (intent === "confirm") await confirmOrder(env, store, params.id);
    if (intent === "reject") await rejectOrder(env, store, params.id, String(form.get("reason") ?? ""));
    if (intent === "tracking") await setTracking(env, store, params.id, String(form.get("tracking") ?? ""));
    return { ok: true, intent };
  } catch (e) {
    return data({ error: (e as Error).message }, { status: 400 });
  }
}

export default function OrderDetail({ loaderData, actionData }: Route.ComponentProps) {
  const { order: o, type, buyerUrl, storeName } = loaderData;
  const nav = useNavigation();
  const busy = (i: string) => nav.state === "submitting" && nav.formData?.get("intent") === i;
  const [rejecting, setRejecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const d = o.details;
  const total = rupiah(o.total);
  const wa = o.buyerPhone ? `https://wa.me/${o.buyerPhone.replace(/\D/g, "").replace(/^0/, "62")}` : null;

  return (
    <div className="animate-rise">
      <LinkButton to="/dasbor/order" variant="ghost" size="sm" className="-ml-3 mb-3"><ArrowLeft className="size-4" /> Order</LinkButton>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{o.code}</h1>
            <Badge tone={statusTone(o.status)}>{STATUS_LABEL[o.status]}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted">Dibuat {formatDateTime(o.createdAt)}</p>
        </div>
      </div>

      {actionData && "error" in actionData && <Alert tone="bad" className="mb-4">{actionData.error}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          {(o.status === "review" || o.status === "pending") && (
            <Card className="overflow-hidden border-brand/30">
              <div className="bg-brand-soft/60 p-5">
                <p className="text-sm font-semibold text-brand-ink">{o.status === "review" ? "Pembeli bilang sudah bayar" : "Pembeli belum menekan “sudah bayar”"}</p>
                <p className="mt-1 text-sm text-ink-2">Cari nominal ini di mutasi QRIS aplikasi merchant-mu:</p>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(String(o.total));
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="mt-3 inline-flex max-w-full items-center gap-3 rounded-2xl bg-card px-4 py-3 shadow-sm"
                >
                  <span className="text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl">
                    {o.uniqueCode ? (<>{total.slice(0, -3)}<span className="text-brand">{total.slice(-3)}</span></>) : total}
                  </span>
                  {copied ? <Check className="size-4 text-ok" /> : <Copy className="size-4 text-muted" />}
                </button>
              </div>
              <div className="flex flex-col gap-2 p-4 sm:flex-row">
                <Form method="post" className="flex-1">
                  <Button name="intent" value="confirm" variant="brand" size="lg" className="w-full" loading={busy("confirm")}>
                    <Check className="size-5" /> Sudah masuk, konfirmasi
                  </Button>
                </Form>
                <Button variant="secondary" size="lg" onClick={() => setRejecting(true)}><X className="size-4" /> Tolak</Button>
              </div>
            </Card>
          )}

          {o.status === "paid" && (
            <Alert tone="ok">Lunas {o.paidAt ? formatDateTime(o.paidAt) : ""}. Akses produk sudah dikirim ke email pembeli.</Alert>
          )}
          {o.status === "rejected" && d.rejectReason && <Alert tone="bad">Ditolak: {d.rejectReason}</Alert>}

          <Card>
            <CardHeader title="Rincian" />
            <dl className="divide-y divide-line text-sm">
              <Row label="Produk" value={`${o.productTitle}${o.quantity > 1 ? ` × ${o.quantity}` : ""}`} />
              {d.shippingFee ? <Row label="Ongkir" value={rupiah(d.shippingFee)} /> : null}
              {o.discount > 0 && <Row label={<span className="inline-flex items-center gap-1.5"><TicketPercent className="size-3.5" /> Promo {o.discountCode}</span>} value={`-${rupiah(o.discount)}`} />}
              <Row label="Subtotal" value={rupiah(o.subtotal)} />
              {o.uniqueCode > 0 && <Row label="Kode unik" value={`+${o.uniqueCode}`} />}
              <Row label="Total" value={<b className="text-base">{total}</b>} />
            </dl>
          </Card>

          {(d.slotDate || d.address || d.note) && (
            <Card>
              <CardHeader title="Detail dari pembeli" />
              <div className="space-y-4 p-5 text-sm">
                {d.slotDate && (
                  <p className="flex gap-3"><CalendarClock className="size-4 shrink-0 text-muted" /> {formatDateTime(`${d.slotDate}T${d.slotTime}:00+07:00`)} WIB</p>
                )}
                {d.address && (
                  <p className="flex gap-3"><MapPin className="size-4 shrink-0 text-muted" /> <span className="min-w-0 break-words whitespace-pre-line">{d.address}{"\n"}{d.city} {d.postalCode}</span></p>
                )}
                {d.note && <p className="flex gap-3"><StickyNote className="size-4 shrink-0 text-muted" /> <span className="min-w-0 break-words">{d.note}</span></p>}
              </div>
            </Card>
          )}

          {type === "physical" && o.status === "paid" && (
            <Card>
              <CardHeader
                title="Pengiriman"
                desc="Pembeli akan dapat email berisi nomor resi"
                action={actionData && "ok" in actionData && actionData.intent === "tracking" ? <span className="text-xs font-semibold text-ok">Tersimpan</span> : null}
              />
              <Form method="post" className="flex flex-col gap-2 p-5 sm:flex-row">
                <input type="hidden" name="intent" value="tracking" />
                <Input name="tracking" defaultValue={d.trackingNumber ?? ""} placeholder="Nomor resi, mis. JNE 0123456789" className="flex-1" />
                <Button loading={busy("tracking")}><Truck className="size-4" /> Simpan</Button>
              </Form>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Pembeli" />
            <div className="space-y-3 p-5 text-sm">
              <p className="break-words font-bold">{o.buyerName}</p>
              <a href={`mailto:${o.buyerEmail}`} className="flex items-center gap-2 break-all text-ink-2 hover:text-ink"><Mail className="size-4 shrink-0 text-muted" /> {o.buyerEmail}</a>
              {o.buyerPhone && <p className="flex items-center gap-2 text-ink-2"><Phone className="size-4 text-muted" /> {o.buyerPhone}</p>}
              {wa && (
                <div className="flex flex-col gap-2 pt-1">
                  {o.status === "paid" ? (
                    <a href={waLink(o.buyerPhone, deliveryText(o, storeName, buyerUrl))} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-[#25d366] px-3 py-2 font-semibold text-white">
                      <Send className="size-4" /> Kirim akses via WhatsApp
                    </a>
                  ) : o.status === "pending" ? (
                    <a href={waLink(o.buyerPhone, followUpText(o, storeName, buyerUrl))} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-[#25d366] px-3 py-2 font-semibold text-white">
                      <Send className="size-4" /> Follow-up via WhatsApp
                    </a>
                  ) : null}
                  <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-[#25d366]/10 px-3 py-2 font-semibold text-[#128c4a]">
                    <MessageCircle className="size-4" /> Chat WhatsApp
                  </a>
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Bukti bayar" />
            <div className="p-5">
              {o.proofKey ? (
                <a href={`/dasbor/bukti/order/${o.id}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-line">
                  <img src={`/dasbor/bukti/order/${o.id}`} alt="Bukti pembayaran" className="max-h-96 w-full object-contain" />
                </a>
              ) : (
                <p className="text-sm text-muted">Pembeli tidak mengunggah bukti. Cocokkan dari nominal saja.</p>
              )}
            </div>
          </Card>

          {(o.checkedInAt || o.remindedAt) && (
            <Card className="space-y-2.5 p-5 text-sm">
              <p className="mb-1 font-bold">Info lain</p>
              {o.checkedInAt && <p className="flex items-center gap-2"><ScanLine className="size-4 shrink-0 text-muted" /> <span className="min-w-0">Check-in {formatDateTime(o.checkedInAt)}</span></p>}
              {o.remindedAt && o.status !== "paid" && <p className="flex items-center gap-2"><BellRing className="size-4 shrink-0 text-muted" /> <span className="min-w-0">Pengingat terkirim {formatDateTime(o.remindedAt)}</span></p>}
            </Card>
          )}

          <Card className="p-5 text-sm">
            <p className="mb-3 font-bold">Linimasa</p>
            <ol className="space-y-3">
              <Step on label="Order dibuat" time={o.createdAt} />
              <Step on={!!o.claimedAt} label="Pembeli menandai sudah bayar" time={o.claimedAt} />
              <Step on={!!o.paidAt} label="Kamu konfirmasi lunas" time={o.paidAt} />
            </ol>
            <a href={buyerUrl} target="_blank" rel="noreferrer" className="mt-4 inline-block text-xs font-semibold text-muted underline underline-offset-4 hover:text-ink">Lihat halaman pembeli</a>
          </Card>
        </div>
      </div>

      <Modal open={rejecting} onClose={() => setRejecting(false)} title="Tolak pembayaran?">
        <Form method="post" className="space-y-4" onSubmit={() => setRejecting(false)}>
          <Field label="Alasan (dikirim ke pembeli)">
            <Textarea name="reason" rows={3} defaultValue="Nominal tersebut belum masuk di mutasi QRIS kami." />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejecting(false)}>Batal</Button>
            <Button name="intent" value="reject" className="bg-bad hover:bg-bad">Tolak</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-5 py-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Step({ on, label, time }: { on: boolean; label: string; time: Date | null }) {
  return (
    <li className="flex gap-3">
      <span className={`mt-1 grid size-4 shrink-0 place-items-center rounded-full ${on ? "bg-ink text-white" : "border border-line-2"}`}>{on && <Check className="size-2.5" />}</span>
      <span className={on ? "" : "text-muted"}>
        {label}
        {time && <span className="block text-xs text-muted"><Clock className="mr-1 inline size-3" />{formatDateTime(time)}</span>}
      </span>
    </li>
  );
}
