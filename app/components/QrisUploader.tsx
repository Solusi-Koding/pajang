import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { ClipboardPaste, ImageUp } from "lucide-react";
import { Alert, Button, Card, CardHeader, Textarea } from "./ui";

export function QrisUploader({ onDone, canCancel, onCancel }: { onDone: () => void; canCancel: boolean; onCancel: () => void }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const fileRef = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [paste, setPaste] = useState(false);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data && fetcher.data.ok) onDone();
  }, [fetcher.state, fetcher.data]);

  async function decode(file: File) {
    setLocalError(null);
    setScanning(true);
    try {
      const jsQR = (await import("jsqr")).default;
      const bmp = await createImageBitmap(file);
      let found: string | null = null;
      for (const maxSide of [1600, 1000, 700, 2400]) {
        const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
        const w = Math.round(bmp.width * scale);
        const h = Math.round(bmp.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(bmp, 0, 0, w, h);
        const res = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "attemptBoth" });
        if (res?.data) {
          found = res.data;
          break;
        }
      }
      if (!found) throw new Error("QR tidak terbaca. Pakai foto/screenshot QRIS yang lebih jelas, atau tempel kodenya manual.");
      setPayload(found);
      fetcher.submit({ payload: found }, { method: "post", action: "/dasbor/pembayaran" });
    } catch (e) {
      setLocalError((e as Error).message);
    } finally {
      setScanning(false);
    }
  }

  const error = localError ?? (fetcher.data && fetcher.data.error ? fetcher.data.error : null);

  return (
    <Card>
      <CardHeader title="Hubungkan QRIS" desc="Pakai QRIS statis dari GoPay Merchant, ShopeePay, DANA Bisnis, OVO, BRI, BCA, dan lainnya" />
      <div className="space-y-4 p-5">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) decode(f);
          }}
          className="flex w-full flex-col items-center rounded-2xl border-2 border-dashed border-line-2 bg-paper/50 px-6 py-10 text-center transition hover:border-ink hover:bg-paper"
        >
          <div className="grid size-12 place-items-center rounded-2xl bg-card shadow-sm">
            <ImageUp className="size-6" />
          </div>
          <p className="mt-3 font-semibold">{scanning || fetcher.state !== "idle" ? "Membaca QRIS…" : "Upload foto atau screenshot QRIS"}</p>
          <p className="mt-1 text-sm text-muted">Dibaca langsung di perangkatmu, lalu diverifikasi checksum-nya</p>
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && decode(e.target.files[0])} />

        {error && <Alert tone="bad">{error}</Alert>}

        {paste ? (
          <fetcher.Form method="post" action="/dasbor/pembayaran" className="space-y-3">
            <Textarea name="payload" value={payload} onChange={(e) => setPayload(e.target.value)} placeholder="00020101021126…" className="font-mono text-xs" rows={4} />
            <Button loading={fetcher.state !== "idle"}>Simpan kode</Button>
          </fetcher.Form>
        ) : (
          <button type="button" onClick={() => setPaste(true)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
            <ClipboardPaste className="size-4" /> Tempel kode QRIS manual
          </button>
        )}
        {canCancel && (
          <div className="border-t border-line pt-4">
            <Button variant="ghost" size="sm" onClick={onCancel}>Batal</Button>
          </div>
        )}
      </div>
    </Card>
  );
}
