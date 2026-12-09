export type ButtonStyle = "pill" | "rounded" | "square";

export type ButtonFill = "solid" | "outline" | "soft";
export type CardStyle = "solid" | "glass" | "outline" | "flat";
export type ShadowStyle = "none" | "soft" | "crisp";
export type HeaderLayout = "center" | "left" | "banner";
export type AvatarShape = "circle" | "rounded" | "square" | "hidden";
export type Background =
  | { kind: "color"; color: string }
  | { kind: "gradient"; from: string; to: string; angle: number };

export type ThemeConfig = {
  preset: string;
  accent?: string;
  font?: string;
  headingFont?: string;
  button?: ButtonStyle;
  buttonFill?: ButtonFill;
  card?: CardStyle;
  shadow?: ShadowStyle;
  radius?: number;
  bg?: Background;
  layout?: HeaderLayout;
  coverKey?: string;
  avatar?: AvatarShape;
  motion?: boolean;
};

export type ThemePreset = {
  id: string;
  name: string;
  dark: boolean;
  bg: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  heading: string;
  body: string;
  button: ButtonStyle;
  radius: string;
  shadow: string;
};

export const FONTS = [
  "Plus Jakarta Sans",
  "Inter",
  "Outfit",
  "Space Grotesk",
  "Fraunces",
  "DM Serif Display",
  "Lora",
  "JetBrains Mono",
  "Poppins",
  "Manrope",
  "Sora",
  "Nunito",
  "Bricolage Grotesque",
  "Playfair Display",
  "Instrument Serif",
  "Caveat",
] as const;

const SINGLE_WEIGHT = new Set(["DM Serif Display", "Instrument Serif"]);

export const PRESETS: ThemePreset[] = [
  {
    id: "kertas",
    name: "Kertas",
    dark: false,
    bg: "#f6f3ee",
    surface: "#fffdf9",
    border: "#e7e0d4",
    text: "#1f1b16",
    muted: "#776d60",
    accent: "#1f1b16",
    accentText: "#fffdf9",
    heading: "Fraunces",
    body: "Plus Jakarta Sans",
    button: "rounded",
    radius: "18px",
    shadow: "0 1px 0 rgba(31,27,22,.04), 0 8px 24px -12px rgba(31,27,22,.18)",
  },
  {
    id: "malam",
    name: "Malam",
    dark: true,
    bg: "radial-gradient(120% 80% at 50% 0%, #1d2148 0%, #0b0d1a 60%)",
    surface: "rgba(255,255,255,.06)",
    border: "rgba(255,255,255,.10)",
    text: "#eef0ff",
    muted: "#9ba1c9",
    accent: "#8b93ff",
    accentText: "#0b0d1a",
    heading: "Outfit",
    body: "Inter",
    button: "pill",
    radius: "20px",
    shadow: "0 10px 30px -15px rgba(0,0,0,.6)",
  },
  {
    id: "sage",
    name: "Sage",
    dark: false,
    bg: "#eef2ea",
    surface: "#ffffff",
    border: "#dbe3d4",
    text: "#1e2a1f",
    muted: "#647363",
    accent: "#3f6b47",
    accentText: "#ffffff",
    heading: "Plus Jakarta Sans",
    body: "Plus Jakarta Sans",
    button: "pill",
    radius: "16px",
    shadow: "0 6px 20px -12px rgba(30,42,31,.25)",
  },
];

