import { rupiah } from "./format";

export function waNumber(phone: string) {
  return phone.replace(/\D/g, "").replace(/^0/, "62");
}

export function waLink(phone: string, text: string) {
  return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
}

type O = { buyerName: string; code: string; productTitle: string; total: number };

export function followUpText(o: O, storeName: string, url: string) {
  return `Halo ${o.buyerName.split(" ")[0]}, ini dari ${storeName}. Pesanan ${o.code} (${o.productTitle}) senilai ${rupiah(o.total)} belum dibayar. Kalau masih berminat, bisa lanjut bayar lewat QRIS di sini ya: ${url}\nKalau ada kendala, balas chat ini saja.`;
}

export function deliveryText(o: O, storeName: string, url: string) {
  return `Halo ${o.buyerName.split(" ")[0]}, terima kasih sudah membeli ${o.productTitle} di ${storeName}! Pembayaran ${o.code} sudah dikonfirmasi. Akses produkmu ada di sini: ${url}`;
}
