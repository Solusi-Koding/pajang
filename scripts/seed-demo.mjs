#!/usr/bin/env node
// Fills an empty Pajang database with a sample store: products, a course, orders, reviews, promos and 30 days of stats.
// Usage: npm run demo [-- --remote] [-- --reset]
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { customAlphabet, nanoid } from "nanoid";

const args = new Set(process.argv.slice(2));
const where = args.has("--remote") ? "--remote" : "--local";
const EMAIL = "demo@example.com";
const PASSWORD = "demo12345";

const work = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "pajang-demo-"));
const wrangler = (...a) => execFileSync("npx", ["wrangler", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const query = (sql) => JSON.parse(wrangler("d1", "execute", "DB", where, "--json", "--command", sql))[0].results;

if (query("SELECT count(*) AS n FROM user")[0].n > 0) {
  if (!args.has("--reset")) {
    console.error("This database already has an owner. Run `npm run demo -- --reset` to wipe it and load the demo instead.");
    process.exit(1);
  }
  const tables = ["lesson_progress", "reviews", "orders", "lessons", "product_files", "products", "categories", "discounts", "daily_stats", "link_clicks", "search_queries", "api_tokens", "stores", "session", "account", "verification", "user", "job_runs"];
  wrangler("d1", "execute", "DB", where, "--command", tables.map((t) => `DELETE FROM ${t};`).join(" "));
}

const TZ = "Asia/Jakarta";
const now = Date.now();
const DAY = 86400_000;
const jDay = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(t));
const at = (offsetDays, time) => jDay(now + offsetDays * DAY) + "T" + time;
const id = (n = 12) => nanoid(n);
const code = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);
const q = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") return String(v);
  if (v instanceof Date) return String(v.getTime());
  if (typeof v === "object") v = JSON.stringify(v);
  return "'" + String(v).replace(/'/g, "''") + "'";
};
const sql = [];
const insert = (table, row) => sql.push(`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(q).join(", ")});`);

