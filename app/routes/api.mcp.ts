import { authenticateToken } from "~/lib/api-tokens.server";
import { BRAND } from "~/lib/brand";
import { getDb } from "~/lib/db.server";
import { appUrl } from "~/lib/host.server";
import { mcpServer } from "~/lib/mcp/index.server";
import { PROTOCOL_VERSIONS } from "~/lib/mcp/server";
import type { Route } from "./+types/api.mcp";

// Bearer tokens, not cookies, so any origin may call it (browser-based MCP inspectors need this).
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id, x-api-key",
  "access-control-expose-headers": "www-authenticate, mcp-session-id",
  "cache-control": "no-store",
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { ...CORS, ...headers } });
const rpcError = (status: number, code: number, message: string, headers: Record<string, string> = {}) => json({ jsonrpc: "2.0", id: null, error: { code, message } }, status, headers);

function tokenFrom(request: Request, pathToken: string | undefined) {
  const auth = request.headers.get("authorization") ?? "";
  const bearer = auth.match(/^Bearer\s+(\S+)$/i)?.[1];
  return bearer ?? request.headers.get("x-api-key")?.trim() ?? pathToken ?? "";
}

export async function loader({ context }: Route.LoaderArgs) {
  return json(
    {
      name: `${BRAND.name} MCP`,
      transport: "streamable-http",
      usage: `POST JSON-RPC ke endpoint ini dengan header "Authorization: Bearer <token>". Buat token di ${appUrl(context.cloudflare.env, "/dasbor/pengaturan")}.`,
      protocol_versions: PROTOCOL_VERSIONS,
    },
    405,
    { allow: "POST, OPTIONS" },
  );
}

export async function action({ request, params, context }: Route.ActionArgs) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { ...CORS, allow: "POST, OPTIONS" } });

  const { env, ctx } = context.cloudflare;
  const token = tokenFrom(request, params.token);
  const auth = token ? await authenticateToken(env, ctx, token) : null;
  if (!auth) {
    return rpcError(401, -32001, `Token tidak valid. Buat token API di ${appUrl(env, "/dasbor/pengaturan")} lalu kirim sebagai "Authorization: Bearer <token>".`, {
      "www-authenticate": `Bearer realm="${BRAND.name}", error="invalid_token"`,
    });
  }

  const version = request.headers.get("mcp-protocol-version");
  if (version && !PROTOCOL_VERSIONS.includes(version)) return rpcError(400, -32600, `Versi protokol MCP tidak didukung: ${version}`);
  if (Number(request.headers.get("content-length") ?? 0) > 1_000_000) return rpcError(413, -32600, "Request terlalu besar");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return rpcError(400, -32700, "Parse error");
  }

  const out = await mcpServer.handle({ env, ctx, db: getDb(env), store: auth.store, scope: auth.scope }, body);
  if (out === null) return new Response(null, { status: 202, headers: CORS });
  return json(out);
}
