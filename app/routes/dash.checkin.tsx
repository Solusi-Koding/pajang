import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { useEffect, useRef, useState } from "react";
import { data, useFetcher, useRevalidator } from "react-router";
import { Camera, CameraOff, CheckCircle2, Keyboard, ScanLine, Ticket, TriangleAlert, XCircle } from "lucide-react";
import { Button, Card, CardHeader, cx, EmptyState, Input, PageHeader } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { formatDateTime } from "~/lib/format";
import { checkInTicket, type CheckInResult } from "~/lib/orders.server";
import { orders, products } from "~/lib/schema";
import type { Route } from "./+types/dash.checkin";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Check-in event · ${BRAND.name}` }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const db = getDb(env);
  const [events, recent] = await Promise.all([
    db
      .select({
        id: products.id,
        title: products.title,
        settings: products.settings,
        tickets: sql<number>`coalesce(sum(case when ${orders.status} = 'paid' then ${orders.quantity} else 0 end), 0)`,
        orders: sql<number>`coalesce(sum(case when ${orders.status} = 'paid' then 1 else 0 end), 0)`,
        checked: sql<number>`coalesce(sum(case when ${orders.checkedInAt} is not null then 1 else 0 end), 0)`,
      })
      .from(products)
      .leftJoin(orders, eq(orders.productId, products.id))
      .where(and(eq(products.storeId, store.id), eq(products.type, "event")))
      .groupBy(products.id),
    db
      .select({ id: orders.id, name: orders.buyerName, title: orders.productTitle, quantity: orders.quantity, at: orders.checkedInAt })
      .from(orders)
      .where(and(eq(orders.storeId, store.id), isNotNull(orders.checkedInAt)))
      .orderBy(desc(orders.checkedInAt))
      .limit(15),
  ]);
  return {
    events: events
      .map((e) => ({ id: e.id, title: e.title, eventAt: e.settings.eventAt ?? null, tickets: Number(e.tickets), orders: Number(e.orders), checked: Number(e.checked) }))
      .sort((a, b) => (b.eventAt ?? "").localeCompare(a.eventAt ?? "")),
    recent,
  };
}

type Result = CheckInResult;

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const token = String((await request.formData()).get("token") ?? "");
  return data<Result>(await checkInTicket(getDb(env), store.id, token));
}

export default function Checkin({ loaderData }: Route.ComponentProps) {
  const { events, recent } = loaderData;
  const fetcher = useFetcher<Result>();
  const revalidator = useRevalidator();
  const [manual, setManual] = useState("");
  const last = useRef<{ token: string; at: number }>({ token: "", at: 0 });

  const submit = (token: string) => {
    const now = Date.now();
    if (token === last.current.token && now - last.current.at < 4000) return;
    last.current = { token, at: now };
    fetcher.submit({ token }, { method: "post" });
  };

  useEffect(() => {
    const r = fetcher.data;
    if (fetcher.state !== "idle" || !r) return;
    navigator.vibrate?.(r.status === "ok" ? 80 : [60, 60, 60]);
    if (r.status === "ok") revalidator.revalidate();
  }, [fetcher.state, fetcher.data]);

  const r = fetcher.state === "idle" ? fetcher.data : undefined;

  return (
    <div className="animate-rise space-y-6">
      <PageHeader title="Check-in event" desc="Scan QR di e-tiket pembeli. Tiket yang sudah dipakai akan ditandai." />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <Scanner onCode={submit} />
          {r && (
            <Card className={cx("flex items-start gap-4 p-5", r.status === "ok" ? "border-ok/40 bg-ok-soft" : r.status === "already" ? "border-warn/40 bg-warn-soft" : "border-bad/40 bg-bad-soft")} role="status" aria-live="polite">
              {r.status === "ok" ? <CheckCircle2 className="size-8 shrink-0 text-ok" /> : r.status === "already" ? <TriangleAlert className="size-8 shrink-0 text-warn" /> : <XCircle className="size-8 shrink-0 text-bad" />}
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-lg font-bold">{r.message}</p>
                {r.name && <p className="mt-1"><b>{r.name}</b>{r.quantity && r.quantity > 1 ? ` · ${r.quantity} orang` : ""}</p>}
                {r.title && <p className="text-ink-2">{r.title}</p>}
                {r.at && <p className="mt-1 text-xs text-ink-2">Check-in sebelumnya: {r.at}</p>}
              </div>
            </Card>
          )}
          <Card className="p-4">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (manual.trim()) submit(manual.trim());
                setManual("");
              }}
            >
              <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Atau ketik kode order, mis. K7QM2X" icon={<Keyboard className="size-4" />} className="min-w-0 flex-1 font-mono uppercase" aria-label="Kode order" />
              <Button className="shrink-0" loading={fetcher.state !== "idle"}>Cek</Button>
            </form>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Event" />
            {events.length === 0 ? (
              <EmptyState icon={<Ticket className="size-6" />} title="Belum ada event" desc="Buat produk jenis Event & webinar untuk menjual tiket." />
            ) : (
              <ul className="divide-y divide-line">
                {events.map((e) => (
                  <li key={e.id} className="px-5 py-3">
                    <p className="truncate text-sm font-semibold">{e.title}</p>
                    <p className="text-xs text-muted">{e.eventAt ? formatDateTime(e.eventAt + ":00+07:00") : "Tanggal belum diatur"}</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper">
                      <div className="h-full rounded-full bg-ok" style={{ width: `${e.orders ? (e.checked / e.orders) * 100 : 0}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-muted">{e.checked} dari {e.orders} pesanan sudah check-in · {e.tickets} tiket</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {recent.length > 0 && (
            <Card>
              <CardHeader title="Check-in terakhir" />
              <ul className="divide-y divide-line text-sm">
                {recent.map((x) => (
                  <li key={x.id} className="px-5 py-2.5">
                    <p className="truncate font-semibold">{x.name}{x.quantity > 1 ? ` · ${x.quantity} orang` : ""}</p>
                    <p className="truncate text-xs text-muted">{x.title} · {x.at ? formatDateTime(x.at) : ""}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    (async () => {
      try {
        const jsQR = (await import("jsqr")).default;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        let lastScan = 0;
        const tick = (t: number) => {
          raf = requestAnimationFrame(tick);
          const v = video.current;
          if (!v || !ctx || v.readyState < 2 || t - lastScan < 200) return;
          lastScan = t;
          const w = 480;
          const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360;
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(v, 0, 0, w, h);
          const res = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
          if (res?.data) cb.current(res.data);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        setError((e as Error).name === "NotAllowedError" ? "Izin kamera ditolak. Aktifkan lewat pengaturan browser." : "Kamera tidak bisa dibuka di perangkat ini.");
        setOn(false);
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on]);

  return (
    <Card className="overflow-hidden">
      <div className="relative aspect-[4/3] bg-ink">
        <video ref={video} playsInline muted className={cx("size-full object-cover", !on && "hidden")} />
        {on ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="size-56 rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,.35)]" />
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
            <ScanLine className="size-10 text-brand" />
            <p className="text-sm text-white/70">{error ?? "Arahkan kamera ke QR di e-tiket pembeli."}</p>
            <Button variant="brand" onClick={() => { setError(null); setOn(true); }}><Camera className="size-4" /> Nyalakan kamera</Button>
          </div>
        )}
      </div>
      {on && (
        <div className="flex justify-end p-3">
          <Button size="sm" variant="secondary" onClick={() => setOn(false)}><CameraOff className="size-4" /> Matikan kamera</Button>
        </div>
      )}
    </Card>
  );
}
