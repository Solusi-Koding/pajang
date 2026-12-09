import { typeLabel } from "./products";
import type { ProductType } from "./schema";

export type CategoryView = { id: string; name: string; slug: string };

export type CatalogSort = "featured" | "newest" | "popular" | "price_asc" | "price_desc";

export const CATALOG_SORTS: { value: CatalogSort; label: string }[] = [
  { value: "featured", label: "Unggulan" },
  { value: "newest", label: "Terbaru" },
  { value: "popular", label: "Terlaris" },
  { value: "price_asc", label: "Termurah" },
  { value: "price_desc", label: "Termahal" },
];

export type Searchable = {
  id: string;
  type: ProductType;
  title: string;
  tagline: string;
  price: number;
  categoryIds?: string[];
  featured?: boolean;
  createdAt?: number;
  sold?: number;
  description?: string;
};

export type CatalogFilter = { q?: string; categoryId?: string; type?: ProductType; sort?: CatalogSort };

function normalize(v: string) {
  return v
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeQuery(q: string) {
  return normalize(q).slice(0, 60);
}

/** Every word of the query must appear somewhere in the product's text (prefix match per word). */
export function matchesQuery<P extends Searchable>(p: P, words: string[], categories: CategoryView[]) {
  if (!words.length) return true;
  const cats = (p.categoryIds ?? []).map((id) => categories.find((c) => c.id === id)?.name ?? "");
  const hay = normalize([p.title, p.tagline, typeLabel(p.type), ...cats, p.description ?? ""].join(" "));
  const tokens = hay.split(" ");
  const compact = hay.replace(/ /g, "");
  return words.every((w) => tokens.some((t) => t.startsWith(w)) || compact.includes(w));
}

function score<P extends Searchable>(p: P, words: string[]) {
  const title = normalize(p.title);
  return words.reduce((s, w) => s + (title.startsWith(w) ? 3 : title.includes(w) ? 2 : 0), 0);
}

export function sortCatalog<P extends Searchable>(list: P[], sort: CatalogSort = "featured") {
  const newest = (a: P, b: P) => (b.createdAt ?? 0) - (a.createdAt ?? 0);
  const by: Record<CatalogSort, (a: P, b: P) => number> = {
    featured: (a, b) => Number(b.featured ?? false) - Number(a.featured ?? false) || newest(a, b),
    newest,
    popular: (a, b) => (b.sold ?? 0) - (a.sold ?? 0) || newest(a, b),
    price_asc: (a, b) => a.price - b.price || newest(a, b),
    price_desc: (a, b) => b.price - a.price || newest(a, b),
  };
  return [...list].sort(by[sort]);
}

export function filterCatalog<P extends Searchable>(list: P[], f: CatalogFilter, categories: CategoryView[] = []) {
  const words = normalizeQuery(f.q ?? "").split(" ").filter(Boolean);
  const hits = list.filter(
    (p) => (!f.categoryId || (p.categoryIds ?? []).includes(f.categoryId)) && (!f.type || p.type === f.type) && matchesQuery(p, words, categories),
  );
  const sorted = sortCatalog(hits, f.sort);
  // While searching, the best title matches go first unless the buyer picked an explicit order.
  if (words.length && (!f.sort || f.sort === "featured")) return sorted.map((p, i) => ({ p, i, s: score(p, words) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.p);
  return sorted;
}
