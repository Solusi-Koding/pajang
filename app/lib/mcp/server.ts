import { z } from "zod";
import { BRAND } from "../brand";
import type { Db } from "../db.server";
import type { ApiScope, stores } from "../schema";

export type McpContext = { env: Env; ctx: ExecutionContext; db: Db; store: typeof stores.$inferSelect; scope: ApiScope };

type Hints = { write?: boolean; destructive?: boolean; idempotent?: boolean; openWorld?: boolean };

export type ToolDef = Hints & {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  run(c: McpContext, args: never): Promise<unknown>;
};

export function tool<S extends z.ZodObject>(def: Hints & { name: string; title: string; description: string; input: S; run(c: McpContext, args: z.output<S>): Promise<unknown> }): ToolDef {
  return def as unknown as ToolDef;
}

export type PromptDef = {
  name: string;
  title: string;
  description: string;
  arguments?: { name: string; description: string; required?: boolean }[];
  text(args: Record<string, string>): string;
};

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type RpcId = string | number | null;
type RpcMessage = { jsonrpc?: string; id?: RpcId; method?: string; params?: Record<string, unknown> };

class RpcError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

const schemaCache = new WeakMap<ToolDef, unknown>();
function inputSchema(t: ToolDef) {
  let s = schemaCache.get(t);
  if (!s) {
    const { $schema: _, ...rest } = z.toJSONSchema(t.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    s = rest;
    schemaCache.set(t, s);
  }
  return s;
}

function describeTool(t: ToolDef) {
  return {
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: inputSchema(t),
    annotations: {
      title: t.title,
      readOnlyHint: !t.write,
      destructiveHint: Boolean(t.write && t.destructive),
      idempotentHint: Boolean(!t.write || t.idempotent),
      openWorldHint: Boolean(t.openWorld),
    },
  };
}

function textResult(data: unknown, isError = false) {
  const structured = data && typeof data === "object" && !Array.isArray(data) ? data : { result: data };
  return {
    content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : { structuredContent: structured }),
  };
}

function zodMessage(err: z.ZodError) {
  return err.issues.map((i) => `${i.path.join(".") || "argumen"}: ${i.message}`).join("; ");
}

export function createMcpServer(opts: { tools: ToolDef[]; prompts: PromptDef[]; instructions(c: McpContext): string }) {
  const byName = new Map(opts.tools.map((t) => [t.name, t]));

  async function callTool(c: McpContext, params: Record<string, unknown>) {
    const t = byName.get(String(params.name ?? ""));
    if (!t) throw new RpcError(-32602, `Tool tidak dikenal: ${String(params.name)}`);
    if (t.write && c.scope !== "write") return textResult("Token ini hanya punya akses baca. Buat token dengan akses tulis di Pengaturan untuk menjalankan aksi ini.", true);
    const parsed = t.input.safeParse(params.arguments ?? {});
    if (!parsed.success) return textResult(`Argumen tidak valid: ${zodMessage(parsed.error)}`, true);
    try {
      return textResult(await t.run(c, parsed.data as never));
    } catch (e) {
      if (e instanceof Response) return textResult(`Gagal (HTTP ${e.status})`, true);
      console.error(`[mcp] ${t.name}`, e);
      return textResult((e as Error).message || "Terjadi kesalahan", true);
    }
  }

  async function dispatch(c: McpContext, msg: RpcMessage) {
    const params = msg.params ?? {};
    switch (msg.method) {
      case "initialize": {
        const asked = String(params.protocolVersion ?? "");
        return {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: {} },
          serverInfo: { name: `${BRAND.slug}-mcp`, title: `${BRAND.name} MCP`, version: "1.0.0", websiteUrl: BRAND.url },
          instructions: opts.instructions(c),
        };
      }
      case "ping":
        return {};
      case "tools/list":
        return { tools: opts.tools.filter((t) => c.scope === "write" || !t.write).map(describeTool) };
      case "tools/call":
        return callTool(c, params);
      case "prompts/list":
        return { prompts: opts.prompts.map(({ text: _, ...p }) => p) };
      case "prompts/get": {
        const p = opts.prompts.find((x) => x.name === params.name);
        if (!p) throw new RpcError(-32602, `Prompt tidak dikenal: ${String(params.name)}`);
        const args = (params.arguments ?? {}) as Record<string, string>;
        return { description: p.description, messages: [{ role: "user", content: { type: "text", text: p.text(args) } }] };
      }
      case "resources/list":
        return { resources: [] };
      case "resources/templates/list":
        return { resourceTemplates: [] };
      default:
        throw new RpcError(-32601, `Method tidak didukung: ${msg.method}`);
    }
  }

  async function handleOne(c: McpContext, msg: unknown) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
    const m = msg as RpcMessage;
    // Notifications and client responses get no reply.
    if (m.id === undefined || !m.method) return null;
    try {
      return { jsonrpc: "2.0", id: m.id, result: await dispatch(c, m) };
    } catch (e) {
      const code = e instanceof RpcError ? e.code : -32603;
      return { jsonrpc: "2.0", id: m.id, error: { code, message: (e as Error).message } };
    }
  }

  return {
    /** Handles one POSTed JSON-RPC body (single message or batch). Returns null when nothing needs a reply. */
    async handle(c: McpContext, body: unknown) {
      if (Array.isArray(body)) {
        const out = (await Promise.all(body.map((m) => handleOne(c, m)))).filter(Boolean);
        return out.length ? out : null;
      }
      return handleOne(c, body);
    },
    tools: opts.tools,
  };
}
