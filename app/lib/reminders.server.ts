import { and, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { getDb } from "./db.server";
import { orderLines, sendMail } from "./email.server";
import { appUrl } from "./host.server";
import { orders, stores } from "./schema";

export async function remindAbandoned(env: Env, now = Date.now()) {
  const db = getDb(env);
  const list = await db
    .select()
    .from(orders)
    .where(and(eq(orders.status, "pending"), isNull(orders.remindedAt), lt(orders.createdAt, new Date(now - 3600_000)), gt(orders.expiresAt, new Date(now + 3600_000))))
    .limit(40);
  if (!list.length) return;
  await db.update(orders).set({ remindedAt: new Date(now) }).where(inArray(orders.id, list.map((o) => o.id)));
  const rows = await db.select().from(stores).where(inArray(stores.id, [...new Set(list.map((o) => o.storeId))]));
  const byId = new Map(rows.map((s) => [s.id, s]));
  await Promise.all(
    list.map(async (o) => {
      const store = byId.get(o.storeId);
      if (!store) return;
      const left = Math.max(1, Math.round((o.expiresAt.getTime() - now) / 3600_000));
      await sendMail(env, {
        to: o.buyerEmail,
        subject: `Pesananmu di ${store.name} masih menunggu`,
        heading: "Masih mau lanjut?",
        lines: [`Halo ${o.buyerName}, pesananmu belum dibayar.`, ...orderLines(o), `Pesanan ini otomatis batal sekitar ${left} jam lagi.`],
        cta: { label: "Lanjutkan pembayaran", url: appUrl(env, `/o/${o.id}`) },
      });
    }),
  );
}
