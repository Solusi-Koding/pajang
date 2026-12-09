import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { mediaSrc } from "~/lib/themes";
import { cx } from "./ui";

export async function uploadFile(file: File, kind: "image" | "file") {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("kind", kind);
  const res = await fetch("/api/upload", { method: "POST", body: fd });
  const body = (await res.json()) as { key?: string; name?: string; size?: number; error?: string };
  if (!res.ok || !body.key) throw new Error(body.error ?? "Upload gagal");
  return body as { key: string; name: string; size: number };
}

export function ImageUpload({
  name,
  value,
  onChange,
  aspect = "aspect-[4/3]",
  label = "Upload gambar",
  round,
  className,
}: {
  name?: string;
  value: string | null;
  onChange: (key: string | null) => void;
  aspect?: string;
  label?: string;
  round?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(f: File) {
    setBusy(true);
    setError(null);
    try {
      onChange((await uploadFile(f, "image")).key);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cx("group relative", className)}>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      <div
        className={cx(
          "relative overflow-hidden border border-line-2 bg-paper transition hover:border-ink",
          round ? "aspect-square rounded-full" : cx(aspect, "rounded-2xl"),
        )}
      >
        {value ? (
          <img src={mediaSrc(value)} alt="" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-center text-muted">
            <span className="flex flex-col items-center gap-1.5 px-2 text-xs font-semibold">
              <ImagePlus className="size-5" />
              {!round && label}
            </span>
          </div>
        )}
        <button type="button" onClick={() => ref.current?.click()} className="absolute inset-0" aria-label={label} />
        {busy && (
          <div className="absolute inset-0 grid place-items-center bg-white/70">
            <Loader2 className="size-5 animate-spin" />
          </div>
        )}
      </div>
      {value && !busy && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className={cx(
            "absolute z-10 border border-line bg-white/95 p-1.5 text-ink shadow transition hover:bg-bad-soft hover:text-bad focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100",
            round ? "-top-1 -right-1 rounded-full" : "top-2 right-2 rounded-lg",
          )}
          aria-label="Hapus gambar"
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
      {error && <p className="mt-1.5 text-xs text-bad">{error}</p>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
    </div>
  );
}
