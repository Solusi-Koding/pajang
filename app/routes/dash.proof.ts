import { and, eq } from "drizzle-orm";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { orders } from "~/lib/schema";
import { serveObject } from "~/lib/storage.server";
import type { Route } from "./+types/dash.proof";

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  if (params.kind !== "order") throw new Response("Not found", { status: 404 });
  const { store } = await requireStore(request, env);
  const key = (await getDb(env).query.orders.findFirst({ where: and(eq(orders.id, params.id), eq(orders.storeId, store.id)) }))?.proofKey;
  if (!key) throw new Response("Not found", { status: 404 });
  return serveObject(env, key);
}
