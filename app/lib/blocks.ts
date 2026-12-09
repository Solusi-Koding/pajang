import type { CatalogSort } from "./catalog";
import type { ProductType } from "./schema";
export type ProductBlockStyle = "card" | "featured" | "compact";

type Base = { id: string; hidden?: boolean };

export type FaqItem = { q: string; a: string };
export type Testimonial = { name: string; role?: string; text: string; rating?: number };
export type StatItem = { value: string; label: string };
export type PricelistItem = { id: string; name: string; desc?: string; price: string; badge?: string; url?: string };
export type StepItem = { step: string; title: string; desc?: string };
export type AffiliateItem = { id: string; title: string; url: string; price?: number; comparePrice?: number; imageKey?: string; badge?: string };

export type Block = Base &
  (
    | { type: "product"; productId: string; style: ProductBlockStyle }
    | { type: "link"; title: string; subtitle?: string; url: string; emoji?: string; highlight?: boolean; thumbKey?: string }
    | { type: "heading"; text: string }
    | { type: "text"; text: string }
    | { type: "video"; title?: string; url: string }
    | { type: "image"; key: string; url?: string; alt?: string; ratio?: "auto" | "square" | "wide" }
    | { type: "gallery"; keys: string[]; cols?: 2 | 3 }
    | { type: "divider"; style?: "line" | "dots" | "space" }
    | { type: "faq"; title?: string; items: FaqItem[] }
    | { type: "testimonial"; items: Testimonial[] }
    | { type: "countdown"; title: string; to: string; url?: string; label?: string }
    | { type: "affiliate"; title?: string; layout: "grid" | "list" | "scroll"; items: AffiliateItem[] }
    | { type: "callout"; badge?: string; title: string; text?: string; url?: string; label?: string }
    | { type: "stats"; items: StatItem[] }
    | { type: "pricelist"; title?: string; items: PricelistItem[] }
    | { type: "voucher"; title: string; code: string; desc?: string }
    | { type: "location"; name: string; address: string; hours?: string; mapUrl?: string }
    | { type: "steps"; title?: string; items: StepItem[] }
    | {
        type: "catalog";
        title?: string;
        categoryId?: string;
        productType?: ProductType;
        sort: CatalogSort;
        layout: "grid" | "list";
        limit: number;
        search: boolean;
        chips: boolean;
      }
  );

export type BlockType = Block["type"];

export const SOCIALS = [
  { key: "instagram", label: "Instagram", prefix: "https://instagram.com/" },
  { key: "tiktok", label: "TikTok", prefix: "https://tiktok.com/@" },
  { key: "youtube", label: "YouTube", prefix: "https://youtube.com/@" },
  { key: "x", label: "X", prefix: "https://x.com/" },
  { key: "whatsapp", label: "WhatsApp", prefix: "https://wa.me/" },
  { key: "email", label: "Email", prefix: "mailto:" },
] as const;

export function socialUrl(key: string, value: string) {
  if (/^https?:\/\//.test(value) || value.startsWith("mailto:")) return value;
  const s = SOCIALS.find((x) => x.key === key);
  const v = key === "whatsapp" ? value.replace(/\D/g, "").replace(/^0/, "62") : value.replace(/^@/, "");
  return (s?.prefix ?? "") + v;
}

export function spotifyEmbed(url: string) {
  const m = url.match(/open\.spotify\.com\/(?:intl-\w+\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]+)/);
  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
}

export function youtubeEmbed(url: string) {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
  const v = url.match(/vimeo\.com\/(\d+)/);
  if (v) return `https://player.vimeo.com/video/${v[1]}`;
  return null;
}

export function safeUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export const MARKETS = [
  { key: "shopee", label: "Shopee", color: "#ee4d2d", hosts: ["shopee.co.id", "shope.ee", "shp.ee", "shopee.com"] },
  { key: "tokopedia", label: "Tokopedia", color: "#03ac0e", hosts: ["tokopedia.com", "tokopedia.link", "tkp.me"] },
  { key: "tiktok", label: "TikTok Shop", color: "#111111", hosts: ["tiktok.com", "tiktokshop.com"] },
  { key: "lazada", label: "Lazada", color: "#0f146d", hosts: ["lazada.co.id", "lzd.co", "lazada.com"] },
  { key: "blibli", label: "Blibli", color: "#0095da", hosts: ["blibli.com"] },
  { key: "amazon", label: "Amazon", color: "#ff9900", hosts: ["amazon.com", "amzn.to", "amzn.asia"] },
] as const;

export function marketOf(url: string) {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  return MARKETS.find((m) => m.hosts.some((h) => host === h || host.endsWith("." + h))) ?? null;
}

export function discountPct(price?: number, compare?: number) {
  return price && compare && compare > price ? Math.round((1 - price / compare) * 100) : 0;
}

export type LinkTarget = { target: string; url: string; label: string; kind: "link" | "affiliate" | "social" | "image" | "countdown" };

// Every outbound link on a store page, keyed the way /go/<target> addresses it.
export function linkTargets(blocks: Block[], socials: Record<string, string>): LinkTarget[] {
  const out: LinkTarget[] = [];
  const push = (target: string, raw: string | undefined, label: string, kind: LinkTarget["kind"]) => {
    const url = raw ? safeUrl(raw) : null;
    if (url) out.push({ target, url, label, kind });
  };
  for (const b of blocks) {
    if (b.type === "link") push(`b/${b.id}`, b.url, b.title || "Link", "link");
    else if (b.type === "image") push(`b/${b.id}`, b.url, b.alt || "Gambar", "image");
    else if (b.type === "countdown") push(`b/${b.id}`, b.url, b.label || b.title || "Hitung mundur", "countdown");
    else if (b.type === "callout") push(`b/${b.id}`, b.url, b.label || b.title || "Sorotan", "link");
    else if (b.type === "location") push(`b/${b.id}`, b.mapUrl, b.name || "Lokasi", "link");
    else if (b.type === "pricelist") for (const it of b.items) push(`b/${b.id}/${it.id}`, it.url, it.name || "Paket", "link");
    else if (b.type === "affiliate") for (const it of b.items) push(`b/${b.id}/${it.id}`, it.url, it.title || "Produk affiliate", "affiliate");
  }
  for (const s of SOCIALS) {
    const v = socials[s.key];
    if (v && s.key !== "email") push(`s/${s.key}`, socialUrl(s.key, v), s.label, "social");
  }
  return out;
}
