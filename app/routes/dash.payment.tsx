import { eq } from "drizzle-orm";
import { useEffect, useRef, useState } from "react";
import { data, useFetcher } from "react-router";
import { CheckCircle2, ClipboardPaste, ImageUp, Info, ShieldCheck } from "lucide-react";
import { QrisCard } from "~/components/QrisCard";
import { QrisUploader } from "~/components/QrisUploader";
import { Alert, Button, Card, CardHeader, PageHeader, Switch, Textarea } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { qrSvg } from "~/lib/qr.server";
import { inspectQris, toDynamicQris } from "~/lib/qris";
import { stores } from "~/lib/schema";
import type { Route } from "./+types/dash.payment";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Pembayaran QRIS · ${BRAND.name}` }];

const SAMPLE = 25000;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { store } = await requireStore(request, context.cloudflare.env);
  let preview = null;
  if (store.qrisPayload) {
    const payload = toDynamicQris(store.qrisPayload, SAMPLE + 123);
    preview = { payload, svg: await qrSvg(payload) };
  }
  return { merchant: store.qrisMerchant, connected: Boolean(store.qrisPayload), uniqueCode: store.uniqueCode, preview };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const form = await request.formData();
  const db = getDb(env);
  if (form.get("intent") === "unique") {
    await db.update(stores).set({ uniqueCode: form.get("uniqueCode") === "on" }).where(eq(stores.id, store.id));
    return { ok: true };
  }
  if (form.get("intent") === "remove") {
    await db.update(stores).set({ qrisPayload: null, qrisMerchant: null }).where(eq(stores.id, store.id));
    return { ok: true };
  }
  const payload = String(form.get("payload") ?? "").trim();
  try {
    const info = inspectQris(payload);
    if (info.dynamic) return data({ error: "Ini QRIS dinamis (sekali pakai). Gunakan QRIS statis dari aplikasi merchant-mu." }, { status: 400 });
    await db.update(stores).set({ qrisPayload: payload, qrisMerchant: info.merchant }).where(eq(stores.id, store.id));
    return { ok: true };
  } catch (e) {
    return data({ error: (e as Error).message }, { status: 400 });
  }
}

export default function Payment({ loaderData }: Route.ComponentProps) {
  const [editing, setEditing] = useState(!loaderData.connected);
  const [unique, setUnique] = useState(loaderData.uniqueCode);
  const uniqueFetcher = useFetcher<{ ok?: boolean; error?: string }>();

  useEffect(() => setEditing(!loaderData.connected), [loaderData.connected]);
  useEffect(() => setUnique(loaderData.uniqueCode), [loaderData.uniqueCode]);

  return (
    <div className="animate-rise">
      <PageHeader title="Pembayaran QRIS" desc={`Pembeli membayar langsung ke QRIS-mu. ${BRAND.name} tidak pernah memegang uangmu.`} />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          {editing ? (
            <QrisUploader onDone={() => setEditing(false)} canCancel={loaderData.connected} onCancel={() => setEditing(false)} />
          ) : (
            <Card>
              <div className="flex flex-wrap items-start gap-4 p-5">
                <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-ok-soft text-ok">
                  <CheckCircle2 className="size-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold">QRIS terhubung</p>
                  <p className="break-words text-sm text-muted">Merchant: <b className="text-ink">{loaderData.merchant}</b></p>
                  <p className="mt-2 text-[13px] text-muted">Setiap order akan dibuatkan QRIS dinamis dengan nominal yang sudah terisi, jadi pembeli tidak perlu mengetik angka.</p>
                </div>
                <Button variant="secondary" size="sm" className="shrink-0" onClick={() => setEditing(true)}>Ganti</Button>
              </div>
            </Card>
          )}

          <Card>
            <CardHeader
              title="Kode unik"
              desc="Supaya setiap pembayaran mudah dicocokkan di mutasi"
              action={uniqueFetcher.state === "idle" && uniqueFetcher.data?.ok ? <span className="text-xs font-semibold text-ok">Tersimpan</span> : null}
            />
            <div className="p-5">
              <uniqueFetcher.Form method="post" onChange={(e) => uniqueFetcher.submit(e.currentTarget)}>
                <input type="hidden" name="intent" value="unique" />
                <Switch
                  name="uniqueCode"
                  checked={unique}
                  onChange={setUnique}
                  label="Tambahkan kode unik ke nominal"
                  desc="Contoh: harga Rp50.000 menjadi Rp50.137. Tiga digit terakhir membedakan tiap order yang sedang menunggu bayar."
                />
              </uniqueFetcher.Form>
              {uniqueFetcher.data?.error && <Alert tone="bad" className="mt-4">{uniqueFetcher.data.error}</Alert>}
              {!unique && <Alert className="mt-4">Tanpa kode unik, dua order dengan harga sama akan sulit dibedakan. Minta pembeli upload bukti bayar.</Alert>}
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="flex items-center gap-2 font-bold"><Info className="size-4" /> Cara kerjanya</h3>
            <ol className="mt-3 space-y-3 text-sm text-ink-2">
              {[
                `Pembeli checkout. ${BRAND.name} membuat QRIS dengan nominal + kode unik, misalnya Rp50.137.`,
                "Pembeli scan dan bayar dari m-banking atau e-wallet apa pun, lalu menekan \"Saya sudah bayar\" (bisa sambil upload bukti).",
                "Kamu dapat notifikasi. Cek mutasi QRIS di aplikasi merchant, cocokkan nominalnya, lalu tap Konfirmasi.",
                "Produk otomatis terkirim ke email pembeli: file, akses kelas, tiket, atau detail jadwal.",
              ].map((t, i) => (
                <li key={i} className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">{i + 1}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="min-w-0">
          <div className="sticky top-6">
            <p className="mb-3 text-center text-xs font-semibold tracking-wide text-muted uppercase">Pratinjau di sisi pembeli</p>
            {loaderData.preview ? (
              <QrisCard svg={loaderData.preview.svg} payload={loaderData.preview.payload} merchant={loaderData.merchant ?? ""} amount={SAMPLE + 123} />
            ) : (
              <div className="grid aspect-[3/4] place-items-center rounded-3xl border-2 border-dashed border-line-2 p-8 text-center text-sm text-muted">
                Pratinjau QRIS muncul setelah kamu menghubungkan QRIS.
              </div>
            )}
            {loaderData.preview && (
              <p className="mt-3 flex items-start gap-2 text-xs text-muted">
                <ShieldCheck className="size-4 shrink-0 text-ok" />
                Coba scan pakai aplikasi bank. Nama merchant dan nominal Rp25.123 harus muncul otomatis. Tidak perlu diselesaikan.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
