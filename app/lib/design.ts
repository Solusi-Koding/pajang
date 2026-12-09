import { nanoid } from "nanoid";
import { SOCIALS, type Block, type ProductBlockStyle } from "./blocks";
import { CATALOG_SORTS } from "./catalog";
import { PRODUCT_TYPES } from "./products";
import { FONTS, getPreset, type Background, type ThemeConfig } from "./themes";

const HEX = /^#[0-9a-f]{6}$/i;
const KEY = /^(pub|demo)\/[\w-]+\.[a-z0-9]+$/;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const oneOf = <T extends string>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? (v as T) : undefined);
export const mediaKey = (v: unknown) => (typeof v === "string" && KEY.test(v) ? v : undefined);

export function sanitizeTheme(input: unknown): ThemeConfig {
  const t = (input ?? {}) as Record<string, unknown>;
  const preset = getPreset(str(t.preset, 30)).id;
  let bg: Background | undefined;
  const b = (t.bg ?? null) as Record<string, unknown> | null;
  if (b?.kind === "color" && HEX.test(str(b.color, 7))) bg = { kind: "color", color: str(b.color, 7) };
  if (b?.kind === "gradient" && HEX.test(str(b.from, 7)) && HEX.test(str(b.to, 7))) {
    bg = { kind: "gradient", from: str(b.from, 7), to: str(b.to, 7), angle: Math.round(Math.min(360, Math.max(0, Number(b.angle) || 0))) };
  }
  const radius = t.radius == null || t.radius === "" ? undefined : Math.round(Math.min(32, Math.max(0, Number(t.radius) || 0)));
  return {
    preset,
    accent: HEX.test(str(t.accent, 7)) ? str(t.accent, 7) : undefined,
    font: oneOf(t.font, FONTS),
    headingFont: oneOf(t.headingFont, FONTS),
    button: oneOf(t.button, ["pill", "rounded", "square"] as const),
    buttonFill: oneOf(t.buttonFill, ["solid", "outline", "soft"] as const),
    card: oneOf(t.card, ["solid", "glass", "outline", "flat"] as const),
    shadow: oneOf(t.shadow, ["none", "soft", "crisp"] as const),
    radius,
    bg,
    layout: oneOf(t.layout, ["center", "left", "banner"] as const),
    coverKey: mediaKey(t.coverKey),
    avatar: oneOf(t.avatar, ["circle", "rounded", "square", "hidden"] as const),
    motion: t.motion === false ? false : undefined,
  };
}

export function sanitizeSocials(input: unknown) {
  const out: Record<string, string> = {};
  const src = (input ?? {}) as Record<string, unknown>;
  for (const s of SOCIALS) {
    const v = str(src[s.key], 200).trim();
    if (v) out[s.key] = v;
  }
  return out;
}

