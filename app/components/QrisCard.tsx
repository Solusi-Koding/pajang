import { Download } from "lucide-react";
import { rupiah } from "~/lib/format";

export function QrisCard({ svg, merchant, amount, payload, compact }: { svg: string; merchant: string; amount: number; payload: string; compact?: boolean }) {
  async function download() {
    const QR = (await import("qrcode")).default;
    const url = await QR.toDataURL(payload, { width: 900, margin: 3, errorCorrectionLevel: "M" });
    const a = document.createElement("a");
    a.href = url;
    a.download = `QRIS-${amount}.png`;
    a.click();
  }
  return (
    <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-3xl bg-white text-[#111] shadow-[0_20px_50px_-20px_rgba(0,0,0,.35)] ring-1 ring-black/5">
      <div className="flex items-center justify-between bg-[#111] px-5 py-3 text-white">
        <span className="text-lg font-black tracking-tight italic">QRIS</span>
        <span className="text-[10px] leading-tight text-white/70">QR Code Standar<br />Pembayaran Nasional</span>
      </div>
      <div className="px-6 pt-5 text-center">
        <p className="truncate text-sm font-bold uppercase">{merchant}</p>
        <div className={compact ? "mx-auto mt-4 w-full max-w-44 [&_svg]:h-auto [&_svg]:w-full" : "mx-auto mt-4 w-full max-w-56 [&_svg]:h-auto [&_svg]:w-full"} dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="mt-4 text-[11px] font-medium text-black/50">Total bayar</p>
        <p className="text-2xl font-extrabold tabular-nums">{rupiah(amount)}</p>
      </div>
      <button type="button" onClick={download} className="mt-4 flex w-full items-center justify-center gap-2 border-t border-black/5 py-3 text-xs font-semibold text-black/60 hover:bg-black/[.03]">
        <Download className="size-3.5" /> Simpan gambar QRIS
      </button>
    </div>
  );
}
