type Tlv = { tag: string; value: string };

function parseTlv(payload: string): Tlv[] {
  const out: Tlv[] = [];
  let i = 0;
  while (i < payload.length) {
    const tag = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    if (tag.length < 2 || Number.isNaN(len)) throw new Error("Format QRIS tidak valid");
    const value = payload.slice(i + 4, i + 4 + len);
    if (value.length !== len) throw new Error("Format QRIS tidak valid");
    out.push({ tag, value });
    i += 4 + len;
  }
  return out;
}

function encode(items: Tlv[]) {
  return items.map((t) => t.tag + String(t.value.length).padStart(2, "0") + t.value).join("");
}

export function crc16(input: string) {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export type QrisInfo = { merchant: string; city: string; dynamic: boolean };

export function inspectQris(raw: string): QrisInfo {
  const payload = raw.trim();
  if (!payload.startsWith("000201")) throw new Error("Ini bukan kode QRIS");
  const items = parseTlv(payload);
  const crc = items.find((t) => t.tag === "63");
  if (!crc) throw new Error("Kode QRIS tidak lengkap (CRC hilang)");
  if (crc16(payload.slice(0, -4)) !== crc.value.toUpperCase()) {
    throw new Error("Checksum QRIS tidak cocok. Coba foto ulang QRIS-nya.");
  }
  const isQris = items.some((t) => Number(t.tag) >= 26 && Number(t.tag) <= 51 && t.value.includes("ID.CO.QRIS"));
  if (!isQris) throw new Error("Kode ini bukan QRIS Indonesia");
  return {
    merchant: items.find((t) => t.tag === "59")?.value ?? "",
    city: items.find((t) => t.tag === "60")?.value ?? "",
    dynamic: items.find((t) => t.tag === "01")?.value === "12",
  };
}

// Tip tags (55-57) are dropped so the buyer's app cannot prompt for an extra tip
// on top of the fixed amount, which would break unique-code matching.
export function toDynamicQris(staticPayload: string, amount: number) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Nominal tidak valid");
  const items = parseTlv(staticPayload.trim()).filter((t) => !["54", "55", "56", "57", "63"].includes(t.tag));
  const pim = items.find((t) => t.tag === "01");
  if (pim) pim.value = "12";
  else items.push({ tag: "01", value: "12" });
  items.push({ tag: "54", value: String(amount) });
  items.sort((a, b) => Number(a.tag) - Number(b.tag));
  const body = encode(items) + "6304";
  return body + crc16(body);
}
