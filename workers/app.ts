import { createRequestHandler } from "react-router";
import { maybeRunMaintenance, runMaintenance } from "../app/lib/maintenance.server";

const NOINDEX_PATH = /^\/(dasbor|masuk|daftar|mulai|siapkan|keluar|lupa-password|atur-password|o|go|api|mcp)(\/|$)/;

declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      env: Env;
      ctx: ExecutionContext;
    };
  }
}

const requestHandler = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE);

export default {
  async fetch(request, env, ctx) {
    maybeRunMaintenance(env, ctx);
    const res = await requestHandler(request, { cloudflare: { env, ctx } });
    if (!NOINDEX_PATH.test(new URL(request.url).pathname) || res.headers.has("x-robots-tag")) return res;
    const out = new Response(res.body, res);
    out.headers.set("x-robots-tag", "noindex, nofollow");
    return out;
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runMaintenance(env));
  },
} satisfies ExportedHandler<Env>;