export function getPreset(id: string) {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

function luminance(hex: string) {
  const m = hex.replace("#", "");
  const n = m.length === 3 ? m.split("").map((c) => c + c).join("") : m.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const LIGHT_INK = { text: "#18181b", muted: "#5b5b66", surface: "rgba(255,255,255,.78)", border: "rgba(24,24,27,.09)" };
const DARK_INK = { text: "#f7f7fa", muted: "rgba(247,247,250,.72)", surface: "rgba(255,255,255,.10)", border: "rgba(255,255,255,.16)" };

export function mediaSrc(key: string) {
  return key.startsWith("demo/") ? `/${key}` : `/media/${key}`;
}

export function resolveTheme(config: ThemeConfig) {
  const p = getPreset(config.preset);
  let { bg, dark, text, muted, surface, border, shadow } = p;
  const b = config.bg;
  if (b) {
    if (b.kind === "color") {
      bg = b.color;
      dark = luminance(b.color) < 0.3;
    } else {
      bg = `linear-gradient(${b.angle}deg, ${b.from}, ${b.to})`;
      dark = (luminance(b.from) + luminance(b.to)) / 2 < 0.3;
    }
    if (dark !== p.dark) ({ text, muted, surface, border } = dark ? DARK_INK : LIGHT_INK);
  }
  switch (config.card) {
    case "solid":
      surface = dark ? "#1c1c22" : "#ffffff";
      break;
    case "glass":
      surface = dark ? "rgba(255,255,255,.08)" : "rgba(255,255,255,.55)";
      border = dark ? "rgba(255,255,255,.18)" : "rgba(255,255,255,.85)";
      break;
    case "outline":
      surface = "transparent";
      border = dark ? "rgba(255,255,255,.35)" : "rgba(0,0,0,.22)";
      shadow = "none";
      break;
    case "flat":
      surface = dark ? "rgba(255,255,255,.07)" : "rgba(0,0,0,.045)";
      border = "transparent";
      shadow = "none";
      break;
  }
  if (config.shadow === "none") shadow = "none";
  else if (config.shadow === "soft") {
    shadow = dark ? "0 14px 32px -14px rgba(0,0,0,.65)" : "0 12px 30px -14px rgba(23,20,15,.16)";
  } else if (config.shadow === "crisp") {
    shadow = dark ? "0 4px 0 rgba(255,255,255,.18)" : "0 4px 0 rgba(23,20,15,.9)";
  }
  const accent = config.accent || p.accent;
  return {
    ...p,
    bg,
    dark,
    text,
    muted,
    surface,
    border,
    shadow,
    accent,
    accentText: config.accent ? readableOn(config.accent) : p.accentText,
    body: config.font || p.body,
    heading: config.headingFont || config.font || p.heading,
    button: config.button || p.button,
    buttonFill: config.buttonFill ?? "solid",
    radius: config.radius != null ? `${config.radius}px` : p.radius,
  };
}

export function contrastRatio(hexA: string, hexB: string) {
  const la = luminance(hexA);
  const lb = luminance(hexB);
  const [l1, l2] = la >= lb ? [la, lb] : [lb, la];
  return (l1 + 0.05) / (l2 + 0.05);
}

export function hasLowAccentContrast(config: ThemeConfig) {
  const r = resolveTheme(config);
  const accent = r.accent.startsWith("#") ? r.accent : "";
  if (!accent) return false;
  const surfaceHex = r.surface.startsWith("#") ? r.surface : r.dark ? "#131317" : "#ffffff";
  return contrastRatio(accent, surfaceHex) < 2.6;
}

export function themeVars(config: ThemeConfig): React.CSSProperties {
  const t = resolveTheme(config);
  const btn = t.button === "pill" ? "999px" : t.button === "square" ? "4px" : "12px";
  const fill = t.buttonFill;
  return {
    "--s-bg": t.bg,
    "--s-surface": t.surface,
    "--s-border": t.border,
    "--s-text": t.text,
    "--s-muted": t.muted,
    "--s-accent": t.accent,
    "--s-accent-text": t.accentText,
    "--s-radius": t.radius,
    "--s-btn": btn,
    "--s-btn-bg": fill === "solid" ? t.accent : fill === "soft" ? `color-mix(in srgb, ${t.accent} 16%, transparent)` : "transparent",
    "--s-btn-fg": fill === "solid" ? t.accentText : `color-mix(in srgb, ${t.accent} 70%, ${t.text})`,
    "--s-btn-border": fill === "outline" ? t.accent : "transparent",
    "--s-shadow": t.shadow,
    "--s-heading": `"${t.heading}", ui-sans-serif, system-ui, sans-serif`,
    "--s-body": `"${t.body}", ui-sans-serif, system-ui, sans-serif`,
    colorScheme: t.dark ? "dark" : "light",
  } as React.CSSProperties;
}

export function fontHref(config: ThemeConfig) {
  const t = resolveTheme(config);
  // Google Fonts rejects the whole request if a family lacks one of the asked weights.
  const fams = [...new Set([t.heading, t.body])]
    .map((f) => `family=${f.replace(/ /g, "+")}${SINGLE_WEIGHT.has(f) ? "" : ":wght@400;500;600;700"}`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${fams}&display=swap`;
}

export function readableOn(hex: string) {
  const m = hex.replace("#", "");
  const n = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const l = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return l > 0.45 ? "#111111" : "#ffffff";
}

export const DEFAULT_THEME: ThemeConfig = { preset: "kertas" };