export function sanitizeBlocks(input: unknown): Block[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 80).flatMap((raw): Block[] => {
    const b = (raw ?? {}) as Record<string, any>;
    const base = { id: str(b.id, 20) || nanoid(8), ...(b.hidden === true ? { hidden: true } : {}) };
    switch (b.type) {
      case "product":
        return [{ ...base, type: "product", productId: str(b.productId, 30), style: oneOf<ProductBlockStyle>(b.style, ["card", "featured", "compact"]) ?? "card" }];
      case "link":
        return [{ ...base, type: "link", title: str(b.title, 80), subtitle: str(b.subtitle, 120) || undefined, url: str(b.url, 500), emoji: str(b.emoji, 8), highlight: b.highlight === true || undefined, thumbKey: mediaKey(b.thumbKey) }];
      case "heading":
        return [{ ...base, type: "heading", text: str(b.text, 100) }];
      case "text":
        return [{ ...base, type: "text", text: str(b.text, 1000) }];
      case "video":
        return [{ ...base, type: "video", title: str(b.title, 100) || undefined, url: str(b.url, 300) }];
      case "image": {
        const key = mediaKey(b.key);
        return key ? [{ ...base, type: "image", key, url: str(b.url, 500) || undefined, alt: str(b.alt, 120) || undefined, ratio: oneOf(b.ratio, ["auto", "square", "wide"] as const) }] : [];
      }
      case "gallery": {
        const keys = (Array.isArray(b.keys) ? b.keys : []).map(mediaKey).filter(Boolean).slice(0, 12) as string[];
        return [{ ...base, type: "gallery", keys, cols: b.cols === 2 ? 2 : 3 }];
      }
      case "divider":
        return [{ ...base, type: "divider", style: oneOf(b.style, ["line", "dots", "space"] as const) ?? "line" }];
      case "faq": {
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20).map((i: any) => ({ q: str(i?.q, 200), a: str(i?.a, 1500) }));
        return [{ ...base, type: "faq", title: str(b.title, 100) || undefined, items }];
      }
      case "testimonial": {
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 12).map((i: any) => {
          const r = Number(i?.rating);
          const rating = Number.isFinite(r) && r >= 1 && r <= 5 ? Math.round(r) : undefined;
          return { name: str(i?.name, 60), role: str(i?.role, 60) || undefined, text: str(i?.text, 500), rating };
        });
        return [{ ...base, type: "testimonial", items }];
      }
      case "callout":
        return [{
          ...base,
          type: "callout",
          badge: str(b.badge, 32) || undefined,
          title: str(b.title, 100),
          text: str(b.text, 400) || undefined,
          url: str(b.url, 500) || undefined,
          label: str(b.label, 40) || undefined,
        }];
      case "stats": {
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 4).map((i: any) => ({
          value: str(i?.value, 24),
          label: str(i?.label, 40),
        }));
        return [{ ...base, type: "stats", items }];
      }
      case "pricelist": {
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20).map((i: any) => ({
          id: str(i?.id, 20) || nanoid(8),
          name: str(i?.name, 80),
          desc: str(i?.desc, 160) || undefined,
          price: str(i?.price, 40),
          badge: str(i?.badge, 24) || undefined,
          url: str(i?.url, 500) || undefined,
        }));
        return [{ ...base, type: "pricelist", title: str(b.title, 100) || undefined, items }];
      }
      case "voucher":
        return [{ ...base, type: "voucher", title: str(b.title, 100), code: str(b.code, 40), desc: str(b.desc, 200) || undefined }];
      case "location":
        return [{
          ...base,
          type: "location",
          name: str(b.name, 100),
          address: str(b.address, 300),
          hours: str(b.hours, 120) || undefined,
          mapUrl: str(b.mapUrl, 500) || undefined,
        }];
      case "steps": {
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 12).map((i: any) => ({
          step: str(i?.step, 16),
          title: str(i?.title, 100),
          desc: str(i?.desc, 240) || undefined,
        }));
        return [{ ...base, type: "steps", title: str(b.title, 100) || undefined, items }];
      }
      case "countdown": {
        const to = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str(b.to, 16)) ? str(b.to, 16) : "";
        return [{ ...base, type: "countdown", title: str(b.title, 100), to, url: str(b.url, 500) || undefined, label: str(b.label, 40) || undefined }];
      }
      case "affiliate": {
        const money = (v: unknown) => {
          const n = Math.round(Number(v));
          return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000_000) : undefined;
        };
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((i: any) => ({
          id: str(i?.id, 20) || nanoid(8),
          title: str(i?.title, 120),
          url: str(i?.url, 800),
          price: money(i?.price),
          comparePrice: money(i?.comparePrice),
          imageKey: mediaKey(i?.imageKey),
          badge: str(i?.badge, 24) || undefined,
        }));
        return [{ ...base, type: "affiliate", title: str(b.title, 100) || undefined, layout: b.layout === "list" || b.layout === "scroll" ? b.layout : "grid", items }];
      }
      case "catalog": {
        const limit = Math.round(Number(b.limit));
        return [{
          ...base,
          type: "catalog",
          title: str(b.title, 100) || undefined,
          categoryId: str(b.categoryId, 20) || undefined,
          productType: oneOf(b.productType, PRODUCT_TYPES.map((t) => t.type)),
          sort: oneOf(b.sort, CATALOG_SORTS.map((x) => x.value)) ?? "featured",
          layout: b.layout === "list" ? "list" : "grid",
          limit: Number.isFinite(limit) ? Math.min(48, Math.max(2, limit)) : 6,
          search: b.search !== false,
          chips: b.chips !== false,
        }];
      }
      default:
        return [];
    }
  });
}
