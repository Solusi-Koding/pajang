import { and, eq } from "drizzle-orm";
import { getDb } from "~/lib/db.server";
import { orders, productFiles, products, stores } from "~/lib/schema";
import { serveObject } from "~/lib/storage.server";
import { watermarkedFile } from "~/lib/watermark.server";
import type { Route } from "./+types/store.download";

export async function loader({ params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: eq(orders.id, params.id) });
  if (!order || order.status !== "paid") throw new Response("Belum lunas", { status: 403 });
  const file = await db.query.productFiles.findFirst({
    where: and(eq(productFiles.id, params.fileId), eq(productFiles.productId, order.productId)),
  });
  if (!file) throw new Response("Not found", { status: 404 });

  if (/\.pdf$/i.test(file.name)) {
    const product = await db.query.products.findFirst({ where: eq(products.id, file.productId), columns: { settings: true } });
    if (product?.settings.watermark) {
      const store = await db.query.stores.findFirst({ where: eq(stores.id, order.storeId), columns: { name: true } });
      const body = await watermarkedFile(env, {
        key: file.key,
        orderId: order.id,
        fileId: file.id,
        buyer: { name: order.buyerName, email: order.buyerEmail, code: order.code },
        storeName: store?.name ?? "",
      });
      if (body) {
        return new Response(body as BodyInit, {
          headers: {
            "content-type": "application/pdf",
            "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
            "cache-control": "private, max-age=0",
            "x-content-type-options": "nosniff",
          },
        });
      }
    }
  }
  return serveObject(env, file.key, { download: file.name });
}
