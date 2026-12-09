import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Block } from "./blocks";
import type { Db } from "./db.server";
import { stores, type reviews } from "./schema";

/** Copies a review into the store's testimonial block, creating the block after the last product when missing. */
export async function featureReview(db: Db, store: typeof stores.$inferSelect, r: typeof reviews.$inferSelect): Promise<string | null> {
  if (!r.body) return "Ulasan tanpa teks tidak bisa dijadikan testimoni";
  const item = { name: r.buyerName.slice(0, 60), role: "Pembeli terverifikasi", text: r.body.slice(0, 500), rating: r.rating };
  const fresh = await db.query.stores.findFirst({ where: eq(stores.id, store.id), columns: { blocks: true } });
  const blocks: Block[] = [...(fresh?.blocks ?? store.blocks)];
  const at = blocks.findIndex((b) => b.type === "testimonial");
  if (at >= 0) {
    const b = blocks[at] as Extract<Block, { type: "testimonial" }>;
    blocks[at] = { ...b, items: [item, ...b.items].slice(0, 12) };
  } else {
    const lastProduct = blocks.map((b) => b.type).lastIndexOf("product");
    blocks.splice(lastProduct + 1, 0, { id: nanoid(8), type: "testimonial", items: [item] });
  }
  await db.update(stores).set({ blocks }).where(eq(stores.id, store.id));
  return null;
}
