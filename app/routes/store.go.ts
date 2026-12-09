import { redirect } from "react-router";
import { linkTargets } from "~/lib/blocks";
import { trackClick } from "~/lib/stats.server";
import { requireStorefront } from "~/lib/storefront.server";
import type { Route } from "./+types/store.go";

// Only URLs already on the store page can be reached, so /go/ is never an open redirect.
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env, ctx } = context.cloudflare;
  const store = await requireStorefront(request, env);
  const target = params["*"] ?? "";
  const hit = linkTargets(store.blocks.filter((b) => !b.hidden), store.socials).find((t) => t.target === target);
  if (!hit) throw redirect("/");
  trackClick(env, ctx, request, store.id, target);
  return new Response(null, { status: 302, headers: { Location: hit.url, "Cache-Control": "no-store" } });
}
