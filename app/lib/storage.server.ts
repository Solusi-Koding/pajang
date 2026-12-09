import { nanoid } from "nanoid";

const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
const IMAGE_TYPES = Object.keys(IMAGE_EXT);

export async function putUpload(env: Env, file: File, folder: "pub" | "files" | "proofs", opts: { maxMb: number; imagesOnly?: boolean }) {
  if (!(file instanceof File) || file.size === 0) throw new Error("File kosong");
  if (file.size > opts.maxMb * 1024 * 1024) throw new Error(`Ukuran maksimal ${opts.maxMb} MB`);
  if (opts.imagesOnly && !IMAGE_TYPES.includes(file.type)) throw new Error("Format gambar harus PNG, JPG, WEBP, GIF, atau AVIF");
  const ext = IMAGE_EXT[file.type] ?? (file.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
  const key = `${folder}/${nanoid(18)}.${ext}`;
  await env.BUCKET.put(key, file.stream(), {
    httpMetadata: { contentType: file.type || "application/octet-stream" },
    customMetadata: { name: file.name },
  });
  return { key, name: file.name, size: file.size };
}

export function mediaUrl(key: string | null | undefined) {
  return key ? `/media/${key}` : null;
}

export async function serveObject(env: Env, key: string, opts: { download?: string; cache?: string } = {}) {
  const obj = await env.BUCKET.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", opts.cache ?? "private, max-age=0");
  headers.set("x-content-type-options", "nosniff");
  if (opts.download) {
    headers.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(opts.download)}`);
  }
  return new Response(obj.body, { headers });
}

/** Downloads a public http(s) file and stores it like a browser upload. */
export async function putFromUrl(env: Env, url: string, folder: "pub" | "files", opts: { maxMb: number; imagesOnly?: boolean; name?: string }) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("URL file tidak valid");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("URL file harus http(s)");
  const res = await fetch(u.toString(), { redirect: "follow" });
  if (!res.ok) throw new Error(`Gagal mengunduh file (HTTP ${res.status})`);
  const limit = opts.maxMb * 1024 * 1024;
  if (Number(res.headers.get("content-length") ?? 0) > limit) throw new Error(`Ukuran maksimal ${opts.maxMb} MB`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > limit) throw new Error(`Ukuran maksimal ${opts.maxMb} MB`);
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
  const fromPath = decodeURIComponent(u.pathname.split("/").pop() ?? "").replace(/[^\w.\- ]/g, "").slice(0, 120);
  const name = opts.name?.trim().slice(0, 200) || fromPath || "file";
  return putUpload(env, new File([buf], name, { type }), folder, opts);
}