function crc16(s) {
  let crc = 0xffff;
  for (const c of Buffer.from(s, "utf8")) {
    crc ^= c << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
const tlv = (tag, v) => tag + String(v.length).padStart(2, "0") + v;
// A well-formed QRIS for a merchant that doesn't exist: checkout renders, but no payment can go through.
const qrisBody =
  tlv("00", "01") + tlv("01", "11") +
  tlv("26", tlv("00", "ID.CO.PAJANG.DEMO") + tlv("01", "936000000000000000") + tlv("02", "DEMO000001") + tlv("03", "UMI")) +
  tlv("51", tlv("00", "ID.CO.QRIS.WWW") + tlv("02", "ID0000000000000") + tlv("03", "UMI")) +
  tlv("52", "5815") + tlv("53", "360") + tlv("58", "ID") + tlv("59", "KIRANA STUDIO DEMO") + tlv("60", "JAKARTA") + tlv("61", "10110") + "6304";
const qris = qrisBody + crc16(qrisBody);

const userId = id(24);
insert("user", { id: userId, name: "Kirana Larasati", email: EMAIL, email_verified: true, created_at: new Date(now - 40 * DAY), updated_at: new Date(now) });
insert("account", { id: id(24), account_id: userId, provider_id: "credential", user_id: userId, password: await hashPassword(PASSWORD), created_at: new Date(now - 40 * DAY), updated_at: new Date(now) });

const storeId = id();
const cats = [
  { id: id(10), name: "Kelas & sesi", slug: "kelas-sesi", types: ["course", "event", "booking"] },
  { id: id(10), name: "Aset digital", slug: "aset-digital", types: ["digital", "link"] },
  { id: id(10), name: "Merchandise", slug: "merchandise", types: ["physical"] },
];
cats.forEach((c, i) => insert("categories", { id: c.id, store_id: storeId, name: c.name, slug: c.slug, position: i, created_at: new Date(now - 35 * DAY) }));

const thanks = "Terima kasih sudah mendukung! Kalau ada pertanyaan, balas saja email konfirmasinya ya.";
const SEEDS = [
  {
    key: "course", type: "course", title: "Kelas Ilustrasi Digital dari Nol", tagline: "18 materi video, dari sketsa sampai siap jual", price: 249000, compare: 399000, cover: "demo/course.jpg", featured: true,
    description: "Belajar menggambar karakter lucu di tablet, mulai dari bentuk dasar, warna, sampai menyiapkan file untuk dijual.\n\nCocok untuk pemula. Akses selamanya, termasuk materi baru.",
    settings: { certificate: true },
  },
  {
    key: "brush", type: "digital", title: "Brush Pack Tropis untuk Procreate", tagline: "60 brush daun, bunga, dan tekstur kertas", price: 89000, cover: "demo/brush.jpg", featured: true,
    description: "Kumpulan brush yang aku pakai sehari-hari untuk ilustrasi bertema tropis.\n\nIsi paket: 60 brush, 12 palet warna, dan panduan instalasi bergambar.",
    settings: { salePrice: 49000, saleEndsAt: at(2, "23:59") },
  },
  {
    key: "workshop", type: "event", title: "Workshop Live: Karakter Lucu", tagline: "Zoom, 2 jam, dapat rekaman", price: 75000, cover: "demo/workshop.jpg",
    description: "Kita gambar bareng 3 karakter dari nol. Cocok untuk pemula, siapkan tablet atau kertas dan pensil.",
    settings: { eventAt: at(9, "19:00"), location: "Zoom", onlineUrl: "https://zoom.us/j/0000000000", quota: 80 },
  },
  {
    key: "review", type: "booking", title: "Review Portofolio 1:1", tagline: "45 menit via Google Meet", price: 150000, cover: "demo/consult.jpg",
    description: "Kirim portofoliomu, kita bahas bareng apa yang perlu diperbaiki supaya lebih dilirik klien.",
    settings: { durationMin: 45, weekdays: [1, 2, 3, 4, 5], times: ["10:00", "13:00", "16:00", "19:30"], daysAhead: 21, meetingUrl: "https://meet.google.com/xxx-demo-xxx" },
  },
  {
    key: "merch", type: "physical", title: "Sticker Pack + Tote Bag", tagline: "Edisi kucing & tanaman", price: 85000, cover: "demo/merch.jpg",
    description: "Satu set 24 stiker vinyl tahan air dan tote bag kanvas. Dikirim dari Jakarta.",
    settings: { stock: 40, shippingFee: 15000 },
  },
  {
    key: "ebook", type: "link", title: "Komunitas Ilustrator Pemula", tagline: "Grup Telegram + Notion referensi", price: 25000, cover: "demo/ebook.jpg",
    description: "Ruang ngobrol, tanya jawab, dan kumpulan referensi yang selalu diperbarui.",
    settings: { accessUrl: "https://t.me/contoh_grup_demo", accessNote: "Masuk lewat link di atas, lalu kenalan di topik #halo ya!" },
  },
  {
    key: "coffee", type: "donation", title: "Traktir Kopi", tagline: "Dukung aku terus bikin tutorial gratis", price: 10000, cover: "demo/coffee.jpg",
    description: "Setiap kopi bikin aku semangat bikin tutorial gratis berikutnya.",
    settings: { suggested: [10000, 25000, 50000, 100000] },
  },
];
const P = {};
SEEDS.forEach((s, i) => {
  const p = { id: id(), ...s, slug: s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) };
  P[s.key] = p;
  insert("products", {
    id: p.id, store_id: storeId, type: s.type, title: s.title, slug: p.slug, tagline: s.tagline, description: s.description,
    price: s.price, compare_price: s.compare ?? null, cover_key: s.cover, published: true,
    settings: { thankYou: thanks, ...s.settings }, category_ids: cats.filter((c) => c.types.includes(s.type)).map((c) => c.id),
    featured: Boolean(s.featured), created_at: new Date(now - (30 - i) * DAY),
  });
});

const fileKey = `files/demo-${id(8)}.txt`;
const filePath = join(work, "brush.txt");
writeFileSync(filePath, "Ini contoh file produk digital di toko demo Pajang.\nDi toko sungguhan, pembeli menerima file aslimu setelah pembayaran dikonfirmasi.\n");
wrangler("r2", "object", "put", `pajang-media/${fileKey}`, "--file", filePath, "--content-type", "text/plain; charset=utf-8", where);
insert("product_files", { id: id(), product_id: P.brush.id, key: fileKey, name: "brush-pack-tropis.txt", size: 160, created_at: new Date(now - 29 * DAY) });

[
  ["Mulai di sini", "Kenalan & alat yang dibutuhkan", true],
  ["Mulai di sini", "Bentuk dasar karakter", false],
  ["Mulai di sini", "Ekspresi wajah yang hidup", false],
  ["Warna", "Memilih palet yang lucu", false],
  ["Warna", "Shading sederhana", false],
  ["Siap jual", "Menyiapkan file untuk stiker", false],
  ["Siap jual", "Foto produk pakai HP", false],
].forEach(([section, title, preview, video], i) =>
  insert("lessons", {
    id: id(), product_id: P.course.id, section, title, position: i, preview, video_url: video ?? null,
    content: "Materi contoh untuk toko demo. Di kelas sungguhan kamu bisa menulis teks, menyematkan video YouTube atau Vimeo, dan membuka materi pratinjau gratis.",
  }),
);

const BUYERS = ["Rina Puspita", "Dimas Prakoso", "Ayu Lestari", "Fajar Nugraha", "Sinta Maharani", "Bagus Wicaksono", "Nadia Putri", "Yoga Saputra", "Tari Wulandari", "Rizky Ramadhan", "Maya Anggraini", "Hendra Gunawan", "Laras Kinanti", "Galih Pratama"];
const MIX = ["brush", "course", "brush", "coffee", "workshop", "brush", "merch", "ebook", "review", "course", "coffee", "brush", "course", "merch"];
const paid = [];
for (let i = 0; i < 48; i++) {
  const p = P[MIX[(i * 5 + 3) % MIX.length]];
  const created = now - ((i * 0.61) % 28) * DAY - (i % 6) * 3600_000;
  const status = i < 3 ? "review" : i === 3 ? "pending" : i === 4 ? "expired" : "paid";
  const unit = p.type === "donation" ? [10000, 25000, 50000, 100000][i % 4] : p.settings.salePrice && i % 3 ? p.settings.salePrice : p.price;
  const ship = p.type === "physical" ? 15000 : 0;
  const unique = 1 + ((i * 53) % 298);
  const name = BUYERS[i % BUYERS.length];
  const fresh = status === "review" || status === "pending";
  const createdAt = fresh ? now - (i + 1) * 1500_000 : created;
  const row = {
    id: id(16), code: code(), store_id: storeId, product_id: p.id, product_title: p.title,
    buyer_name: name, buyer_email: name.toLowerCase().replace(/\s+/g, ".") + "@example.com", buyer_phone: "0812" + String(30000000 + i * 7919).slice(0, 8),
    quantity: 1, subtotal: unit + ship, unique_code: unique, total: unit + ship + unique, status,
    details: p.type === "physical" ? { address: `Jl. Kenanga No. ${i + 3}`, city: "Bandung", postalCode: "40115", shippingFee: ship, ...(i % 2 ? { trackingNumber: "JNE" + (8800000 + i) } : {}) }
      : p.type === "booking" ? { slotDate: at(2 + (i % 5), "00:00").slice(0, 10), slotTime: ["10:00", "13:00", "16:00"][i % 3] }
      : p.type === "donation" ? { note: ["Semangat terus kak!", "Tutorialnya ngebantu banget 🙏", "Ditunggu konten berikutnya"][i % 3] } : {},
    expires_at: new Date(createdAt + DAY), claimed_at: status === "review" ? new Date(now - (i + 1) * 600_000) : null,
    paid_at: status === "paid" ? new Date(created + 20 * 60_000) : null, created_at: new Date(createdAt),
  };
  insert("orders", row);
  if (status === "paid") paid.push({ ...row, product: p });
}

const REVIEWS = [
  [5, "Penjelasannya runtut banget. Dua minggu sudah bisa jual stiker pertamaku!", "Ikut senang! Ditunggu karyanya di grup ya 💜"],
  [5, "Brush-nya rapi dan teksturnya cantik. Sudah kupakai untuk banyak proyek."],
  [5, "Masukannya spesifik dan langsung bisa dipraktikkan. Worth it."],
  [4, "Materinya padat, cuma pengin ada lebih banyak latihan warna."],
  [5, "Workshop-nya seru, rekamannya juga dikirim cepat."],
  [5, "Stikernya tebal dan warnanya keluar banget. Tote bag-nya juga kokoh."],
];
const reviewed = new Set();
let r = 0;
for (const o of paid) {
  if (r >= REVIEWS.length) break;
  if (o.product.type === "donation" || reviewed.has(o.product.id + o.buyer_name)) continue;
  reviewed.add(o.product.id + o.buyer_name);
  const [rating, body, reply] = REVIEWS[r++];
  insert("reviews", { id: id(), store_id: storeId, product_id: o.product.id, order_id: o.id, buyer_name: o.buyer_name, rating, body, reply: reply ?? "", hidden: false, created_at: new Date(o.paid_at.getTime() + DAY), updated_at: new Date(o.paid_at.getTime() + DAY) });
}

insert("discounts", { id: id(), store_id: storeId, code: "BELAJAR20", kind: "percent", value: 20, product_ids: [P.course.id], min_order: 0, quota: 50, starts_at: null, ends_at: null, active: true, created_at: new Date(now - 10 * DAY) });
insert("discounts", { id: id(), store_id: storeId, code: "TEMANBARU", kind: "amount", value: 15000, product_ids: [], min_order: 50000, quota: null, starts_at: null, ends_at: null, active: true, created_at: new Date(now - 5 * DAY) });

const b = () => id(8);
const blocks = [
  { id: b(), type: "stats", items: [{ value: "12rb+", label: "murid" }, { value: "4.9★", label: "rating kelas" }, { value: "60+", label: "brush gratis" }] },
  { id: b(), type: "product", productId: P.course.id, style: "featured" },
  { id: b(), type: "countdown", title: "Promo Brush Pack Tropis berakhir dalam", to: at(2, "23:59"), url: `/p/${P.brush.slug}`, label: "Ambil harga promo" },
  { id: b(), type: "catalog", title: "Semua karya & kelas", sort: "featured", layout: "grid", limit: 6, search: true, chips: true },
  { id: b(), type: "voucher", title: "Diskon 20% kelas ilustrasi", code: "BELAJAR20", desc: "Pakai saat checkout Kelas Ilustrasi Digital dari Nol." },
  { id: b(), type: "gallery", keys: ["demo/brush.jpg", "demo/merch.jpg", "demo/course.jpg"], cols: 3 },
  {
    id: b(), type: "testimonial", items: [
      { name: "Rina", role: "Peserta kelas", text: "Penjelasannya runtut banget. Dua minggu sudah bisa jual stiker pertamaku!", rating: 5 },
      { name: "Dimas", role: "Review portofolio", text: "Masukannya spesifik dan langsung bisa dipraktikkan. Worth it.", rating: 5 },
      { name: "Ayu", role: "Pembeli brush pack", text: "Brush-nya rapi, teksturnya cantik. Sudah kupakai untuk banyak proyek.", rating: 5 },
    ],
  },
  { id: b(), type: "link", title: "Tutorial gratis di YouTube", subtitle: "Video baru tiap Kamis", url: "https://youtube.com", emoji: "🎬", highlight: true },
  {
    id: b(), type: "affiliate", title: "Perlengkapan yang aku pakai", layout: "scroll", items: [
      { id: b(), title: "Headphone Bluetooth ANC 40 Jam", url: "https://shopee.co.id/", imageKey: "demo/aff-headphone.jpg", price: 289000, comparePrice: 459000 },
      { id: b(), title: "Lampu Meja LED Kayu", url: "https://www.tokopedia.com/", imageKey: "demo/aff-lamp.jpg", price: 64000, badge: "Favorit" },
      { id: b(), title: "Tumbler Stainless 500 ml", url: "https://shopee.co.id/", imageKey: "demo/aff-tumbler.jpg", price: 79000 },
    ],
  },
  { id: b(), type: "product", productId: P.coffee.id, style: "compact" },
  {
    id: b(), type: "faq", title: "Pertanyaan umum", items: [
      { q: "Bagaimana cara bayar?", a: "Scan QRIS dari e-wallet atau m-banking apa pun. Nominal sudah terisi otomatis." },
      { q: "Kapan produk dikirim?", a: "Produk digital dan kelas terbuka setelah pembayaran dikonfirmasi, biasanya kurang dari 15 menit." },
      { q: "Bisa minta invoice?", a: "Bisa. Balas email konfirmasi pesanan, nanti aku kirimkan." },
    ],
  },
];
const socials = { instagram: "kirana.studio", tiktok: "kirana.studio", youtube: "kiranastudio", email: "halo@example.com" };
insert("stores", {
  id: storeId, user_id: userId, username: "toko", name: "Kirana Studio",
  bio: "Ilustrator & pengajar dari Bandung. Brush, kelas, dan merchandise untuk kamu yang suka gambar lucu ✨",
  avatar_key: "demo/avatar.jpg",
  theme: {
    preset: "kertas", layout: "banner", coverKey: "demo/banner.jpg", accent: "#5b3fd6", headingFont: "Bricolage Grotesque", font: "Plus Jakarta Sans",
    bg: { kind: "gradient", from: "#fbf3ee", to: "#efeafb", angle: 160 }, card: "solid", shadow: "soft", button: "pill", radius: 22, motion: true,
  },
  blocks, socials, qris_payload: qris, qris_merchant: "KIRANA STUDIO DEMO", unique_code: true, notify_email: false, setup_step: 99, created_at: new Date(now - 40 * DAY),
});

for (let d = 0; d < 30; d++) {
  const day = jDay(now - d * DAY);
  const base = Math.max(30, Math.round(120 + 45 * Math.sin(d / 2.3) - d * 2.5 + (d % 7 === 5 ? 60 : 0)));
  insert("daily_stats", { store_id: storeId, day, product_id: "", views: base });
  SEEDS.forEach((s, i) => insert("daily_stats", { store_id: storeId, day, product_id: P[s.key].id, views: Math.max(3, Math.round(base / (1.6 + i * 0.7))) }));
}
const targets = [
  ...blocks.filter((x) => ["link", "countdown"].includes(x.type)).map((x) => `b/${x.id}`),
  ...blocks.filter((x) => x.type === "affiliate").flatMap((x) => x.items.map((it) => `b/${x.id}/${it.id}`)),
  "s/instagram", "s/tiktok", "s/youtube",
];
targets.forEach((t, i) => {
  for (let d = 0; d < 30; d++) {
    const n = Math.round(14 / (1 + i * 0.35) + 4 * Math.sin(d / 1.7 + i));
    if (n > 0) insert("link_clicks", { store_id: storeId, day: jDay(now - d * DAY), target: t, clicks: n });
  }
});
[["brush procreate", 34, 1], ["kelas gambar", 21, 1], ["stiker", 17, 1], ["font tulisan tangan", 9, 0], ["template feed instagram", 7, 0], ["webinar", 6, 1]].forEach(([qry, n, hit], i) => {
  for (let d = 0; d < 7; d++) insert("search_queries", { store_id: storeId, day: jDay(now - (d + i) * DAY), query: qry, searches: Math.max(1, Math.round(n / 7 + (d % 3))), results: hit ? 1 + (i % 3) : 0 });
});

const file = join(work, "demo.sql");
const storeRow = sql.findIndex((l) => l.startsWith("INSERT INTO stores "));
sql.splice(2, 0, ...sql.splice(storeRow, 1));
writeFileSync(file, sql.join("\n"));
wrangler("d1", "execute", "DB", where, "--file", file);
rmSync(work, { recursive: true, force: true });

console.log(`\nDemo store loaded (${where.slice(2)}): Kirana Studio, ${SEEDS.length} products, ${paid.length + 5} orders.`);
console.log(`Sign in at /masuk with ${EMAIL} / ${PASSWORD}`);
