import { and, eq, gte, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { customAlphabet, nanoid } from "nanoid";
import { getDb, type Db } from "./db.server";
import { applyDiscount } from "./discounts.server";
import { orderLines, sendMail } from "./email.server";
import { formatDateTime, rupiah } from "./format";
import { availableDays, effectivePrice } from "./products";
import { appUrl } from "./host.server";
import { orders, products, stores, user, type OrderDetails } from "./schema";

type Store = typeof stores.$inferSelect;
type Product = typeof products.$inferSelect;
type Order = typeof orders.$inferSelect;

const ACTIVE: Order["status"][] = ["pending", "review", "paid"];
const ORDER_TTL_MS = 24 * 60 * 60 * 1000;
const shortCode = customAlphabet("23456789ABCDEFGHJKLMNPQRSTUVWXYZ", 6);

export async function pickUniqueCode(db: Db, storeId: string, subtotal: number, enabled: boolean) {
  if (!enabled) return 0;
  const taken = await db
    .select({ total: orders.total })
    .from(orders)
    .where(
      and(
        eq(orders.storeId, storeId),
        inArray(orders.status, ["pending", "review"]),
        gte(orders.total, subtotal + 1),
        lte(orders.total, subtotal + 999),
      ),
    );
  const used = new Set(taken.map((t) => t.total - subtotal));
  for (let attempt = 0; attempt < 60; attempt++) {
    const c = 1 + Math.floor(Math.random() * 299);
    if (!used.has(c)) return c;
  }
  for (let c = 300; c <= 999; c++) if (!used.has(c)) return c;
  throw new Error("Terlalu banyak order menunggu pembayaran dengan nominal yang sama. Coba lagi sebentar.");
}

export const DAY = 86400_000;

export async function soldCount(db: Db, productId: string) {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${orders.quantity}), 0)` })
    .from(orders)
    .where(and(eq(orders.productId, productId), inArray(orders.status, ACTIVE)));
  return Number(row?.n ?? 0);
}

export async function remainingStock(db: Db, product: Product) {
  if (product.type === "event" && product.settings.quota) {
    return Math.max(0, product.settings.quota - (await soldCount(db, product.id)));
  }
  if (product.type === "physical" && product.settings.stock != null) {
    return Math.max(0, product.settings.stock - (await soldCount(db, product.id)));
  }
  return null;
}

export async function bookedSlots(db: Db, productId: string) {
  const rows = await db
    .select({ details: orders.details })
    .from(orders)
    .where(and(eq(orders.productId, productId), inArray(orders.status, ACTIVE)));
  return rows.map((r) => `${r.details.slotDate} ${r.details.slotTime}`);
}

// The pre-checks above can't stop two simultaneous checkouts. After inserting, the earliest
// orders win and a late one that would oversell (or double-book a slot) removes itself.
async function settleRace(db: Db, product: Product, orderId: string, details: OrderDetails) {
  const limit = product.type === "event" ? product.settings.quota : product.type === "physical" ? product.settings.stock : undefined;
  const isBooking = product.type === "booking";
  if (limit == null && !isBooking) return;
  const rows = await db
    .select({ id: orders.id, quantity: orders.quantity, details: orders.details, createdAt: orders.createdAt })
    .from(orders)
    .where(and(eq(orders.productId, product.id), inArray(orders.status, ACTIVE)))
    .orderBy(orders.createdAt, orders.id);
  let used = 0;
  let lost = false;
  for (const r of rows) {
    if (isBooking) {
      if (r.id === orderId) break;
      if (r.details.slotDate === details.slotDate && r.details.slotTime === details.slotTime) lost = true;
    } else {
      used += r.quantity;
      if (r.id === orderId) {
        lost = used > (limit ?? Infinity);
        break;
      }
    }
  }
  if (!lost) return;
  await db.delete(orders).where(eq(orders.id, orderId));
  throw new Error(isBooking ? "Jadwal itu baru saja diambil orang lain. Pilih jadwal lain ya." : "Maaf, stoknya baru saja habis.");
}

export type CheckoutInput = {
  name: string;
  email: string;
  phone: string;
  quantity: number;
  amount?: number;
  details: OrderDetails;
  discountCode?: string;
};

export async function createOrder(env: Env, store: Store, product: Product, input: CheckoutInput) {
  const db = getDb(env);
  const qty = Number.isFinite(input.quantity) ? Math.floor(input.quantity) : 1;
  let quantity = product.type === "physical" || product.type === "event" ? Math.max(1, Math.min(20, qty)) : 1;
  let unit = effectivePrice(product);
  if (product.type === "donation") {
    unit = Math.round(input.amount ?? 0);
    if (unit < Math.max(1000, product.price)) throw new Error(`Nominal minimal ${rupiah(Math.max(1000, product.price))}`);
    if (unit > 50_000_000) throw new Error("Nominal terlalu besar");
    quantity = 1;
  }

  if (product.type === "event" && product.settings.eventAt && new Date(product.settings.eventAt + ":00+07:00").getTime() < Date.now()) {
    throw new Error("Event ini sudah lewat.");
  }

  const spam = await db
    .select({ n: sql<number>`count(*)` })
    .from(orders)
    .where(and(eq(orders.storeId, store.id), eq(orders.buyerEmail, input.email.toLowerCase()), or(eq(orders.status, "pending"), eq(orders.total, 0)), gte(orders.createdAt, new Date(Date.now() - 3600_000))));
  if (Number(spam[0]?.n ?? 0) >= 5) throw new Error("Kamu punya banyak pesanan yang belum dibayar. Selesaikan dulu pesanan sebelumnya ya.");

  const remaining = await remainingStock(db, product);
  if (remaining !== null && remaining < quantity) {
    throw new Error(remaining === 0 ? "Maaf, sudah habis." : `Sisa ${remaining} saja.`);
  }

  const details: OrderDetails = { note: input.details.note?.slice(0, 500) };
  if (product.type === "booking") {
    const { slotDate, slotTime } = input.details;
    if (!slotDate || !slotTime) throw new Error("Pilih jadwal terlebih dahulu");
    if (!product.settings.times?.includes(slotTime)) throw new Error("Jam tidak tersedia");
    if (!availableDays(product.settings).includes(slotDate)) throw new Error("Tanggal tidak tersedia");
    if (new Date(`${slotDate}T${slotTime}:00+07:00`).getTime() < Date.now()) throw new Error("Jadwal itu sudah lewat");
    const taken = await bookedSlots(db, product.id);
    if (taken.includes(`${slotDate} ${slotTime}`)) throw new Error("Jadwal itu baru saja diambil orang lain. Pilih jadwal lain ya.");
    Object.assign(details, { slotDate, slotTime });
  }
  if (product.type === "physical") {
    const { address, city, postalCode } = input.details;
    if (!address || !city) throw new Error("Alamat pengiriman wajib diisi");
    Object.assign(details, { address: address.slice(0, 500), city: city.slice(0, 100), postalCode: postalCode?.slice(0, 10) });
    details.shippingFee = product.settings.shippingFee ?? 0;
  }

  const value = unit * quantity;
  let discount = 0;
  let discountCode: string | null = null;
  if (input.discountCode && value > 0 && product.type !== "donation") {
    const d = await applyDiscount(db, store.id, input.discountCode, product.id, value);
    discount = d.amount;
    discountCode = d.code;
    details.discountLabel = d.label;
  }

  const subtotal = value - discount + (details.shippingFee ?? 0);
  const free = subtotal <= 0;
  if (!free && !store.qrisPayload) throw new Error("Toko ini belum mengaktifkan pembayaran QRIS.");
  const uniqueCode = free ? 0 : await pickUniqueCode(db, store.id, subtotal, store.uniqueCode);

  const order: typeof orders.$inferInsert = {
    storeId: store.id,
    buyerName: input.name.slice(0, 100),
    buyerEmail: input.email.toLowerCase().slice(0, 200),
    buyerPhone: input.phone.slice(0, 30),
    expiresAt: new Date(Date.now() + ORDER_TTL_MS),
    id: nanoid(16),
    code: shortCode(),
    productId: product.id,
    productTitle: product.title,
    quantity,
    subtotal: Math.max(0, subtotal),
    uniqueCode,
    total: Math.max(0, subtotal) + uniqueCode,
    details,
    discount,
    discountCode,
  };
  await db.insert(orders).values(order);
  await settleRace(db, product, order.id!, details);

  if (free) return (await confirmOrder(env, store, order.id!)) as Order;

  const url = appUrl(env, `/o/${order.id}`);
  await sendMail(env, {
    to: order.buyerEmail,
    subject: `Selesaikan pembayaran ${order.code} di ${store.name}`,
    heading: "Satu langkah lagi",
    lines: [
      `Halo ${order.buyerName}, pesananmu sudah dibuat.`,
      ...orderLines({ code: order.code!, productTitle: product.title, total: order.total! }),
      "Bayar dengan scan QRIS di halaman pesanan. Pastikan nominalnya sama persis sampai 3 digit terakhir.",
    ],
    cta: { label: "Bayar sekarang", url },
    replyTo: await sellerEmail(db, store),
  });
  return order as Order;
}

async function sellerOf(db: Db, store: Store) {
  return db.query.user.findFirst({ where: eq(user.id, store.userId) });
}

export async function sellerEmail(db: Db, store: Store) {
  return (await sellerOf(db, store))?.email;
}

export async function claimPaid(env: Env, store: Store, order: Order, proofKey: string | null) {
  const db = getDb(env);
  if (order.status !== "pending" && order.status !== "review") return;
  await db
    .update(orders)
    .set({ status: "review", claimedAt: new Date(), proofKey: proofKey ?? order.proofKey })
    .where(eq(orders.id, order.id));

  const seller = await sellerOf(db, store);
  if (!seller) return;
  const url = appUrl(env, `/dasbor/order/${order.id}`);
  if (store.notifyEmail) {
    await sendMail(env, {
      to: seller.email,
      subject: `Cek pembayaran ${rupiah(order.total)} dari ${order.buyerName}`,
      heading: "Ada pembayaran yang perlu dicek",
      lines: [
        ...orderLines(order),
        `Cocokkan nominal ${rupiah(order.total)} di mutasi QRIS-mu, lalu konfirmasi supaya produk langsung terkirim ke pembeli.`,
      ],
      cta: { label: "Cek & konfirmasi", url },
    });
  }
}

export async function confirmOrder(env: Env, store: Store, orderId: string) {
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.storeId, store.id)) });
  if (!order) throw new Error("Order tidak ditemukan");
  if (order.status === "paid") return order;
  const now = new Date();
  const updated = await db
    .update(orders)
    .set({ status: "paid", paidAt: now })
    .where(and(eq(orders.id, order.id), ne(orders.status, "paid")))
    .returning({ id: orders.id });
  if (updated.length === 0) return order;

  const product = await db.query.products.findFirst({ where: eq(products.id, order.productId) });
  const url = appUrl(env, `/o/${order.id}`);
  const access: Record<string, string> = {
    digital: "File-mu sudah bisa diunduh.",
    course: "Kelasnya sudah terbuka. Selamat belajar!",
    link: "Akses link-nya sudah terbuka.",
    event: "Tiketmu sudah aktif. Tunjukkan QR tiket di halaman pesanan saat datang.",
    booking: `Jadwalmu terkonfirmasi: ${order.details.slotDate ?? ""} pukul ${order.details.slotTime ?? ""} WIB.`,
    physical: "Pesananmu segera dikemas dan dikirim.",
    donation: "Terima kasih banyak atas dukunganmu!",
  };
  const message = product ? access[product.type] : "";
  const free = order.total === 0;
await sendMail(env, {
    to: order.buyerEmail,
    subject: free ? `Pesanan berhasil: ${order.productTitle}` : `Pembayaran diterima: ${order.productTitle}`,
    heading: free ? "Pesananmu sudah aktif" : "Pembayaran kamu sudah dikonfirmasi",
    lines: [...orderLines(order), message, product?.settings.thankYou ?? ""].filter(Boolean),
    cta: { label: "Buka pesanan", url },
    replyTo: await sellerEmail(db, store),
  });
  return { ...order, status: "paid" as const };
}

export async function rejectOrder(env: Env, store: Store, orderId: string, reason: string) {
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.storeId, store.id)) });
  if (!order || order.status === "paid") throw new Error("Order tidak bisa ditolak");
  await db
    .update(orders)
    .set({ status: "rejected", details: { ...order.details, rejectReason: reason.slice(0, 300) } })
    .where(eq(orders.id, order.id));
  await sendMail(env, {
    to: order.buyerEmail,
    subject: `Pembayaran ${order.code} belum diterima`,
    heading: "Pembayaran belum bisa dikonfirmasi",
    lines: [
      ...orderLines(order),
      reason ? `Catatan dari penjual: ${reason}` : "Penjual belum menemukan pembayaran dengan nominal tersebut.",
      "Kalau kamu merasa sudah membayar, balas email ini dengan bukti transfer.",
    ],
    cta: { label: "Lihat pesanan", url: appUrl(env, `/o/${order.id}`) },
    replyTo: await sellerEmail(db, store),
  });
}

export async function expireOrders(env: Env) {
  const db = getDb(env);
  await db
    .update(orders)
    .set({ status: "expired" })
    .where(and(eq(orders.status, "pending"), lt(orders.expiresAt, new Date())));
}

export async function setTracking(env: Env, store: Store, orderId: string, raw: string) {
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.storeId, store.id)) });
  if (!order) throw new Error("Order tidak ditemukan");
  const trackingNumber = raw.trim().slice(0, 100);
  await db.update(orders).set({ details: { ...order.details, trackingNumber } }).where(eq(orders.id, order.id));
  if (trackingNumber) {
    await sendMail(env, {
      to: order.buyerEmail,
      subject: `Pesanan ${order.code} sudah dikirim`,
      heading: "Pesananmu dalam perjalanan",
      lines: [`${order.productTitle} sudah dikirim.`, `Nomor resi: ${trackingNumber}`],
      cta: { label: "Lihat pesanan", url: appUrl(env, `/o/${order.id}`) },
    });
  }
}

export type CheckInResult = { status: "ok" | "already" | "invalid"; message: string; name?: string; title?: string; quantity?: number; at?: string };

/** Accepts the ticket QR value (PJT:<orderId>) or the 6-character order code. */
export async function checkInTicket(db: Db, storeId: string, token: string): Promise<CheckInResult> {
  const raw = token.trim();
  const byId = raw.match(/^PJT:([A-Za-z0-9_-]{8,32})$/);
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const order = byId
    ? await db.query.orders.findFirst({ where: and(eq(orders.id, byId[1]), eq(orders.storeId, storeId)) })
    : code.length === 6
      ? await db.query.orders.findFirst({ where: and(eq(orders.code, code), eq(orders.storeId, storeId)) })
      : undefined;
  if (!order) return { status: "invalid", message: "Tiket tidak dikenali di tokomu." };
  const product = await db.query.products.findFirst({ where: eq(products.id, order.productId), columns: { type: true } });
  if (product?.type !== "event") return { status: "invalid", message: `${order.code} bukan tiket event.` };
  if (order.status !== "paid") return { status: "invalid", message: `Tiket ${order.code} belum lunas.`, name: order.buyerName, title: order.productTitle };
  const base = { name: order.buyerName, title: order.productTitle, quantity: order.quantity };
  if (order.checkedInAt) return { status: "already", message: "Tiket ini sudah dipakai check-in.", at: formatDateTime(order.checkedInAt), ...base };
  const updated = await db.update(orders).set({ checkedInAt: new Date() }).where(and(eq(orders.id, order.id), sql`${orders.checkedInAt} is null`)).returning({ id: orders.id });
  if (!updated.length) return { status: "already", message: "Tiket ini baru saja dipakai check-in.", ...base };
  return { status: "ok", message: "Check-in berhasil", ...base };
}
