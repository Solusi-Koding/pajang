import type { ProductSettings, ProductType } from "./schema";
import { jakartaDay } from "./format";

export const PRODUCT_TYPES: { type: ProductType; label: string; desc: string; icon: string }[] = [
  { type: "digital", label: "Produk digital", desc: "E-book, template, preset, file apa pun. Link download dikirim otomatis.", icon: "FileDown" },
  { type: "course", label: "Kelas online", desc: "Materi video dan teks per bab, lengkap dengan progres belajar.", icon: "GraduationCap" },
  { type: "link", label: "Akses link", desc: "Grup eksklusif, Notion, Google Drive, atau link rahasia lainnya.", icon: "KeyRound" },
  { type: "event", label: "Event & webinar", desc: "Tiket dengan kuota, jadwal, dan lokasi online/offline.", icon: "Ticket" },
  { type: "booking", label: "Booking jadwal", desc: "Konsultasi, coaching, atau jasa per slot waktu.", icon: "CalendarClock" },
  { type: "physical", label: "Produk fisik", desc: "Barang dengan stok, alamat pengiriman, dan ongkir.", icon: "Package" },
  { type: "donation", label: "Donasi & dukungan", desc: "Pembeli bebas pilih nominal. Cocok untuk traktir kopi.", icon: "HeartHandshake" },
];

type Priced = { price: number; comparePrice?: number | null; settings: { salePrice?: number; saleEndsAt?: string } };

export function saleActive(p: Priced, now = Date.now()) {
  const s = p.settings;
  return Boolean(s.salePrice && s.salePrice < p.price && s.saleEndsAt && new Date(s.saleEndsAt + ":00+07:00").getTime() > now);
}

export function effectivePrice(p: Priced, now = Date.now()) {
  return saleActive(p, now) ? p.settings.salePrice! : p.price;
}

export function strikePrice(p: Priced, now = Date.now()) {
  if (saleActive(p, now)) return p.price;
  return p.comparePrice && p.comparePrice > p.price ? p.comparePrice : null;
}

export function typeLabel(t: ProductType) {
  return PRODUCT_TYPES.find((p) => p.type === t)?.label ?? t;
}

export const WEEKDAYS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

export function availableDays(s: { weekdays?: number[]; daysAhead?: number }, now = Date.now()) {
  const out: string[] = [];
  for (let i = 0; i <= (s.daysAhead ?? 14); i++) {
    const day = jakartaDay(new Date(now + i * 86400_000));
    if ((s.weekdays ?? []).includes(new Date(day + "T12:00:00+07:00").getUTCDay())) out.push(day);
  }
  return out;
}

export const PRODUCT_DEFAULTS: Record<ProductType, { title: string; price: number; settings: ProductSettings }> = {
  digital: { title: "E-book baru", price: 49000, settings: {} },
  course: { title: "Kelas baru", price: 149000, settings: {} },
  link: { title: "Akses eksklusif", price: 25000, settings: {} },
  event: { title: "Webinar baru", price: 50000, settings: { quota: 100 } },
  booking: { title: "Sesi konsultasi 1:1", price: 150000, settings: { durationMin: 60, weekdays: [1, 2, 3, 4, 5], times: ["10:00", "13:00", "16:00"], daysAhead: 14 } },
  physical: { title: "Produk fisik baru", price: 85000, settings: { stock: 10, shippingFee: 15000 } },
  donation: { title: "Traktir aku kopi", price: 10000, settings: { suggested: [10000, 25000, 50000, 100000] } },
};
