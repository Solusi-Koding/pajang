import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { data, Link, useBlocker, useFetcher } from "react-router";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BarChart3, Check, Copy, ExternalLink, Eye, EyeOff, GripVertical, Heading, HelpCircle, Image as ImageIcon, Images, LayoutTemplate,
  LayoutGrid, Link2, ListOrdered, MapPin, Megaphone, Minus, Monitor, Package, Plus, Quote, Receipt, Redo2, RotateCcw, Search, ShoppingBag, Smartphone, Sparkles, Star, TicketPercent, Timer, Trash2, Type, Undo2, Video, X,
} from "lucide-react";
import { SocialIcon, StorePage, type ProductView } from "~/components/store/StorePage";
import { ImageUpload } from "~/components/Upload";
import { Alert, Button, cx, Field, Input, Modal, Select, Switch, Textarea } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { discountPct, marketOf, SOCIALS, spotifyEmbed, youtubeEmbed, type AffiliateItem, type Block, type BlockType, type PricelistItem } from "~/lib/blocks";
import { getDb } from "~/lib/db.server";
import { mediaKey, sanitizeBlocks, sanitizeSocials, sanitizeTheme } from "~/lib/design";
import { CATALOG_SORTS, type CatalogSort, type CategoryView } from "~/lib/catalog";
import { listCategories } from "~/lib/catalog.server";
import { PRODUCT_TYPES } from "~/lib/products";
import type { ProductType } from "~/lib/schema";
import { appUrl } from "~/lib/host.server";
import { products as productsTable, stores } from "~/lib/schema";
import { storefrontData, toProductView } from "~/lib/storefront.server";
import { TEMPLATE_TAGS, TEMPLATES, type Template, type TemplateTag } from "~/lib/templates";
import { FONTS, getPreset, hasLowAccentContrast, mediaSrc, PRESETS, resolveTheme, type Background, type ThemeConfig } from "~/lib/themes";
import type { Route } from "./+types/dash.design";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Tampilan toko · ${BRAND.name}` }];

type Draft = { name: string; bio: string; avatarKey: string | null; socials: Record<string, string>; theme: ThemeConfig; blocks: Block[] };
type Products = Route.ComponentProps["loaderData"]["products"];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const all = await getDb(env).select().from(productsTable).where(eq(productsTable.storeId, store.id));
  const sf = await storefrontData(env, store, false);
  const categoryList = await listCategories(getDb(env), store.id);
  return {
    categories: categoryList.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
    draft: { ...sf.store } satisfies Draft,
    products: Object.fromEntries(all.map((p) => [p.id, toProductView(p)])),
    published: Object.fromEntries(all.map((p) => [p.id, p.published])),
    branding: true,
    url: appUrl(env),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const body = (await request.json().catch(() => ({}))) as Partial<Draft>;
  const theme = sanitizeTheme(body.theme);
  const name = String(body.name ?? "").trim().slice(0, 60);
  if (!name) return data({ error: "Nama toko wajib diisi" }, { status: 400 });
  await getDb(env)
    .update(stores)
    .set({
      name,
      bio: String(body.bio ?? "").slice(0, 300),
      avatarKey: mediaKey(body.avatarKey) ?? null,
      socials: sanitizeSocials(body.socials),
      theme,
      blocks: sanitizeBlocks(body.blocks),
    })
    .where(eq(stores.id, store.id));
  return { ok: true, at: Date.now() };
}

const ACCENTS = ["#17140f", "#ff5b24", "#e11d48", "#db2777", "#7c3aed", "#2563eb", "#0891b2", "#0d9488", "#16a34a", "#ca8a04"];
const GRADIENTS: [string, string][] = [
  ["#ffd9b8", "#d9a7ff"], ["#a1c4fd", "#c2e9fb"], ["#fbc2eb", "#a6c1ee"], ["#d4fc79", "#96e6a1"],
  ["#0f2027", "#2c5364"], ["#1d2148", "#6a3093"], ["#232526", "#414345"], ["#ff9a8b", "#ff6a88"],
];
const SOLIDS = ["#ffffff", "#f6f3ee", "#fef3c7", "#ecfccb", "#e0f2fe", "#fce7f3", "#111111", "#1e1b4b", "#14532d", "#3b0764"];

function useHistory<T>(initial: T) {
  const [state, setState] = useState({ past: [] as T[], present: initial, future: [] as T[], at: 0 });
  // Rapid edits (typing, dragging a slider) collapse into one undo step.
  const set = useCallback((next: T | ((prev: T) => T), merge = false) => {
    setState((s) => {
      const value = typeof next === "function" ? (next as (p: T) => T)(s.present) : next;
      const now = Date.now();
      if (merge && now - s.at < 1000) return { ...s, present: value, at: now };
      return { past: [...s.past, s.present].slice(-60), present: value, future: [], at: merge ? now : 0 };
    });
  }, []);
  const undo = useCallback(() => setState((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future], at: 0 } : s)), []);
  const redo = useCallback(() => setState((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), at: 0 } : s)), []);
  return { value: state.present, set, undo, redo, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

export default function Design({ loaderData }: Route.ComponentProps) {
  const history = useHistory<Draft>(loaderData.draft);
  const draft = history.value;
  const [saved, setSaved] = useState(() => JSON.stringify(loaderData.draft));
  const [tab, setTab] = useState<"blok" | "profil" | "tema" | "template">("blok");
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  const [mobilePreview, setMobilePreview] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const fetcher = useFetcher<typeof action>();
  const dirty = JSON.stringify(draft) !== saved;
  const savingSnapshotRef = useRef<string | null>(null);
  const proceedAfterSaveRef = useRef(false);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data) {
      if ("ok" in fetcher.data && savingSnapshotRef.current) {
        setSaved(savingSnapshotRef.current);
        savingSnapshotRef.current = null;
        if (proceedAfterSaveRef.current) {
          proceedAfterSaveRef.current = false;
          blocker.proceed?.();
        }
      } else if ("error" in fetcher.data) {
        savingSnapshotRef.current = null;
        if (proceedAfterSaveRef.current) {
          proceedAfterSaveRef.current = false;
          blocker.reset?.();
        }
      }
    }
  }, [fetcher.state, fetcher.data]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => dirty && e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  useEffect(() => {
    if (!mobilePreview) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobilePreview(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobilePreview]);

  const save = () => {
    savingSnapshotRef.current = JSON.stringify(draft);
    fetcher.submit(draft as never, { method: "post", encType: "application/json" });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select");
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty) save();
      } else if (e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        e.shiftKey ? history.redo() : history.undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const set = <K extends keyof Draft>(k: K, v: Draft[K], merge = false) => history.set((d) => ({ ...d, [k]: v }), merge);
  const error = fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;
  const preview = <StorePage preview store={draft} products={loaderData.products} categories={loaderData.categories} branding={loaderData.branding} />;

  return (
    <div className="flex h-dvh flex-col">
      <div className="flex items-center gap-1.5 border-b border-line bg-card px-3 py-2.5 sm:gap-2 sm:px-4 sm:py-3">
        <Link to="/dasbor" className="-ml-1 shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5 lg:hidden" aria-label="Kembali"><ArrowLeft className="size-5" /></Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] leading-tight font-bold sm:text-base">
            <span className="sm:hidden">Tampilan</span>
            <span className="hidden sm:inline">Tampilan toko</span>
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-muted sm:text-xs">
            <span className={cx("size-1.5 shrink-0 rounded-full", dirty ? "bg-warn" : "bg-ok")} />
            <span className="truncate sm:hidden">{dirty ? "Belum disimpan" : "Tersimpan"}</span>
            <span className="hidden truncate sm:inline">{dirty ? "Ada perubahan belum disimpan" : "Semua perubahan tersimpan"}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          <button type="button" onClick={history.undo} disabled={!history.canUndo} className="rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30 sm:p-2" aria-label="Urungkan" title="Urungkan (⌘Z)"><Undo2 className="size-4" /></button>
          <button type="button" onClick={history.redo} disabled={!history.canRedo} className="rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30 sm:p-2" aria-label="Ulangi" title="Ulangi (⌘⇧Z)"><Redo2 className="size-4" /></button>
        </div>
        <div className="hidden items-center rounded-xl bg-paper p-1 md:flex">
          {(["mobile", "desktop"] as const).map((d) => (
            <button type="button" key={d} onClick={() => setDevice(d)} className={cx("rounded-lg p-1.5", device === d ? "bg-card shadow-sm" : "text-muted")} aria-label={d === "mobile" ? "Tampilan HP" : "Tampilan desktop"}>
              {d === "mobile" ? <Smartphone className="size-4" /> : <Monitor className="size-4" />}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(loaderData.url);
            setCopiedUrl(true);
            setTimeout(() => setCopiedUrl(false), 1500);
          }}
          className="hidden items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-muted hover:bg-ink/5 hover:text-ink sm:inline-flex"
          title="Salin link toko"
        >
          {copiedUrl ? <><Check className="size-3.5 text-ok" /> Tersalin</> : <><Copy className="size-3.5" /> Salin</>}
        </button>
        <a href={loaderData.url} target="_blank" rel="noreferrer" className="hidden items-center gap-1.5 px-2 text-sm font-semibold text-muted hover:text-ink sm:inline-flex">Lihat <ExternalLink className="size-3.5" /></a>
        <Button variant="secondary" size="sm" className="shrink-0 px-2.5 lg:hidden" onClick={() => setMobilePreview(true)} aria-label="Pratinjau toko">
          <Eye className="size-4" />
          <span className="hidden min-[400px]:inline">Pratinjau</span>
        </Button>
        <Button size="sm" className="shrink-0" onClick={save} disabled={!dirty} loading={fetcher.state !== "idle"}>
          {!dirty && fetcher.data && "ok" in fetcher.data ? <><Check className="size-4" /> Tersimpan</> : "Simpan"}
        </Button>
      </div>
      {error && <div className="bg-warn-soft px-4 py-2 text-sm text-warn">{error}</div>}

      <div className="flex min-h-0 flex-1">
        <div className="w-full min-w-0 overflow-y-auto border-r border-line bg-card lg:w-[440px] lg:shrink-0">
          <div role="tablist" aria-label="Pengaturan tampilan" className="sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-line bg-card px-4 pt-3">
            {(["blok", "tema", "profil", "template"] as const).map((t) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab === t}
                key={t}
                onClick={() => setTab(t)}
                className={cx("-mb-px border-b-2 px-3 pb-2.5 text-sm font-semibold capitalize", tab === t ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-24">
            {tab === "blok" && <BlocksPanel blocks={draft.blocks} onChange={(b, merge) => set("blocks", b, merge)} products={loaderData.products} published={loaderData.published} categories={loaderData.categories} />}
            {tab === "profil" && <ProfilePanel draft={draft} set={set} />}
            {tab === "tema" && <ThemePanel theme={draft.theme} onChange={(t, merge) => set("theme", t, merge)} />}
            {tab === "template" && (
              <TemplatePanel
                draft={draft}
                products={loaderData.products}
                onApply={(t, keepBlocks) => {
                  const list = Object.values(loaderData.products).filter((p) => loaderData.published[p.id]);
                  history.set((d) => ({ ...d, theme: { ...t.theme, coverKey: t.theme.coverKey ?? d.theme.coverKey }, blocks: keepBlocks ? d.blocks : t.build(list.length ? list : Object.values(loaderData.products)) }));
                  setTab("blok");
                }}
              />
            )}
          </div>
        </div>

        <div className="hidden min-w-0 flex-1 overflow-y-auto bg-[radial-gradient(circle_at_1px_1px,#e3ded3_1px,transparent_0)] [background-size:20px_20px] lg:block">
          <div className="flex min-h-full items-start justify-center p-8">
            {device === "mobile" ? (
              <div className="sticky top-8 h-[760px] w-[380px] overflow-hidden rounded-[48px] border-[10px] border-ink bg-ink shadow-2xl">
                <div className="h-full overflow-y-auto rounded-[38px] [scrollbar-width:none]">{preview}</div>
              </div>
            ) : (
              <div className="w-full max-w-5xl overflow-hidden rounded-2xl border border-line-2 bg-white shadow-2xl">
                <div className="flex items-center gap-1.5 border-b border-line bg-paper px-4 py-2.5">
                  {["#ff5f57", "#febc2e", "#28c840"].map((c) => <span key={c} className="size-3 rounded-full" style={{ background: c }} />)}
                  <span className="ml-3 rounded-md bg-card px-3 py-0.5 text-xs text-muted">{loaderData.url.replace(/^https?:\/\//, "")}</span>
                </div>
                <div className="h-[680px] overflow-y-auto">{preview}</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {mobilePreview && (
        <div role="dialog" aria-modal="true" aria-label="Pratinjau toko" className="fixed inset-0 z-50 flex flex-col bg-ink/60 backdrop-blur-sm lg:hidden">
          <div className="flex justify-end p-3">
            <Button variant="secondary" size="sm" onClick={() => setMobilePreview(false)}>Tutup pratinjau</Button>
          </div>
          <div className="mx-3 mb-3 flex-1 overflow-y-auto rounded-3xl">{preview}</div>
        </div>
      )}

      <Modal open={blocker.state === "blocked"} onClose={() => blocker.reset?.()} title="Perubahan belum disimpan">
        <p className="text-sm text-muted">Kalau keluar sekarang, perubahan tampilan akan hilang.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => blocker.proceed?.()}>Buang perubahan</Button>
          <Button loading={fetcher.state !== "idle"} onClick={() => { proceedAfterSaveRef.current = true; save(); }}>Simpan & keluar</Button>
        </div>
      </Modal>
    </div>
  );
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-b border-line pb-6 last:border-0">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[13px] font-bold text-ink-2">{title}</p>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Choice<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button type="button" key={o.value} onClick={() => onChange(o.value)} className={cx("flex min-w-0 flex-col items-center gap-1.5 rounded-xl border-2 px-1 py-2.5 text-[11px] font-semibold transition sm:px-2 sm:text-xs", value === o.value ? "border-ink bg-paper" : "border-line hover:border-line-2")}>
          {o.icon}
          <span className="max-w-full truncate">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

function ProfilePanel({ draft, set }: { draft: Draft; set: <K extends keyof Draft>(k: K, v: Draft[K], merge?: boolean) => void }) {
  const placeholderFor = (k: string) =>
    k === "whatsapp" ? "08123456789" : k === "email" ? "kamu@email.com" : k === "youtube" ? "channel kamu" : "username";

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <ImageUpload value={draft.avatarKey} onChange={(k) => set("avatarKey", k)} round className="w-20 shrink-0" label="Foto profil" />
        <p className="text-sm text-muted">Foto profil atau logo. Persegi, minimal 400×400 px.</p>
      </div>
      <Field label="Nama toko">
        <Input value={draft.name} onChange={(e) => set("name", e.target.value, true)} maxLength={60} />
      </Field>
      <Field label="Bio" hint={`${draft.bio.length}/300`}>
        <Textarea value={draft.bio} onChange={(e) => set("bio", e.target.value, true)} maxLength={300} rows={3} placeholder="Ceritakan singkat siapa kamu dan apa yang kamu jual" />
      </Field>
      <div>
        <p className="mb-2 text-[13px] font-semibold text-ink-2">Media sosial</p>
        <div className="space-y-2">
          {SOCIALS.map((s) => (
            <Input
              key={s.key}
              value={draft.socials[s.key] ?? ""}
              onChange={(e) => set("socials", { ...draft.socials, [s.key]: e.target.value }, true)}
              type={s.key === "email" ? "email" : "text"}
              inputMode={s.key === "whatsapp" ? "tel" : undefined}
              aria-label={s.label}
              prefix={
                <span title={s.label} className="grid size-5 place-items-center">
                  <SocialIcon name={s.key} className="size-[18px]" />
                </span>
              }
              placeholder={`${s.label}: ${placeholderFor(s.key)}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function ThemePanel({ theme, onChange }: { theme: ThemeConfig; onChange: (t: ThemeConfig, merge?: boolean) => void }) {
  const preset = getPreset(theme.preset);
  const resolved = resolveTheme(theme);
  const patch = (p: Partial<ThemeConfig>, merge = false) => onChange({ ...theme, ...p }, merge);
  const bgKind = theme.bg?.kind ?? "preset";
  const setBg = (bg: Background | undefined, merge = false) => patch({ bg }, merge);
  const hasCustom = Boolean(
    theme.accent || theme.bg || theme.card || theme.shadow || theme.radius != null || theme.font || theme.headingFont || theme.button || theme.buttonFill,
  );
  const lowContrast = hasLowAccentContrast(theme);

  return (
    <div className="space-y-6">
      <Section
        title="Tema dasar"
        aside={
          hasCustom ? (
            <button
              type="button"
              onClick={() => onChange({ preset: theme.preset, layout: theme.layout, coverKey: theme.coverKey, avatar: theme.avatar, motion: theme.motion })}
              className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink"
            >
              <RotateCcw className="size-3" /> Reset gaya
            </button>
          ) : null
        }
      >
        <div className="grid grid-cols-2 gap-2.5">
          {PRESETS.map((p) => (
            <button
              type="button"
              key={p.id}
              onClick={() =>
                onChange({
                  ...theme,
                  preset: p.id,
                  accent: undefined,
                  bg: undefined,
                  card: undefined,
                  shadow: undefined,
                  radius: undefined,
                  font: undefined,
                  headingFont: undefined,
                  button: undefined,
                  buttonFill: undefined,
                })
              }
              className={cx("relative overflow-hidden rounded-2xl border-2 text-left transition", theme.preset === p.id ? "border-ink" : "border-line hover:border-line-2")}
            >
              <div className="h-20 p-3" style={{ background: p.bg }}>
                <div className="mx-auto size-5 rounded-full" style={{ background: p.accent }} />
                <div className="mt-2 h-3 border" style={{ background: p.surface, borderColor: p.border, borderRadius: p.radius }} />
                <div className="mt-1.5 h-3" style={{ background: p.accent, borderRadius: p.button === "pill" ? 99 : p.button === "square" ? 3 : 8 }} />
              </div>
              <div className="flex items-center justify-between px-3 py-2">
                <span className="text-sm font-semibold" style={{ fontFamily: `"${p.heading}"` }}>{p.name}</span>
              </div>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Latar belakang">
        <Choice
          value={bgKind}
          onChange={(k) => {
            if (k === "preset") setBg(undefined);
            if (k === "color") setBg({ kind: "color", color: "#f6f3ee" });
            if (k === "gradient") setBg({ kind: "gradient", from: GRADIENTS[0][0], to: GRADIENTS[0][1], angle: 160 });
          }}
          options={[
            { value: "preset", label: "Bawaan" },
            { value: "color", label: "Warna" },
            { value: "gradient", label: "Gradien" },
          ]}
        />
        {theme.bg?.kind === "color" && (
          <Swatches colors={SOLIDS} value={theme.bg.color} onPick={(c, merge) => setBg({ kind: "color", color: c }, merge)} />
        )}
        {theme.bg?.kind === "gradient" && (() => {
          const g = theme.bg;
          return (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-4 gap-2">
                {GRADIENTS.map(([a, b]) => (
                  <button type="button" key={a + b} onClick={() => setBg({ ...g, from: a, to: b })} className={cx("h-10 rounded-xl border-2", g.from === a && g.to === b ? "border-ink" : "border-transparent")} style={{ background: `linear-gradient(${g.angle}deg, ${a}, ${b})` }} aria-label="Gradien" />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <ColorDot value={g.from} onChange={(c, m) => setBg({ ...g, from: c }, m)} label="Dari" />
                <ColorDot value={g.to} onChange={(c, m) => setBg({ ...g, to: c }, m)} label="Ke" />
                <div className="ml-auto flex gap-1">
                  {([180, 135, 90] as const).map((deg) => (
                    <button
                      type="button"
                      key={deg}
                      onClick={() => setBg({ ...g, angle: deg })}
                      className={cx("rounded-lg border px-2 py-1 text-[11px] font-semibold", g.angle === deg ? "border-ink bg-ink text-white" : "border-line text-muted hover:text-ink")}
                    >
                      {deg === 180 ? "↓" : deg === 135 ? "↘" : "→"}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted">
                Arah
                <input type="range" min={0} max={360} step={5} value={g.angle} onChange={(e) => setBg({ ...g, angle: Number(e.target.value) }, true)} className="flex-1 accent-ink" />
                <span className="w-9 text-right tabular-nums">{g.angle}°</span>
              </label>
            </div>
          );
        })()}
      </Section>

      <Section title="Warna aksen" aside={<button type="button" onClick={() => patch({ accent: undefined })} className={cx("text-xs font-semibold", theme.accent ? "text-muted hover:text-ink" : "text-ink")}>Bawaan</button>}>
        <Swatches colors={ACCENTS} value={theme.accent ?? ""} onPick={(c, merge) => patch({ accent: c }, merge)} fallback={preset.accent.slice(0, 7)} />
        {lowContrast && <p className="mt-2 text-xs text-warn">Warna aksen ini agak redup di atas kartu saat ini. Pertimbangkan warna yang lebih kontras.</p>}
      </Section>

      <Section title="Kartu & sudut">
        <Choice
          value={theme.card ?? "default"}
          onChange={(c) => patch({ card: c === "default" ? undefined : c })}
          options={[
            { value: "default", label: "Bawaan" },
            { value: "solid", label: "Solid" },
            { value: "glass", label: "Kaca" },
            { value: "outline", label: "Garis" },
            { value: "flat", label: "Datar" },
          ]}
        />
        <p className="mt-4 mb-2 text-xs font-semibold text-muted">Bayangan kartu</p>
        <Choice
          value={theme.shadow ?? "default"}
          onChange={(s) => patch({ shadow: s === "default" ? undefined : s })}
          options={[
            { value: "default", label: "Bawaan" },
            { value: "none", label: "Tanpa" },
            { value: "soft", label: "Lembut" },
            { value: "crisp", label: "Tegas" },
          ]}
        />
        <label className="mt-4 flex items-center gap-3 text-xs text-muted">
          Sudut
          <input type="range" min={0} max={32} value={parseInt(resolved.radius)} onChange={(e) => patch({ radius: Number(e.target.value) }, true)} className="flex-1 accent-ink" />
          <span className="w-10 text-right tabular-nums">{parseInt(resolved.radius)}px</span>
        </label>
      </Section>

      <Section title="Tombol">
        <Choice
          value={theme.button ?? preset.button}
          onChange={(b) => patch({ button: b })}
          options={(["pill", "rounded", "square"] as const).map((b) => ({
            value: b,
            label: b === "pill" ? "Bulat" : b === "rounded" ? "Lembut" : "Kotak",
            icon: <span className="block h-5 w-full bg-ink" style={{ borderRadius: b === "pill" ? 99 : b === "square" ? 3 : 8 }} />,
          }))}
        />
        <div className="mt-2">
          <Choice
            value={theme.buttonFill ?? "solid"}
            onChange={(f) => patch({ buttonFill: f === "solid" ? undefined : f })}
            options={[
              { value: "solid", label: "Penuh", icon: <span className="block h-5 w-full rounded-md bg-ink" /> },
              { value: "soft", label: "Lembut", icon: <span className="block h-5 w-full rounded-md bg-ink/15" /> },
              { value: "outline", label: "Garis", icon: <span className="block h-5 w-full rounded-md border-2 border-ink" /> },
            ]}
          />
        </div>
      </Section>

      <Section title="Huruf">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Judul">
            <Select value={theme.headingFont ?? ""} onChange={(e) => patch({ headingFont: e.target.value || undefined })}>
              <option value="">Bawaan ({preset.heading})</option>
              {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
            </Select>
          </Field>
          <Field label="Isi">
            <Select value={theme.font ?? ""} onChange={(e) => patch({ font: e.target.value || undefined })}>
              <option value="">Bawaan ({preset.body})</option>
              {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
            </Select>
          </Field>
        </div>
      </Section>

      <Section title="Header">
        <Choice
          value={theme.layout ?? "center"}
          onChange={(l) => patch({ layout: l === "center" ? undefined : l })}
          options={[
            { value: "center", label: "Tengah", icon: <LayoutIcon kind="center" /> },
            { value: "left", label: "Samping", icon: <LayoutIcon kind="left" /> },
            { value: "banner", label: "Banner", icon: <LayoutIcon kind="banner" /> },
          ]}
        />
        {theme.layout === "banner" && (
          <div className="mt-3">
            <ImageUpload value={theme.coverKey ?? null} onChange={(k) => patch({ coverKey: k ?? undefined })} aspect="aspect-[3/1]" label="Upload gambar banner" />
            <p className="mt-1.5 text-xs text-muted">Tanpa gambar, banner memakai gradien warna aksen.</p>
          </div>
        )}
        <p className="mt-4 mb-2 text-xs font-semibold text-muted">Bentuk foto profil</p>
        <Choice
          value={theme.avatar ?? "circle"}
          onChange={(a) => patch({ avatar: a === "circle" ? undefined : a })}
          options={[
            { value: "circle", label: "Bulat" },
            { value: "rounded", label: "Lembut" },
            { value: "square", label: "Kotak" },
            { value: "hidden", label: "Sembunyi" },
          ]}
        />
      </Section>

      <Section title="Efek">
        <Switch checked={theme.motion !== false} onChange={(v) => patch({ motion: v ? undefined : false })} label="Animasi & loader halaman" desc="Loader pembuka, animasi masuk konten, dan transisi gambar halus saat toko dibuka." />
      </Section>
    </div>
  );
}

function LayoutIcon({ kind }: { kind: "center" | "left" | "banner" }) {
  return (
    <span className="relative block h-9 w-full overflow-hidden rounded-md bg-ink/5">
      {kind === "banner" && <span className="absolute inset-x-0 top-0 h-3.5 bg-ink/25" />}
      <span className={cx("absolute size-3 rounded-full bg-ink", kind === "left" ? "top-2 left-2" : kind === "banner" ? "top-2 left-1/2 -translate-x-1/2 ring-2 ring-card" : "top-1.5 left-1/2 -translate-x-1/2")} />
      <span className={cx("absolute h-1 rounded bg-ink/50", kind === "left" ? "top-3 left-6 w-8" : "top-6 left-1/2 w-8 -translate-x-1/2")} />
    </span>
  );
}

function ColorDot({ value, onChange, label }: { value: string; onChange: (c: string, merge?: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted">
      <span className="relative size-7 overflow-hidden rounded-full border border-line-2" style={{ background: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value, true)} className="absolute inset-0 cursor-pointer opacity-0" />
      </span>
      {label}
    </label>
  );
}

function Swatches({ colors, value, onPick, fallback }: { colors: string[]; value: string; onPick: (c: string, merge?: boolean) => void; fallback?: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {colors.map((c) => (
        <button type="button" key={c} onClick={() => onPick(c)} aria-label={c} className={cx("size-8 rounded-full border-2 transition", value === c ? "scale-110 border-ink" : "border-white shadow ring-1 ring-line")} style={{ background: c }} />
      ))}
      <label className="relative grid size-8 cursor-pointer place-items-center overflow-hidden rounded-full border-2 border-dashed border-line-2" aria-label="Warna kustom">
        <Plus className="size-4 text-muted" />
        <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={value || fallback || "#000000"} onChange={(e) => onPick(e.target.value, true)} />
      </label>
      {value && <span className="ml-1 rounded-md bg-paper px-2 py-1 font-mono text-[11px] text-muted uppercase">{value}</span>}
    </div>
  );
}

const SAMPLE_PRODUCTS: Record<string, ProductView> = {
  s1: { id: "s1", slug: "s1", type: "course", title: "Produk Unggulan", tagline: "Contoh produk utama di tokomu", price: 149000, comparePrice: 249000, coverKey: "demo/course.jpg", settings: {} },
  s2: { id: "s2", slug: "s2", type: "digital", title: "Panduan & Template", tagline: "File siap pakai", price: 59000, comparePrice: null, coverKey: "demo/ebook.jpg", settings: {} },
  s3: { id: "s3", slug: "s3", type: "booking", title: "Sesi Konsultasi 1:1", tagline: "45 menit via Google Meet", price: 120000, comparePrice: null, coverKey: "demo/consult.jpg", settings: {} },
};

function TemplatePanel({ draft, products, onApply }: { draft: Draft; products: Products; onApply: (t: Template, keepBlocks: boolean) => void }) {
  const [pick, setPick] = useState<Template | null>(null);
  const [tag, setTag] = useState<TemplateTag | null>(null);
  const [query, setQuery] = useState("");
  const list = useMemo(() => Object.values(products), [products]);
  const previewProducts = list.length > 0 ? products : SAMPLE_PRODUCTS;
  const previewList = list.length > 0 ? list : Object.values(SAMPLE_PRODUCTS);
  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => TEMPLATES.filter((t) => (!tag || t.tag === tag) && (!q || t.name.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q) || t.tag.toLowerCase().includes(q))),
    [tag, q],
  );

  return (
    <div>
      <p className="mb-3 text-sm text-muted">Mulai dari tata letak siap pakai, lalu sesuaikan. Produkmu otomatis dimasukkan.</p>
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Cari dari ${TEMPLATES.length} template…`}
        icon={<Search className="size-4" />}
        aria-label="Cari template"
        className="mb-3"
      />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {[null, ...TEMPLATE_TAGS].map((g) => {
          const count = g ? TEMPLATES.filter((t) => t.tag === g).length : TEMPLATES.length;
          return (
            <button
              key={g ?? "all"}
              type="button"
              onClick={() => setTag(g)}
              className={cx("rounded-full border px-3 py-1 text-xs font-semibold transition", tag === g ? "border-ink bg-ink text-white" : "border-line text-ink-2 hover:border-line-2")}
            >
              {g ? `${g} (${count})` : `Semua (${count})`}
            </button>
          );
        })}
      </div>
      {filtered.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-2 p-6 text-center text-sm text-muted">Tidak ada template yang cocok dengan “{query}”.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {filtered.map((t) => {
            const sample = { ...draft, theme: { ...t.theme, coverKey: t.theme.coverKey ?? draft.theme.coverKey }, blocks: t.build(previewList) };
            return (
              <button type="button" key={t.id} onClick={() => setPick(t)} className="group min-w-0 overflow-hidden rounded-2xl border-2 border-line text-left transition hover:border-ink">
                <div className="pointer-events-none relative h-48 overflow-hidden sm:h-52">
                  <div className="absolute top-2 right-2 z-10 flex gap-1">
                    {t.isNew && <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold text-white shadow">Baru</span>}
                  </div>
                  <div className="w-[375px] origin-top-left scale-[.41] sm:scale-[.48]">
                    <StorePage preview store={sample} products={previewProducts} branding={false} />
                  </div>
                </div>
                <div className="border-t border-line px-3 py-2.5">
                  <p className="truncate text-sm font-bold">{t.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted">{t.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
      <Modal open={!!pick} onClose={() => setPick(null)} title={`Pakai template ${pick?.name ?? ""}?`}>
        <p className="text-sm text-muted">Pilih apakah blok yang sudah kamu susun ikut diganti. Kamu tetap bisa membatalkan dengan tombol urungkan.</p>
        {list.length === 0 && (
          <Alert tone="brand" className="mt-3 text-xs">Tokomu belum punya produk. Produk contoh di pratinjau akan muncul otomatis setelah kamu menambahkan produk.</Alert>
        )}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => { onApply(pick!, true); setPick(null); }}>Ganti gaya saja</Button>
          <Button onClick={() => { onApply(pick!, false); setPick(null); }}><LayoutTemplate className="size-4" /> Ganti gaya & susunan</Button>
        </div>
      </Modal>
    </div>
  );
}

const BLOCK_GROUPS: { title: string; items: { type: BlockType; label: string; desc: string; icon: typeof Package }[] }[] = [
  {
    title: "Jualan & Promo",
    items: [
      { type: "catalog", label: "Katalog", desc: "Semua produk otomatis, dengan cari, filter kategori, dan urutan", icon: LayoutGrid },
      { type: "product", label: "Produk", desc: "Tampilkan satu produk pilihan", icon: Package },
      { type: "pricelist", label: "Daftar Harga", desc: "Paket jasa atau menu dalam satu kartu", icon: Receipt },
      { type: "affiliate", label: "Affiliate", desc: "Etalase link Shopee, Tokopedia, TikTok", icon: ShoppingBag },
      { type: "voucher", label: "Kode Promo", desc: "Kupon diskon yang bisa langsung disalin", icon: TicketPercent },
      { type: "countdown", label: "Hitung mundur", desc: "Timer promo atau event akan dimulai", icon: Timer },
      { type: "callout", label: "Sorotan", desc: "Kotak pengumuman atau catatan penting", icon: Megaphone },
    ],
  },
  {
    title: "Konten & Lokasi",
    items: [
      { type: "link", label: "Link", desc: "Tombol tautan keluar dengan ikon atau emoji", icon: Link2 },
      { type: "heading", label: "Judul", desc: "Pemisah judul untuk tiap bagian", icon: Heading },
      { type: "text", label: "Teks", desc: "Paragraf profil, info, atau cerita singkat", icon: Type },
      { type: "image", label: "Gambar", desc: "Foto banner atau poster dengan link opsional", icon: ImageIcon },
      { type: "gallery", label: "Galeri", desc: "Grid hingga 12 foto yang bisa diperbesar", icon: Images },
      { type: "video", label: "Video/Musik", desc: "Embed YouTube, Vimeo, atau Spotify", icon: Video },
      { type: "location", label: "Lokasi", desc: "Alamat toko, jam buka, dan Google Maps", icon: MapPin },
    ],
  },
  {
    title: "Kepercayaan & Alur",
    items: [
      { type: "stats", label: "Statistik", desc: "Angka pencapaian seperti jumlah klien/ulasan", icon: BarChart3 },
      { type: "steps", label: "Alur / Jadwal", desc: "Langkah pemesanan atau rundown acara", icon: ListOrdered },
      { type: "testimonial", label: "Testimoni", desc: "Ulasan pembeli lengkap dengan rating bintang", icon: Quote },
      { type: "faq", label: "FAQ", desc: "Daftar tanya jawab yang bisa dibuka-tutup", icon: HelpCircle },
      { type: "divider", label: "Pemisah", desc: "Garis, titik, atau ruang kosong", icon: Minus },
    ],
  },
];
const BLOCK_META = Object.fromEntries(BLOCK_GROUPS.flatMap((g) => g.items).map((i) => [i.type, i]));
const LINK_EMOJIS = ["🔗", "🛍️", "🎬", "💬", "📄", "🎧", "⚡", "📅"];
const newPricelistItem = (): PricelistItem => ({ id: nanoid(8), name: "", price: "" });

function newBlock(type: BlockType, products: Products): Block {
  const id = nanoid(8);
  switch (type) {
    case "product": return { id, type, productId: Object.values(products)[0]?.id ?? "", style: "card" };
    case "link": return { id, type, title: "Link baru", url: "", emoji: "🔗" };
    case "heading": return { id, type, text: "Judul bagian" };
    case "text": return { id, type, text: "Tulis sesuatu di sini." };
    case "video": return { id, type, url: "" };
    case "image": return { id, type, key: "", ratio: "auto" };
    case "gallery": return { id, type, keys: [], cols: 3 };
    case "divider": return { id, type, style: "line" };
    case "faq": return { id, type, title: "Pertanyaan umum", items: [{ q: "Bagaimana cara bayar?", a: "Scan QRIS dari e-wallet atau m-banking apa pun." }] };
    case "testimonial": return { id, type, items: [{ name: "Nama pembeli", role: "Pembeli", text: "Tulis testimoni di sini.", rating: 5 }] };
    case "countdown": return { id, type, title: "Promo berakhir dalam", to: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 11) + "20:00" };
    case "affiliate": return { id, type, title: "Rekomendasiku", layout: "grid", items: [newAffiliateItem()] };
    case "callout": return { id, type, badge: "Info", title: "Promo spesial minggu ini", text: "Tulis pengumuman atau detail promo di sini." };
    case "stats": return { id, type, items: [{ value: "100+", label: "Pembeli puas" }, { value: "4.9★", label: "Rating" }, { value: "0%", label: "Potongan" }] };
    case "pricelist": return { id, type, title: "Daftar harga", items: [{ id: nanoid(8), name: "Paket Dasar", desc: "Cocok untuk pemula", price: "Rp150.000" }, { id: nanoid(8), name: "Paket Lengkap", desc: "Paling diminati", price: "Rp350.000", badge: "Populer" }] };
    case "voucher": return { id, type, title: "Diskon spesial pembeli", code: "HEMAT10", desc: "Potongan 10% tanpa minimal belanja" };
    case "location": return { id, type, name: "Studio / Toko Kami", address: "Jl. Contoh No. 12, Bandung", hours: "Senin–Sabtu · 09.00–20.00 WIB", mapUrl: "" };
    case "catalog": return { id, type, title: "Semua produk", sort: "featured", layout: "grid", limit: 6, search: true, chips: true };
    case "steps": return { id, type, title: "Cara pesan", items: [{ step: "1", title: "Pilih paket", desc: "Tentukan layanan atau produk yang sesuai." }, { step: "2", title: "Bayar via QRIS", desc: "Pembayaran otomatis terdeteksi lewat kode unik." }, { step: "3", title: "Proses & kirim", desc: "Pesanan langsung kami kerjakan." }] };
  }
}

function blockTitle(b: Block, products: Products) {
  switch (b.type) {
    case "product": return products[b.productId]?.title ?? "Pilih produk";
    case "link": return b.title || "Link";
    case "heading":
    case "text": return b.text || "(kosong)";
    case "video": return b.title || b.url || "Tempel link YouTube/Spotify";
    case "image": return b.alt || (b.key ? "Gambar" : "Belum ada gambar");
    case "gallery": return `${b.keys.length} foto`;
    case "divider": return b.style === "space" ? "Jarak kosong" : b.style === "dots" ? "Titik-titik" : "Garis";
    case "faq": return b.title || `${b.items.length} pertanyaan`;
    case "testimonial": return `${b.items.length} testimoni`;
    case "countdown": return b.title || "Hitung mundur";
    case "affiliate": return b.title || `${b.items.length} produk affiliate`;
    case "callout": return b.title || "Sorotan";
    case "stats": return b.items.map((x) => x.value).filter(Boolean).join(" · ") || "Statistik";
    case "pricelist": return b.title || `${b.items.length} paket harga`;
    case "voucher": return b.code ? `${b.code} · ${b.title}` : b.title || "Kode promo";
    case "location": return b.name || "Lokasi";
    case "steps": return b.title || `${b.items.length} langkah`;
    case "catalog": return b.title || "Katalog produk";
  }
}

function BlocksPanel({ blocks, onChange, products, published, categories }: { blocks: Block[]; onChange: (b: Block[], merge?: boolean) => void; products: Products; published: Record<string, boolean>; categories: CategoryView[] }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    onChange(arrayMove(blocks, blocks.findIndex((b) => b.id === e.active.id), blocks.findIndex((b) => b.id === e.over!.id)));
  }

  function add(type: BlockType) {
    const b = newBlock(type, products);
    onChange([...blocks, b]);
    setOpenId(b.id);
    setAdding(false);
    requestAnimationFrame(() => document.getElementById(`block-${b.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }

  const moveBlock = (i: number, d: -1 | 1) => onChange(arrayMove(blocks, i, i + d));
  const update = (id: string, patch: Partial<Block>, merge = false) => onChange(blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)), merge);

  return (
    <div>
      <DndContext id="blocks" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-2">
            {blocks.map((b, i) => (
              <SortableBlock
                key={b.id}
                block={b}
                open={openId === b.id}
                isFirst={i === 0}
                isLast={i === blocks.length - 1}
                onMoveUp={() => moveBlock(i, -1)}
                onMoveDown={() => moveBlock(i, 1)}
                onToggle={() => setOpenId(openId === b.id ? null : b.id)}
                onRemove={() => onChange(blocks.filter((x) => x.id !== b.id))}
                onDuplicate={() => onChange([...blocks.slice(0, i + 1), { ...structuredClone(b), id: nanoid(8) }, ...blocks.slice(i + 1)])}
                onChange={(p, merge) => update(b.id, p, merge)}
                products={products}
                published={published}
                categories={categories}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {blocks.length === 0 && <p className="rounded-2xl border-2 border-dashed border-line-2 p-6 text-center text-sm text-muted">Halaman tokomu masih kosong. Tambahkan blok pertama, atau pilih dari tab Template.</p>}

      <Button variant="secondary" className="mt-3 w-full border-dashed" onClick={() => setAdding(true)}><Plus className="size-4" /> Tambah blok</Button>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-muted"><Sparkles className="size-3.5" /> Seret atau gunakan panah di dalam blok untuk mengurutkan. Ikon mata menyembunyikan blok tanpa menghapusnya.</p>

      <Modal open={adding} onClose={() => setAdding(false)} title="Tambah blok" wide>
        <div className="space-y-5">
          {BLOCK_GROUPS.map((g) => (
            <div key={g.title}>
              <p className="mb-2 text-[11px] font-bold tracking-wide text-muted uppercase">{g.title}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {g.items.map((t) => (
                  <button
                    type="button"
                    key={t.type}
                    onClick={() => add(t.type)}
                    className="flex items-start gap-3 rounded-xl border border-line bg-card p-3 text-left transition hover:border-ink hover:bg-paper/50"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-paper text-ink"><t.icon className="size-4" /></span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold leading-tight">{t.label}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-muted">{t.desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}

function SortableBlock({
  block: b, open, isFirst, isLast, onMoveUp, onMoveDown, onToggle, onRemove, onDuplicate, onChange, products, published, categories,
}: {
  block: Block; open: boolean; isFirst: boolean; isLast: boolean; onMoveUp: () => void; onMoveDown: () => void;
  onToggle: () => void; onRemove: () => void; onDuplicate: () => void;
  onChange: (p: Partial<Block>, merge?: boolean) => void; products: Products; published: Record<string, boolean>; categories: CategoryView[];
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: b.id });
  const meta = BLOCK_META[b.type];
  const draftProduct = b.type === "product" && products[b.productId] && !published[b.productId];
  const productList = Object.values(products);

  return (
    <div id={`block-${b.id}`} ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cx("rounded-2xl border bg-card", isDragging ? "z-10 border-ink shadow-xl" : "border-line", b.hidden && "opacity-60")}>
      <div className="flex items-center gap-1 p-2">
        <button type="button" {...attributes} {...listeners} className="shrink-0 cursor-grab touch-none rounded-lg p-1.5 text-muted hover:bg-ink/5 active:cursor-grabbing" aria-label="Geser untuk mengurutkan">
          <GripVertical className="size-4" />
        </button>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-paper"><meta.icon className="size-4" /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{blockTitle(b, products)}</span>
            <span className="block truncate text-xs text-muted">{meta.label}{b.hidden ? " · disembunyikan" : draftProduct ? " · draf, tidak tampil" : ""}</span>
          </span>
        </button>
        <button type="button" onClick={() => onChange({ hidden: b.hidden ? undefined : true })} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5" aria-label={b.hidden ? "Tampilkan" : "Sembunyikan"}>
          {b.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
        <button type="button" onClick={onDuplicate} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5" aria-label="Duplikat"><Copy className="size-4" /></button>
        <button type="button" onClick={onRemove} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-bad-soft hover:text-bad" aria-label="Hapus blok"><Trash2 className="size-4" /></button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-line p-3 animate-rise">
          <div className="flex items-center justify-between text-[11px] text-muted">
            <span>Urutan blok</span>
            <div className="flex items-center gap-1">
              <button type="button" onClick={onMoveUp} disabled={isFirst} className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 font-semibold hover:bg-paper disabled:opacity-35" aria-label="Naikkan blok">
                <ArrowUp className="size-3" /> Naik
              </button>
              <button type="button" onClick={onMoveDown} disabled={isLast} className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 font-semibold hover:bg-paper disabled:opacity-35" aria-label="Turunkan blok">
                <ArrowDown className="size-3" /> Turun
              </button>
            </div>
          </div>

          {b.type === "product" && (
            productList.length === 0 ? (
              <Alert tone="brand" className="text-xs">
                Kamu belum punya produk. <Link to="/dasbor/produk/baru" className="font-semibold underline">Buat produk pertama</Link>
              </Alert>
            ) : (
              <>
                <Select value={b.productId} onChange={(e) => onChange({ productId: e.target.value })}>
                  {productList.map((p) => <option key={p.id} value={p.id}>{p.title}{published[p.id] ? "" : " (draf)"}</option>)}
                </Select>
                <Choice value={b.style} onChange={(st) => onChange({ style: st })} options={[{ value: "card", label: "Kartu" }, { value: "featured", label: "Besar" }, { value: "compact", label: "Tombol" }]} />
              </>
            )
          )}
          {b.type === "catalog" && <CatalogEditor block={b} onChange={onChange} products={products} published={published} categories={categories} />}
          {b.type === "link" && (
            <>
              <div className="grid grid-cols-[64px_1fr] gap-2">
                <Input value={b.emoji ?? ""} onChange={(e) => onChange({ emoji: e.target.value }, true)} className="text-center" maxLength={8} aria-label="Emoji" placeholder="🔗" />
                <Input value={b.title} onChange={(e) => onChange({ title: e.target.value }, true)} placeholder="Judul link" aria-label="Judul link" />
              </div>
              <div className="flex flex-wrap gap-1">
                {LINK_EMOJIS.map((em) => (
                  <button
                    type="button"
                    key={em}
                    onClick={() => onChange({ emoji: em })}
                    className={cx("grid size-7 place-items-center rounded-lg border text-sm transition", b.emoji === em ? "border-ink bg-paper" : "border-line hover:border-line-2")}
                    aria-label={`Pilih emoji ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <Input value={b.subtitle ?? ""} onChange={(e) => onChange({ subtitle: e.target.value || undefined }, true)} placeholder="Subjudul singkat (opsional)" aria-label="Subjudul" maxLength={120} />
              <Input value={b.url} onChange={(e) => onChange({ url: e.target.value }, true)} placeholder="https://contoh.com" type="url" prefix={<Link2 className="size-4" />} aria-label="URL link" />
              <div className="flex items-center gap-3">
                <ImageUpload value={b.thumbKey ?? null} onChange={(k) => onChange({ thumbKey: k ?? undefined })} aspect="aspect-square" className="w-14 shrink-0" label="Ikon" />
                <div className="min-w-0 flex-1 space-y-1">
                  <Switch checked={!!b.highlight} onChange={(v) => onChange({ highlight: v || undefined })} label="Sorot link ini" desc="Diberi denyut halus supaya menonjol." />
                  {b.thumbKey && <p className="text-[11px] text-muted">Thumbnail gambar menggantikan emoji di halaman toko.</p>}
                </div>
              </div>
            </>
          )}
          {b.type === "heading" && <Input value={b.text} onChange={(e) => onChange({ text: e.target.value }, true)} aria-label="Judul bagian" />}
          {b.type === "text" && <Textarea value={b.text} onChange={(e) => onChange({ text: e.target.value }, true)} rows={3} aria-label="Isi teks" />}
          {b.type === "video" && (() => {
            const yt = youtubeEmbed(b.url);
            const sp = spotifyEmbed(b.url);
            const platform = yt ? (b.url.includes("vimeo.com") ? "Vimeo" : "YouTube") : sp ? "Spotify" : null;
            return (
              <div className="space-y-2.5">
                <Input value={b.title ?? ""} onChange={(e) => onChange({ title: e.target.value || undefined }, true)} placeholder="Judul video/musik (opsional)" aria-label="Judul video" />
                <Field
                  label="Link YouTube, Vimeo, atau Spotify"
                  hint={platform ? <span className="font-semibold text-ok">Terdeteksi: {platform}</span> : undefined}
                  error={b.url.trim() && !platform ? "Link belum dikenali. Tempel URL YouTube, Vimeo, atau Spotify yang valid." : undefined}
                >
                  <Input value={b.url} onChange={(e) => onChange({ url: e.target.value }, true)} placeholder="https://youtu.be/… atau https://open.spotify.com/…" prefix={<Video className="size-4" />} />
                </Field>
              </div>
            );
          })()}
          {b.type === "image" && (
            <>
              <ImageUpload value={b.key || null} onChange={(k) => onChange({ key: k ?? "" })} aspect="aspect-[16/9]" />
              {!b.key && <p className="text-xs text-warn">Upload gambar agar blok ini tampil dan tersimpan.</p>}
              <Choice value={b.ratio ?? "auto"} onChange={(r) => onChange({ ratio: r })} options={[{ value: "auto", label: "Asli" }, { value: "square", label: "1:1" }, { value: "wide", label: "16:9" }]} />
              <Input value={b.url ?? ""} onChange={(e) => onChange({ url: e.target.value }, true)} placeholder="Link saat diklik (opsional)" prefix={<Link2 className="size-4" />} />
              <Input value={b.alt ?? ""} onChange={(e) => onChange({ alt: e.target.value }, true)} placeholder="Keterangan gambar (opsional)" />
            </>
          )}
          {b.type === "gallery" && (
            <>
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Foto galeri</span>
                <span>{b.keys.length}/12 foto</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {b.keys.map((k, i) => (
                  <div key={k} className="group relative">
                    <img src={mediaSrc(k)} alt="" className="aspect-square w-full rounded-xl object-cover" />
                    <button type="button" onClick={() => onChange({ keys: b.keys.filter((_, j) => j !== i) })} className="absolute top-1 right-1 rounded-full bg-ink/75 p-1 text-white" aria-label="Hapus foto"><X className="size-3" /></button>
                    <div className="absolute inset-x-1 bottom-1 flex justify-between gap-1">
                      <button
                        type="button"
                        disabled={i === 0}
                        onClick={() => onChange({ keys: arrayMove(b.keys, i, i - 1) })}
                        className="rounded-md bg-ink/70 px-1.5 py-0.5 text-[10px] text-white disabled:opacity-0"
                        aria-label="Geser kiri"
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        disabled={i === b.keys.length - 1}
                        onClick={() => onChange({ keys: arrayMove(b.keys, i, i + 1) })}
                        className="rounded-md bg-ink/70 px-1.5 py-0.5 text-[10px] text-white disabled:opacity-0"
                        aria-label="Geser kanan"
                      >
                        →
                      </button>
                    </div>
                  </div>
                ))}
                {b.keys.length < 12 && <ImageUpload key={b.keys.length} value={null} onChange={(k) => k && onChange({ keys: [...b.keys, k] })} aspect="aspect-square" label="Tambah" />}
              </div>
              <Choice value={String(b.cols ?? 3) as "2" | "3"} onChange={(c) => onChange({ cols: c === "2" ? 2 : 3 })} options={[{ value: "2", label: "2 kolom" }, { value: "3", label: "3 kolom" }]} />
            </>
          )}
          {b.type === "divider" && (
            <Choice value={b.style ?? "line"} onChange={(st) => onChange({ style: st })} options={[{ value: "line", label: "Garis" }, { value: "dots", label: "Titik" }, { value: "space", label: "Jarak" }]} />
          )}
          {b.type === "faq" && (
            <>
              <Input value={b.title ?? ""} onChange={(e) => onChange({ title: e.target.value }, true)} placeholder="Judul bagian (opsional)" />
              {b.items.map((it, i) => (
                <div key={i} className="space-y-2 rounded-xl bg-paper p-2.5">
                  <div className="flex items-center gap-1">
                    <Input value={it.q} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) }, true)} placeholder="Pertanyaan" className="min-w-0 flex-1" />
                    <button type="button" disabled={i === 0} onClick={() => onChange({ items: arrayMove(b.items, i, i - 1) })} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Naikkan"><ArrowUp className="size-3.5" /></button>
                    <button type="button" disabled={i === b.items.length - 1} onClick={() => onChange({ items: arrayMove(b.items, i, i + 1) })} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Turunkan"><ArrowDown className="size-3.5" /></button>
                    <button type="button" onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })} className="shrink-0 rounded-lg p-1.5 text-muted hover:text-bad" aria-label="Hapus pertanyaan"><Trash2 className="size-4" /></button>
                  </div>
                  <Textarea value={it.a} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) }, true)} rows={2} placeholder="Jawaban" />
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ items: [...b.items, { q: "", a: "" }] })}><Plus className="size-4" /> Pertanyaan</Button>
            </>
          )}
          {b.type === "testimonial" && (
            <>
              {b.items.map((it, i) => (
                <div key={i} className="space-y-2 rounded-xl bg-paper p-2.5">
                  <div className="flex items-start gap-2">
                    <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                      <Input value={it.name} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }, true)} placeholder="Nama" aria-label="Nama pemberi testimoni" />
                      <Input value={it.role ?? ""} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)) }, true)} placeholder="Keterangan (mis. Pembeli)" aria-label="Keterangan" />
                    </div>
                    <button type="button" onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })} className="mt-1.5 shrink-0 rounded-lg p-2 text-muted hover:text-bad" aria-label="Hapus testimoni"><Trash2 className="size-4" /></button>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="mr-1 text-[11px] font-medium text-muted">Rating:</span>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        type="button"
                        key={star}
                        onClick={() => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, rating: x.rating === star ? undefined : star } : x)) })}
                        className={cx("rounded p-0.5", (it.rating ?? 0) >= star ? "text-warn" : "text-line-2 hover:text-muted")}
                        aria-label={`${star} bintang`}
                      >
                        <Star className={cx("size-4", (it.rating ?? 0) >= star && "fill-current")} />
                      </button>
                    ))}
                  </div>
                  <Textarea value={it.text} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) }, true)} rows={2} placeholder="Isi testimoni" />
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ items: [...b.items, { name: "", text: "", rating: 5 }] })}><Plus className="size-4" /> Testimoni</Button>
            </>
          )}
          {b.type === "callout" && (
            <>
              <Input value={b.badge ?? ""} onChange={(e) => onChange({ badge: e.target.value || undefined }, true)} placeholder="Label kecil (opsional, mis. Promo)" maxLength={32} />
              <Input value={b.title} onChange={(e) => onChange({ title: e.target.value }, true)} placeholder="Judul sorotan" maxLength={100} />
              <Textarea value={b.text ?? ""} onChange={(e) => onChange({ text: e.target.value || undefined }, true)} rows={2} placeholder="Penjelasan singkat (opsional)" maxLength={400} />
              <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                <Input value={b.url ?? ""} onChange={(e) => onChange({ url: e.target.value || undefined }, true)} placeholder="Link tombol (opsional)" prefix={<Link2 className="size-4" />} />
                <Input value={b.label ?? ""} onChange={(e) => onChange({ label: e.target.value || undefined }, true)} placeholder="Teks tombol" />
              </div>
            </>
          )}
          {b.type === "stats" && (
            <>
              {b.items.map((it, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input value={it.value} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) }, true)} placeholder="Angka (mis. 120+)" className="w-24 shrink-0 sm:w-28" maxLength={24} />
                  <Input value={it.label} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }, true)} placeholder="Keterangan (mis. Klien)" className="min-w-0 flex-1" maxLength={40} />
                  {b.items.length > 2 && (
                    <button type="button" onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })} className="shrink-0 rounded-lg p-1.5 text-muted hover:text-bad" aria-label="Hapus item"><Trash2 className="size-4" /></button>
                  )}
                </div>
              ))}
              {b.items.length < 4 && (
                <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ items: [...b.items, { value: "", label: "" }] })}><Plus className="size-4" /> Tambah angka</Button>
              )}
            </>
          )}
          {b.type === "pricelist" && (
            <>
              <Input value={b.title ?? ""} onChange={(e) => onChange({ title: e.target.value || undefined }, true)} placeholder="Judul bagian (mis. Daftar harga)" />
              {b.items.map((it, i) => (
                <div key={it.id} className="space-y-2 rounded-xl bg-paper p-2.5">
                  <div className="grid gap-2 sm:grid-cols-[1fr_130px]">
                    <Input value={it.name} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }, true)} placeholder="Nama paket / item" maxLength={80} />
                    <Input value={it.price} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)) }, true)} placeholder="Rp150.000" maxLength={40} />
                  </div>
                  <Input value={it.desc ?? ""} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, desc: e.target.value || undefined } : x)) }, true)} placeholder="Keterangan singkat (opsional)" maxLength={160} />
                  <div className="grid gap-2 sm:grid-cols-[1fr_120px]">
                    <Input value={it.url ?? ""} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, url: e.target.value || undefined } : x)) }, true)} placeholder="Link saat diklik (opsional)" type="url" prefix={<Link2 className="size-4" />} />
                    <Input value={it.badge ?? ""} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, badge: e.target.value || undefined } : x)) }, true)} placeholder="Label (Populer)" maxLength={24} />
                  </div>
                  <div className="flex justify-end gap-1">
                    <button type="button" disabled={i === 0} onClick={() => onChange({ items: arrayMove(b.items, i, i - 1) })} className="rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Naikkan"><ArrowUp className="size-3.5" /></button>
                    <button type="button" disabled={i === b.items.length - 1} onClick={() => onChange({ items: arrayMove(b.items, i, i + 1) })} className="rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Turunkan"><ArrowDown className="size-3.5" /></button>
                    <button type="button" onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })} className="rounded-lg p-1.5 text-muted hover:text-bad" aria-label="Hapus item"><Trash2 className="size-4" /></button>
                  </div>
                </div>
              ))}
              {b.items.length < 20 && (
                <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ items: [...b.items, newPricelistItem()] })}><Plus className="size-4" /> Tambah paket</Button>
              )}
            </>
          )}
          {b.type === "voucher" && (
            <>
              <Input value={b.title} onChange={(e) => onChange({ title: e.target.value }, true)} placeholder="Judul promo (mis. Diskon member baru)" maxLength={100} />
              <Input value={b.code} onChange={(e) => onChange({ code: e.target.value.toUpperCase() }, true)} placeholder="Kode voucher (mis. HEMAT10)" maxLength={40} prefix={<TicketPercent className="size-4" />} className="font-mono" />
              <Input value={b.desc ?? ""} onChange={(e) => onChange({ desc: e.target.value || undefined }, true)} placeholder="Syarat & keterangan (opsional)" maxLength={200} />
            </>
          )}
          {b.type === "location" && (
            <>
              <Input value={b.name} onChange={(e) => onChange({ name: e.target.value }, true)} placeholder="Nama tempat / toko" maxLength={100} prefix={<MapPin className="size-4" />} />
              <Textarea value={b.address} onChange={(e) => onChange({ address: e.target.value }, true)} rows={2} placeholder="Alamat lengkap" maxLength={300} />
              <Input value={b.hours ?? ""} onChange={(e) => onChange({ hours: e.target.value || undefined }, true)} placeholder="Jam buka (mis. Senin–Sabtu · 09.00–20.00)" maxLength={120} />
              <Input value={b.mapUrl ?? ""} onChange={(e) => onChange({ mapUrl: e.target.value || undefined }, true)} placeholder="Link Google Maps (opsional)" type="url" prefix={<Link2 className="size-4" />} />
            </>
          )}
          {b.type === "steps" && (
            <>
              <Input value={b.title ?? ""} onChange={(e) => onChange({ title: e.target.value || undefined }, true)} placeholder="Judul bagian (mis. Cara pesan / Rundown)" maxLength={100} />
              {b.items.map((it, i) => (
                <div key={i} className="space-y-2 rounded-xl bg-paper p-2.5">
                  <div className="flex items-center gap-1.5">
                    <Input value={it.step} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, step: e.target.value } : x)) }, true)} placeholder="1 / 19.00" className="w-16 shrink-0 sm:w-20" maxLength={16} />
                    <Input value={it.title} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }, true)} placeholder="Judul langkah" className="min-w-0 flex-1" maxLength={100} />
                    <button type="button" disabled={i === 0} onClick={() => onChange({ items: arrayMove(b.items, i, i - 1) })} className="shrink-0 rounded-lg p-1 text-muted hover:bg-ink/5 disabled:opacity-30 sm:p-1.5" aria-label="Naikkan"><ArrowUp className="size-3.5" /></button>
                    <button type="button" disabled={i === b.items.length - 1} onClick={() => onChange({ items: arrayMove(b.items, i, i + 1) })} className="shrink-0 rounded-lg p-1 text-muted hover:bg-ink/5 disabled:opacity-30 sm:p-1.5" aria-label="Turunkan"><ArrowDown className="size-3.5" /></button>
                    <button type="button" onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })} className="shrink-0 rounded-lg p-1 text-muted hover:text-bad sm:p-1.5" aria-label="Hapus langkah"><Trash2 className="size-4" /></button>
                  </div>
                  <Input value={it.desc ?? ""} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, desc: e.target.value || undefined } : x)) }, true)} placeholder="Deskripsi singkat (opsional)" maxLength={240} />
                </div>
              ))}
              {b.items.length < 12 && (
                <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ items: [...b.items, { step: String(b.items.length + 1), title: "" }] })}><Plus className="size-4" /> Tambah langkah</Button>
              )}
            </>
          )}
          {b.type === "affiliate" && <AffiliateEditor block={b} onChange={onChange} />}
          {b.type === "countdown" && (
            <>
              <Input value={b.title} onChange={(e) => onChange({ title: e.target.value }, true)} placeholder="Judul, misal: Promo berakhir dalam" />
              <Field label="Berakhir pada (WIB)">
                <Input type="datetime-local" value={b.to} onChange={(e) => onChange({ to: e.target.value })} />
              </Field>
              <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                <Input value={b.url ?? ""} onChange={(e) => onChange({ url: e.target.value }, true)} placeholder="Link tombol (opsional)" prefix={<Link2 className="size-4" />} />
                <Input value={b.label ?? ""} onChange={(e) => onChange({ label: e.target.value }, true)} placeholder="Teks tombol" />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const newAffiliateItem = (): AffiliateItem => ({ id: nanoid(8), title: "", url: "" });

function CatalogEditor({ block: b, onChange, products, published, categories }: { block: Extract<Block, { type: "catalog" }>; onChange: (p: Partial<Block>, merge?: boolean) => void; products: Products; published: Record<string, boolean>; categories: CategoryView[] }) {
  const count = Object.values(products).filter((p) => published[p.id] && (!b.categoryId || p.categoryIds?.includes(b.categoryId)) && (!b.productType || p.type === b.productType)).length;
  return (
    <div className="space-y-3">
      <Input value={b.title ?? ""} onChange={(e) => onChange({ title: e.target.value || undefined }, true)} placeholder="Judul (opsional), mis. Semua produk" aria-label="Judul katalog" maxLength={100} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Kategori">
          <Select value={b.categoryId ?? ""} onChange={(e) => onChange({ categoryId: e.target.value || undefined })}>
            <option value="">Semua kategori</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Jenis produk">
          <Select value={b.productType ?? ""} onChange={(e) => onChange({ productType: (e.target.value || undefined) as ProductType | undefined })}>
            <option value="">Semua jenis</option>
            {PRODUCT_TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
          </Select>
        </Field>
        <Field label="Urutan awal">
          <Select value={b.sort} onChange={(e) => onChange({ sort: e.target.value as CatalogSort })}>
            {CATALOG_SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
        <Field label="Jumlah ditampilkan" hint="Sisanya lewat tombol Lihat semua">
          <Input type="number" min={2} max={48} value={b.limit} onChange={(e) => onChange({ limit: Math.min(48, Math.max(2, Number(e.target.value) || 6)) }, true)} />
        </Field>
      </div>
      <Choice value={b.layout} onChange={(v) => onChange({ layout: v })} options={[{ value: "grid", label: "Grid 2 kolom" }, { value: "list", label: "Daftar" }]} />
      <Switch checked={b.search} onChange={(v) => onChange({ search: v })} label="Kotak pencarian" desc="Pembeli bisa mencari dan mengurutkan produk." />
      {!b.categoryId && <Switch checked={b.chips} onChange={(v) => onChange({ chips: v })} label="Filter kategori" desc="Deretan tombol kategori di atas produk." />}
      <p className="text-xs text-muted">
        {count} produk tayang cocok dengan blok ini. {categories.length === 0 ? <>Buat kategori di <Link to="/dasbor/produk" className="font-semibold underline">halaman Produk</Link>.</> : <Link to="/dasbor/produk" className="font-semibold underline">Kelola kategori</Link>}
      </p>
    </div>
  );
}

function AffiliateEditor({ block: b, onChange }: { block: Extract<Block, { type: "affiliate" }>; onChange: (p: Partial<Block>, merge?: boolean) => void }) {
  const set = (i: number, patch: Partial<AffiliateItem>, merge = true) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }, merge);
  const move = (i: number, d: -1 | 1) => onChange({ items: arrayMove(b.items, i, i + d) });
  const num = (v: string) => (v ? Number(v.replace(/\D/g, "")) || undefined : undefined);
  return (
    <>
      <Input value={b.title ?? ""} onChange={(e) => onChange({ title: e.target.value }, true)} placeholder="Judul bagian, misal: Racun belanja minggu ini" />
      <Choice value={b.layout} onChange={(l) => onChange({ layout: l })} options={[{ value: "grid", label: "Grid 2 kolom" }, { value: "scroll", label: "Geser" }, { value: "list", label: "Daftar" }]} />
      {b.items.map((it, i) => {
        const m = it.url ? marketOf(it.url) : null;
        const off = discountPct(it.price, it.comparePrice);
        return (
          <div key={it.id} className="space-y-2 rounded-xl bg-paper p-2.5">
            <div className="flex gap-2">
              <ImageUpload value={it.imageKey ?? null} onChange={(k) => set(i, { imageKey: k ?? undefined }, false)} aspect="aspect-square" className="w-16 shrink-0" label="Foto" />
              <div className="min-w-0 flex-1 space-y-2">
                <Input value={it.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="Nama produk" />
                <Input value={it.url} onChange={(e) => set(i, { url: e.target.value })} placeholder="Link affiliate (Shopee, Tokopedia, TikTok…)" type="url" prefix={<Link2 className="size-4" />} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block min-w-0">
                <span className="mb-1 block text-[11px] font-medium text-muted">Harga jual</span>
                <Input value={it.price ?? ""} onChange={(e) => set(i, { price: num(e.target.value) })} placeholder="0" inputMode="numeric" prefix="Rp" />
              </label>
              <label className="block min-w-0">
                <span className="mb-1 block text-[11px] font-medium text-muted">Harga coret {off > 0 && <b className="text-ok">(-{off}%)</b>}</span>
                <Input value={it.comparePrice ?? ""} onChange={(e) => set(i, { comparePrice: num(e.target.value) })} placeholder="Opsional" inputMode="numeric" prefix="Rp" />
              </label>
              <label className="col-span-2 block min-w-0">
                <span className="mb-1 block text-[11px] font-medium text-muted">Label promo (opsional)</span>
                <Input value={it.badge ?? ""} onChange={(e) => set(i, { badge: e.target.value || undefined })} placeholder="mis. Terlaris, Hemat 20%" maxLength={24} />
              </label>
            </div>
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-xs text-muted">{m ? <>Terdeteksi: <b className="text-ink">{m.label}</b></> : it.url ? "Link toko online lain" : "Tempel link dari aplikasi marketplace"}</span>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Naikkan"><ArrowUp className="size-4" /></button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === b.items.length - 1} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Turunkan"><ArrowDown className="size-4" /></button>
              <button type="button" onClick={() => onChange({ items: [...b.items.slice(0, i + 1), { ...it, id: nanoid(8) }, ...b.items.slice(i + 1)] })} disabled={b.items.length >= 30} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5 disabled:opacity-30" aria-label="Duplikat produk"><Copy className="size-4" /></button>
              <button type="button" onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })} className="shrink-0 rounded-lg p-1.5 text-muted hover:text-bad" aria-label="Hapus produk"><Trash2 className="size-4" /></button>
            </div>
          </div>
        );
      })}
      {b.items.length < 30 && <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ items: [...b.items, newAffiliateItem()] })}><Plus className="size-4" /> Produk</Button>}
      <p className="text-xs text-muted">Klik tiap produk tercatat di Beranda dasbor.</p>
    </>
  );
}
