const rp = new Intl.NumberFormat("id-ID");

export function rupiah(n: number) {
  return "Rp" + rp.format(n);
}

export function priceLabel(n: number) {
  return n === 0 ? "Gratis" : rupiah(n);
}

export function shortRupiah(n: number) {
  if (n >= 1_000_000) return "Rp" + (n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1).replace(".", ",") + "jt";
  if (n >= 1000) return "Rp" + Math.round(n / 1000) + "rb";
  return rupiah(n);
}

const TZ = "Asia/Jakarta";

export function formatDate(d: Date | number | string, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) {
  return new Intl.DateTimeFormat("id-ID", { timeZone: TZ, ...opts }).format(new Date(d));
}

export function formatDateTime(d: Date | number | string) {
  return formatDate(d, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function timeAgo(d: Date | number) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "baru saja";
  if (s < 3600) return `${Math.floor(s / 60)} mnt lalu`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} hari lalu`;
  return formatDate(d);
}

export function jakartaDay(d: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

export const STATUS_LABEL: Record<string, string> = {
  pending: "Menunggu bayar",
  review: "Perlu dicek",
  paid: "Lunas",
  rejected: "Ditolak",
  expired: "Kedaluwarsa",
};
