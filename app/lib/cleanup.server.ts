import { getDb } from "./db.server";
import { productFiles, products, stores } from "./schema";

const KEY_RE = /\b(?:pub|files|proofs)\/[A-Za-z0-9_-]+\.[a-z0-9]+/g;
const CURSOR_KEY = "_meta/cleanup-cursor";
const GRACE_MS = 2 * 86400_000;

function keysIn(...values: unknown[]) {
  const out = new Set<string>();
  for (const v of values) for (const m of JSON.stringify(v ?? "").match(KEY_RE) ?? []) out.add(m);
  return out;
}

export async function cleanupOrphanUploads(env: Env) {
  const db = getDb(env);
  const cursorObj = await env.BUCKET.get(CURSOR_KEY);
  const cursor = cursorObj ? await cursorObj.text() : undefined;
  const page = await env.BUCKET.list({ limit: 1000, cursor: cursor || undefined });
  const candidates = page.objects.filter((o) => /^(pub|files)\//.test(o.key) && o.uploaded.getTime() < Date.now() - GRACE_MS);

  if (candidates.length) {
    const [storeRows, prodRows, fileRows] = await Promise.all([
      db.select({ avatarKey: stores.avatarKey, theme: stores.theme, blocks: stores.blocks }).from(stores),
      db.select({ coverKey: products.coverKey }).from(products),
      db.select({ key: productFiles.key }).from(productFiles),
    ]);
    const used = keysIn(storeRows, prodRows, fileRows);
    const orphans = candidates.map((o) => o.key).filter((k) => !used.has(k));
    if (orphans.length) await env.BUCKET.delete(orphans);
  }

  // Watermarked copies are rebuilt on the next download, so old ones can always go.
  const staleWm = page.objects.filter((o) => o.key.startsWith("wm/") && o.uploaded.getTime() < Date.now() - 30 * 86400_000).map((o) => o.key);
  if (staleWm.length) await env.BUCKET.delete(staleWm);

  if (page.truncated) await env.BUCKET.put(CURSOR_KEY, page.cursor);
  else await env.BUCKET.delete(CURSOR_KEY);
}
