import { nanoid } from "nanoid";
import type { AffiliateItem, Block, ProductBlockStyle } from "./blocks";
import type { ProductType } from "./schema";
import type { ThemeConfig } from "./themes";

type P = { id: string; type: ProductType };

export const TEMPLATE_TAGS = ["Kreator", "Affiliate", "Jasa & edukasi", "Jualan", "Event & komunitas"] as const;
export type TemplateTag = (typeof TEMPLATE_TAGS)[number];

export type Template = {
  id: string;
  name: string;
  desc: string;
  tag: TemplateTag;
  isNew?: boolean;
  theme: ThemeConfig;
  build: (products: P[]) => Block[];
};

const id = () => nanoid(8);
const product = (p: P, style: ProductBlockStyle = "card"): Block => ({ id: id(), type: "product", productId: p.id, style });
const heading = (text: string): Block => ({ id: id(), type: "heading", text });
const text = (t: string): Block => ({ id: id(), type: "text", text: t });
const link = (title: string, url: string, emoji?: string, highlight?: boolean, subtitle?: string): Block => ({ id: id(), type: "link", title, subtitle, url, emoji, highlight });
const divider = (style: "line" | "dots" | "space" = "dots"): Block => ({ id: id(), type: "divider", style });
const faq = (title: string, items: [string, string][]): Block => ({ id: id(), type: "faq", title, items: items.map(([q, a]) => ({ q, a })) });
const quotes = (items: [string, string, string, number?][]): Block => ({ id: id(), type: "testimonial", items: items.map(([name, role, t, rating]) => ({ name, role, text: t, rating })) });
const callout = (title: string, text?: string, badge?: string, url?: string, label?: string): Block => ({ id: id(), type: "callout", title, text, badge, url, label });
const affiliate = (title: string, layout: "grid" | "list", items: [string, string, string, number, number?, string?][]): Block => ({
  id: id(),
  type: "affiliate",
  title,
  layout,
  items: items.map(([t, url, img, price, comparePrice, badge]): AffiliateItem => ({ id: id(), title: t, url, imageKey: `demo/aff-${img}.jpg`, price, comparePrice, badge })),
});
const countdown = (title: string, days: number, label: string, time = "19:00"): Block => ({
  id: id(),
  type: "countdown",
  title,
  to: new Date(Date.now() + days * 86400_000).toISOString().slice(0, 11) + time,
  label,
});

const catalog = (title?: string, layout: "grid" | "list" = "grid", limit = 6): Block => ({ id: id(), type: "catalog", title, sort: "featured", layout, limit, search: true, chips: true });

// Past this many products, one catalog block with search beats a long list of single product blocks.
const CATALOG_FROM = 7;

// Puts the products of the preferred types first; the first one gets the featured card.
function lineup(ps: P[], prefer: ProductType[], rest: ProductBlockStyle = "card", lead: ProductBlockStyle = "featured") {
  if (ps.length >= CATALOG_FROM) return [catalog(undefined, rest === "compact" ? "list" : "grid")];
  const rank = (p: P) => (prefer.includes(p.type) ? prefer.indexOf(p.type) : prefer.length);
  return [...ps].sort((a, b) => rank(a) - rank(b)).map((p, i) => product(p, i === 0 ? lead : p.type === "donation" ? "compact" : rest));
}

const PAY_FAQ: [string, string] = ["Bagaimana cara bayar?", "Scan QRIS dari e-wallet atau m-banking apa pun. Nominal sudah terisi otomatis."];

