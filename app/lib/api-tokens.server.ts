import { and, desc, eq } from "drizzle-orm";
import { customAlphabet, nanoid } from "nanoid";
import { BRAND } from "./brand";
import { getDb, type Db } from "./db.server";
import { apiTokens, stores, type ApiScope } from "./schema";

const secret = customAlphabet("0123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", 40);
export const TOKEN_PREFIX = `${BRAND.slug}_`;
export const MAX_TOKENS = 10;

async function sha256(v: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function listTokens(db: Db, storeId: string) {
  return db
    .select({ id: apiTokens.id, name: apiTokens.name, hint: apiTokens.hint, scope: apiTokens.scope, lastUsedAt: apiTokens.lastUsedAt, createdAt: apiTokens.createdAt })
    .from(apiTokens)
    .where(eq(apiTokens.storeId, storeId))
    .orderBy(desc(apiTokens.createdAt));
}

/** Returns the plain token once; only its hash is stored. */
export async function createToken(db: Db, storeId: string, name: string, scope: ApiScope) {
  const existing = await listTokens(db, storeId);
  if (existing.length >= MAX_TOKENS) throw new Error(`Maksimal ${MAX_TOKENS} token. Cabut token lama dulu.`);
  const token = TOKEN_PREFIX + secret();
  await db.insert(apiTokens).values({
    id: nanoid(12),
    storeId,
    name: name.trim().slice(0, 60) || "Token AI",
    tokenHash: await sha256(token),
    hint: `${token.slice(0, TOKEN_PREFIX.length + 4)}…${token.slice(-4)}`,
    scope,
  });
  return token;
}

export async function revokeToken(db: Db, storeId: string, id: string) {
  await db.delete(apiTokens).where(and(eq(apiTokens.id, id), eq(apiTokens.storeId, storeId)));
}

export async function authenticateToken(env: Env, ctx: ExecutionContext, token: string) {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 100) return null;
  const db = getDb(env);
  const row = await db.query.apiTokens.findFirst({ where: eq(apiTokens.tokenHash, await sha256(token)) });
  if (!row) return null;
  const store = await db.query.stores.findFirst({ where: eq(stores.id, row.storeId) });
  if (!store) return null;
  // One write per minute is plenty for "last used" and keeps D1 writes off the hot path.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    ctx.waitUntil(db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id)).run().catch((e) => console.error("[api-token]", e)));
  }
  return { store, scope: row.scope, tokenId: row.id };
}
