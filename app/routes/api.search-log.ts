import { logSearch } from "~/lib/catalog.server";
import { requireStorefront } from "~/lib/storefront.server";
import type { Route } from "./+types/api.search-log";

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.cloudflare;
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const store = await requireStorefront(request, env);
  const body = (await request.json().catch(() => null)) as { q?: unknown; n?: unknown } | null;
  if (body && typeof body.q === "string") logSearch(env, ctx, request, store.id, body.q.slice(0, 120), Number(body.n));
  return new Response(null, { status: 204 });
}
