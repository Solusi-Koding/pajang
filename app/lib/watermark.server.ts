type Buyer = { name: string; email: string; code: string };

const MAX_BYTES = 40 * 1024 * 1024;

function ascii(s: string) {
  return s.normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
}

export async function stampPdf(bytes: ArrayBuffer, buyer: Buyer, storeName: string) {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const footer = ascii(`Lisensi pribadi untuk ${buyer.name} (${buyer.email}) - Order ${buyer.code} - ${storeName}. Dilarang menyebarluaskan.`);
  const mark = ascii(buyer.email);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(6, Math.min(8, width / 90));
    const w = font.widthOfTextAtSize(footer, size);
    page.drawText(footer, { x: Math.max(12, (width - w) / 2), y: 10, size, font, color: rgb(0.45, 0.45, 0.45), opacity: 0.85 });
    const big = Math.min(42, width / Math.max(8, mark.length * 0.55));
    page.drawText(mark, {
      x: width * 0.18,
      y: height * 0.3,
      size: big,
      font,
      color: rgb(0.6, 0.6, 0.6),
      opacity: 0.12,
      rotate: degrees(Math.atan2(height, width) * (180 / Math.PI)),
    });
  }
  doc.setSubject(footer);
  doc.setKeywords([buyer.code, buyer.email]);
  return doc.save();
}

export async function watermarkedFile(env: Env, opts: { key: string; orderId: string; fileId: string; buyer: Buyer; storeName: string }) {
  const cacheKey = `wm/${opts.orderId}/${opts.fileId}.pdf`;
  const cached = await env.BUCKET.get(cacheKey);
  if (cached) return cached.body;
  const original = await env.BUCKET.get(opts.key);
  if (!original || original.size > MAX_BYTES) return null;
  try {
    const out = await stampPdf(await original.arrayBuffer(), opts.buyer, opts.storeName);
    await env.BUCKET.put(cacheKey, out, { httpMetadata: { contentType: "application/pdf" } });
    return out;
  } catch (e) {
    console.error("[watermark]", opts.key, e);
    return null;
  }
}