export const TEMPLATES: Template[] = [
  {
    id: "kreator",
    name: "Kreator",
    desc: "Produk unggulan besar, link konten, dan testimoni",
    tag: "Kreator",
    theme: { preset: "malam", layout: "center", card: "glass", radius: 22, headingFont: "Bricolage Grotesque", font: "Plus Jakarta Sans", button: "pill", motion: true },
    build: (ps) => [
      ...lineup(ps, ["course", "digital"]),
      link("Konten terbaru", "https://", "✨", true),
      link("Kolaborasi & endorse", "https://wa.me/", "🤝"),
      quotes([
        ["Rani", "Pembeli", "Materinya jelas dan langsung bisa dipraktikkan. Worth it!"],
        ["Bima", "Subscriber", "Akhirnya ada versi lengkap dari tutorial di kontennya."],
      ]),
    ],
  },
  {
    id: "affiliate",
    name: "Affiliate & Racun Belanja",
    desc: "Etalase link Shopee, Tokopedia, dan TikTok Shop dengan foto & harga",
    tag: "Affiliate",
    theme: { preset: "kertas", layout: "center", card: "solid", headingFont: "Bricolage Grotesque", font: "Plus Jakarta Sans", button: "pill", buttonFill: "solid", radius: 18, accent: "#ee4d2d", bg: { kind: "color", color: "#fff4ee" } },
    build: (ps) => [
      text("Barang yang beneran aku pakai. Klik untuk cek harga terbaru 🛒"),
      affiliate("Racun minggu ini", "grid", [
        ["Serum Niacinamide 10% 20ml", "https://shopee.co.id/", "serum", 89000, 129000],
        ["Tumbler Stainless 900ml Anti Bocor", "https://www.tokopedia.com/", "tumbler", 75000, 99000],
        ["Headphone Bluetooth ANC 40 Jam", "https://shopee.co.id/", "headphone", 289000, 459000, "Terlaris"],
        ["Lampu Meja LED Kayu", "https://www.tiktok.com/", "lamp", 64000],
      ]),
      link("Request review barang", "https://wa.me/", "💬"),
      ...lineup(ps, ["digital", "course"], "card", "card"),
    ],
  },
  {
    id: "reviewer",
    name: "Reviewer Gadget",
    desc: "Daftar barang yang direview, link video, dan produk digitalmu",
    tag: "Affiliate",
    theme: { preset: "malam", layout: "left", card: "outline", headingFont: "Space Grotesk", font: "Inter", button: "rounded", buttonFill: "solid", radius: 14, avatar: "rounded", accent: "#22c55e" },
    build: (ps) => [
      link("Review terbaru di YouTube", "https://youtube.com/", "▶️", true),
      affiliate("Yang aku pakai sehari-hari", "list", [
        ["Headphone Bluetooth ANC 40 Jam", "https://shopee.co.id/", "headphone", 289000, 459000],
        ["Lampu Meja LED untuk Setup", "https://www.tokopedia.com/", "lamp", 64000, undefined, "Best value"],
        ["Tumbler Stainless 900ml", "https://www.tiktok.com/", "tumbler", 75000],
      ]),
      ...lineup(ps, ["digital", "course"], "compact", "card"),
    ],
  },
  {
    id: "mentor",
    name: "Mentor & Coach",
    desc: "Kelas, sesi 1:1, testimoni, dan FAQ",
    tag: "Jasa & edukasi",
    theme: { preset: "sage", layout: "left", card: "solid", buttonFill: "solid", headingFont: "Fraunces", font: "Manrope", radius: 18, avatar: "rounded" },
    build: (ps) => [
      text("Bantu kamu naik level lewat kelas terarah dan sesi 1:1 yang to the point."),
      heading("Program"),
      ...lineup(ps, ["course", "booking", "event"]),
      quotes([
        ["Dimas", "Peserta kelas", "Dalam sebulan portofolioku jauh lebih rapi."],
        ["Ayu", "Klien konsultasi", "Sesinya to the point dan banyak insight."],
      ]),
      faq("Pertanyaan umum", [["Kelasnya bisa diakses berapa lama?", "Selamanya, termasuk update materi."], ["Jadwal sesi 1:1 bagaimana?", "Pilih sendiri slot yang kosong saat checkout."], PAY_FAQ]),
    ],
  },
  {
    id: "toko",
    name: "Toko",
    desc: "Banner, katalog rapi, dan info pengiriman",
    tag: "Jualan",
    theme: { preset: "kertas", layout: "banner", card: "solid", radius: 16, headingFont: "Outfit", font: "Outfit", button: "rounded" },
    build: (ps) => [
      countdown("Promo gratis ongkir berakhir dalam", 5, "Belanja sekarang", "23:59"),
      heading("Koleksi"),
      ...lineup(ps, ["physical", "digital"], "card", "card"),
      divider("dots"),
      faq("Info belanja", [["Kapan pesanan dikirim?", "Maksimal 1×24 jam setelah pembayaran dikonfirmasi."], ["Bisa COD?", "Belum, pembayaran lewat QRIS supaya cepat diproses."], ["Nomor resi?", "Dikirim otomatis ke emailmu begitu paket berangkat."]]),
      link("Tanya stok via WhatsApp", "https://wa.me/", "💬"),
    ],
  },
  {
    id: "katalog",
    name: "Katalog Lengkap",
    desc: "Untuk produk banyak: pencarian, filter kategori, dan urutan terlaris",
    tag: "Jualan",
    isNew: true,
    theme: { preset: "kertas", layout: "left", card: "solid", radius: 18, headingFont: "Bricolage Grotesque", font: "Plus Jakarta Sans", button: "rounded" },
    build: () => [
      callout("Bayar langsung via QRIS", "Produk digital terkirim otomatis begitu pembayaran terkonfirmasi.", "Info"),
      catalog("Semua produk", "grid", 8),
      divider("dots"),
      faq("Pertanyaan umum", [PAY_FAQ, ["Produk tidak ketemu?", "Coba kata lain di kotak pencarian, atau tanya kami lewat WhatsApp."]]),
      link("Tanya via WhatsApp", "https://wa.me/", "💬"),
    ],
  },
  {
    id: "minimal",
    name: "Minimalis",
    desc: "Daftar tombol sederhana, cepat di-scan",
    tag: "Kreator",
    theme: { preset: "kertas", layout: "center", card: "outline", button: "pill", buttonFill: "outline", headingFont: "Instrument Serif", font: "Inter", radius: 28 },
    build: (ps) => [...(ps.length >= CATALOG_FROM ? [catalog(undefined, "list", 8)] : ps.map((p) => product(p, "compact"))), divider("space"), link("Hubungi saya", "https://wa.me/", "💬")],
  },
  {
    id: "fotografer",
    name: "Fotografer & Visual",
    desc: "Galeri karya, paket sesi foto, dan preset",
    tag: "Jasa & edukasi",
    theme: { preset: "malam", layout: "left", card: "flat", headingFont: "Instrument Serif", font: "Inter", button: "square", radius: 2, avatar: "square", bg: { kind: "color", color: "#0d0d0f" } },
    build: (ps) => [
      text("Foto produk, prewedding, dan potret. Berbasis di Jakarta, siap ke luar kota."),
      { id: id(), type: "gallery", keys: [], cols: 3 },
      heading("Paket & produk"),
      ...lineup(ps, ["booking", "digital"], "card", "featured"),
      quotes([["Laras", "Klien prewedding", "Hasilnya natural dan prosesnya santai banget."]]),
      link("Portofolio lengkap", "https://", "📷"),
    ],
  },
  {
    id: "guru",
    name: "Guru & Bimbel",
    desc: "Kelas, les privat, dan materi belajar",
    tag: "Jasa & edukasi",
    theme: { preset: "kertas", layout: "center", card: "solid", headingFont: "Nunito", font: "Nunito", button: "pill", buttonFill: "soft", radius: 24, accent: "#2563eb", bg: { kind: "color", color: "#eef4ff" } },
    build: (ps) => [
      text("Belajar matematika jadi lebih santai. Materi SD sampai SMA, ada les privat juga 📚"),
      heading("Kelas & les"),
      ...lineup(ps, ["course", "booking", "digital"]),
      quotes([["Bu Rina", "Orang tua murid", "Nilai anak saya naik dan dia jadi suka belajar."]]),
      faq("Info belajar", [["Les privat di mana?", "Online lewat Google Meet, jadwal bisa pilih sendiri."], ["Ada uji coba?", "Ada materi pratinjau gratis di setiap kelas."]]),
    ],
  },
  {
    id: "penulis",
    name: "Penulis & E-book",
    desc: "Buku unggulan, cuplikan, dan kelas menulis",
    tag: "Kreator",
    theme: { preset: "kertas", layout: "left", card: "flat", headingFont: "Playfair Display", font: "Lora", button: "rounded", buttonFill: "outline", radius: 10, bg: { kind: "color", color: "#f7f1e5" } },
    build: (ps) => [
      text("“Menulis itu bukan soal bakat, tapi soal duduk dan mulai.”"),
      divider("line"),
      ...lineup(ps, ["digital", "course"]),
      quotes([["Tania", "Pembaca", "Selesai dalam sekali duduk. Hangat dan jujur."]]),
      link("Baca bab pertama gratis", "https://", "📖", true),
    ],
  },
  {
    id: "jasa",
    name: "Freelancer & Jasa",
    desc: "Paket jasa, proses kerja, dan testimoni klien",
    tag: "Jasa & edukasi",
    theme: { preset: "sage", layout: "left", card: "solid", headingFont: "Bricolage Grotesque", font: "Inter", button: "rounded", radius: 14, accent: "#0f766e" },
    build: (ps) => [
      text("Desain logo & identitas brand untuk UMKM. 120+ klien sejak 2020."),
      heading("Paket"),
      ...lineup(ps, ["booking", "digital", "physical"], "card", "featured"),
      heading("Proses kerja"),
      text("1. Brief & diskusi\n2. 3 konsep awal\n3. Revisi sampai 2×\n4. File final + panduan brand"),
      quotes([["Kopi Seduh", "Klien branding", "Cepat tanggap dan hasilnya pas dengan karakter brand kami."]]),
    ],
  },
  {
    id: "bold",
    name: "Bold",
    desc: "Tegas, kotak, kontras tinggi. Beda dari yang lain",
    tag: "Kreator",
    theme: { preset: "kertas", layout: "left", card: "outline", headingFont: "Bricolage Grotesque", font: "JetBrains Mono", button: "square", buttonFill: "solid", radius: 0, avatar: "square", accent: "#111111", bg: { kind: "color", color: "#ffe14d" } },
    build: (ps) => [
      ...lineup(ps, ["digital", "course"], "card", "featured"),
      divider("line"),
      link("Semua karya", "https://", "→"),
    ],
  },
];

export function getTemplate(tid: string) {
  return TEMPLATES.find((t) => t.id === tid) ?? TEMPLATES[0];
}
