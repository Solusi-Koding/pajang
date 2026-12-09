import { redirect } from "react-router";
import { serveObject } from "~/lib/storage.server";
import type { Route } from "./+types/media";

export async function loader({ params, context }: Route.LoaderArgs) {
  const key = params["*"];
  if (key && /^demo\/[\w-]+\.[a-z0-9]+$/.test(key)) throw redirect(`/${key}`, { headers: { "cache-control": "public, max-age=86400" } });
  if (!key?.startsWith("pub/")) throw new Response("Not found", { status: 404 });
  return serveObject(context.cloudflare.env, key, { cache: "public, max-age=31536000, immutable" });
}
