import { and, count, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Db } from "./db.server";
import { rupiah } from "./format";
import { discounts, orders, products, type DiscountKind } from "./schema";

type Discount = typeof discounts.$inferSelect;

export function normalizeCode(v: unknown) {
  return String(v ?? "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 30);
}

export function discountLabel(d: Pick<Discount, "kind" | "value">) {
  return d.kind === "percent" ? `${d.value}%` : rupiah(d.value);
}

export async function usedCount(db: Db, storeId: string, code: string) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.discountCode, code), inArray(orders.status, ["pending", "review", "paid"])));
  return n;
}

// amount is the product value the discount applies to (shipping excluded).
export async function applyDiscount(db: Db, storeId: string, rawCode: string, productId: string, amount: number, now = Date.now()) {
  const code = normalizeCode(rawCode);
  if (!code) throw new Error("Masukkan kode promo");
  const d = await db.query.discounts.findFirst({ where: and(eq(discounts.storeId, storeId), eq(discounts.code, code)) });
  if (!d || !d.active) throw new Error("Kode promo tidak ditemukan");
  if (d.startsAt && d.startsAt.getTime() > now) throw new Error("Kode promo ini belum berlaku");
  if (d.endsAt && d.endsAt.getTime() < now) throw new Error("Kode promo ini sudah berakhir");
  if (d.productIds.length && !d.productIds.includes(productId)) throw new Error("Kode promo ini tidak berlaku untuk produk ini");
  if (d.minOrder && amount < d.minOrder) throw new Error(`Kode ini berlaku untuk pembelian minimal ${rupiah(d.minOrder)}`);
  if (d.quota != null && (await usedCount(db, storeId, code)) >= d.quota) throw new Error("Kuota kode promo ini sudah habis");
  const raw = d.kind === "percent" ? Math.round((amount * Math.min(100, d.value)) / 100) : d.value;
  const off = Math.max(0, Math.min(raw, amount - 1000));
  if (off <= 0) throw new Error("Kode promo ini tidak bisa dipakai untuk nominal ini");
  return { code, amount: off, label: discountLabel(d) };
}

export type DiscountInput = {
  code: string;
  kind: DiscountKind;
  value: number;
  productIds: string[];
  minOrder: number;
  quota: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  active: boolean;
};

/** Creates (no id) or updates a discount code. Returns an error message, or null when saved. */
export async function saveDiscount(db: Db, storeId: string, id: string | null, input: DiscountInput): Promise<string | null> {
  const code = normalizeCode(input.code);
  if (code.length < 3) return "Kode minimal 3 karakter (huruf/angka)";
  const kind: DiscountKind = input.kind === "amount" ? "amount" : "percent";
  const value = Math.floor(input.value);
  if (kind === "percent" && !(value >= 1 && value <= 90)) return "Persentase diskon 1–90%";
  if (kind === "amount" && value < 1000) return "Potongan minimal Rp1.000";
  if (input.startsAt && input.endsAt && input.endsAt <= input.startsAt) return "Waktu berakhir harus setelah waktu mulai";
  const own = new Set((await db.select({ id: products.id }).from(products).where(eq(products.storeId, storeId))).map((p) => p.id));
  const clash = await db.query.discounts.findFirst({ where: and(eq(discounts.storeId, storeId), eq(discounts.code, code)) });
  if (clash && clash.id !== id) return `Kode ${code} sudah dipakai`;
  const values = {
    code,
    kind,
    value,
    productIds: input.productIds.filter((p) => own.has(p)),
    minOrder: Math.max(0, Math.floor(input.minOrder)) || 0,
    quota: input.quota != null && input.quota >= 0 ? Math.floor(input.quota) : null,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    active: input.active,
  };
  if (id) await db.update(discounts).set(values).where(and(eq(discounts.id, id), eq(discounts.storeId, storeId)));
  else await db.insert(discounts).values({ id: nanoid(12), storeId, ...values });
  return null;
}
