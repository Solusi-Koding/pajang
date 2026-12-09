import type { MetaDescriptor } from "react-router";
import { socialUrl, type Block } from "./blocks";
import { BRAND } from "./brand";
import type { ProductType } from "./schema";

export function truncateDesc(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:!?-]+$/, "") + "…";
}

export type BuildMetaInput = {
  title: string;
  description?: string;
  canonical?: string;
  noindex?: boolean;
  ogType?: "website" | "profile" | "product" | "article";
  siteName?: string;
  image?: string;
  imageAlt?: string;
  imageSize?: { width: number; height: number };
  extra?: MetaDescriptor[];
};

export function buildMeta(opts: BuildMetaInput): MetaDescriptor[] {
  const desc = opts.description ? truncateDesc(opts.description, 160) : undefined;
  const siteName = opts.siteName ?? BRAND.name;
  const ogType = opts.ogType ?? "website";
  const out: MetaDescriptor[] = [{ title: opts.title }];

  if (desc) out.push({ name: "description", content: desc });

  out.push({
    name: "robots",
    content: opts.noindex
      ? "noindex, nofollow"
      : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
  });

  if (opts.canonical && !opts.noindex) {
    out.push({ tagName: "link", rel: "canonical", href: opts.canonical });
  }

  out.push(
    { property: "og:type", content: ogType },
    { property: "og:locale", content: "id_ID" },
    { property: "og:site_name", content: siteName },
    { property: "og:title", content: opts.title },
  );
  if (desc) out.push({ property: "og:description", content: desc });
  if (opts.canonical) out.push({ property: "og:url", content: opts.canonical });

  if (opts.image) {
    out.push({ property: "og:image", content: opts.image });
    if (opts.imageAlt) out.push({ property: "og:image:alt", content: opts.imageAlt });
    if (opts.imageSize) {
      out.push(
        { property: "og:image:width", content: String(opts.imageSize.width) },
        { property: "og:image:height", content: String(opts.imageSize.height) },
      );
    }
  }

  out.push(
    { name: "twitter:card", content: opts.image ? "summary_large_image" : "summary" },
    { name: "twitter:title", content: opts.title },
  );
  if (desc) out.push({ name: "twitter:description", content: desc });
  if (opts.image) {
    out.push({ name: "twitter:image", content: opts.image });
    if (opts.imageAlt) out.push({ name: "twitter:image:alt", content: opts.imageAlt });
  }

  if (opts.extra?.length) out.push(...opts.extra);
  return out;
}

export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function storeJsonLd(input: {
  origin: string;
  store: {
    name: string;
    bio: string;
    avatarKey: string | null;
    socials: Record<string, string>;
    blocks: Block[];
  };
  products: {
    slug: string;
    title: string;
    tagline: string;
    price: number;
    coverKey: string | null;
    type: ProductType;
  }[];
}) {
  const { origin, store, products } = input;
  const sameAs = Object.entries(store.socials)
    .filter(([k, v]) => Boolean(v) && k !== "email" && k !== "whatsapp")
    .map(([k, v]) => socialUrl(k, v))
    .filter((u) => u.startsWith("https://") || u.startsWith("http://"));

  const profileId = `${origin}/#store`;
  const graph: Record<string, unknown>[] = [
    {
      "@type": "ProfilePage",
      "@id": `${origin}/#webpage`,
      url: origin,
      name: store.name,
      inLanguage: "id-ID",
      mainEntity: {
        "@type": "Organization",
        "@id": profileId,
        name: store.name,
        url: origin,
        ...(store.bio ? { description: truncateDesc(store.bio, 260) } : {}),
        ...(store.avatarKey ? { image: `${origin}/media/${store.avatarKey}` } : {}),
        ...(sameAs.length ? { sameAs } : {}),
      },
    },
  ];

  if (products.length > 0) {
    graph.push({
      "@type": "ItemList",
      itemListElement: products.map((p, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `${origin}/p/${p.slug}`,
        name: p.title,
      })),
    });
  }

  const faqEntities = store.blocks
    .filter((b): b is Extract<Block, { type: "faq" }> => b.type === "faq" && !b.hidden)
    .flatMap((b) => b.items)
    .filter((it) => it.q.trim() && it.a.trim())
    .map((it) => ({
      "@type": "Question",
      name: it.q.trim(),
      acceptedAnswer: { "@type": "Answer", text: it.a.trim() },
    }));

  if (faqEntities.length > 0) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: faqEntities,
    });
  }

  return { "@context": "https://schema.org", "@graph": graph };
}

export function productJsonLd(input: {
  origin: string;
  canonicalUrl: string;
  storeName: string;
  storeAvatarKey: string | null;
  product: {
    title: string;
    slug: string;
    tagline: string;
    description: string;
    type: ProductType;
    coverKey: string | null;
    eventAt?: string;
    eventEndAt?: string;
    location?: string;
  };
  price: number;
  saleEndsAt: string | null;
  soldOut: boolean;
  rating: { avg: number; count: number };
  reviews: { name: string; rating: number; body: string; createdAt: number }[];
}) {
  const { origin, canonicalUrl, storeName, storeAvatarKey, product: p, price, saleEndsAt, soldOut, rating, reviews } = input;
  const image = p.coverKey
    ? `${origin}/media/${p.coverKey}`
    : storeAvatarKey
      ? `${origin}/media/${storeAvatarKey}`
      : undefined;
  const desc = truncateDesc(p.tagline || p.description || `${p.title} oleh ${storeName}`, 300);

  const offer = {
    "@type": "Offer",
    url: canonicalUrl,
    price: String(price),
    priceCurrency: "IDR",
    availability: soldOut ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
    ...(saleEndsAt ? { priceValidUntil: `${saleEndsAt}:00+07:00` } : {}),
    seller: {
      "@type": "Organization",
      name: storeName,
      url: origin,
    },
  };

  const ratingBlock =
    rating.count > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(rating.avg.toFixed(1)),
            reviewCount: rating.count,
            bestRating: 5,
            worstRating: 1,
          },
          ...(reviews.length > 0
            ? {
                review: reviews.slice(0, 10).map((r) => ({
                  "@type": "Review",
                  author: { "@type": "Person", name: r.name },
                  datePublished: new Date(r.createdAt).toISOString().slice(0, 10),
                  reviewRating: {
                    "@type": "Rating",
                    ratingValue: r.rating,
                    bestRating: 5,
                    worstRating: 1,
                  },
                  ...(r.body ? { reviewBody: r.body.slice(0, 500) } : {}),
                })),
              }
            : {}),
        }
      : {};

  let mainEntity: Record<string, unknown>;

  if (p.type === "event" && p.eventAt) {
    const loc = p.location?.trim();
    const isOnline = !loc || /zoom|meet|online|webinar|google|youtube|discord/i.test(loc);
    mainEntity = {
      "@type": "Event",
      name: p.title,
      description: desc,
      url: canonicalUrl,
      startDate: `${p.eventAt}:00+07:00`,
      ...(p.eventEndAt ? { endDate: `${p.eventEndAt}:00+07:00` } : {}),
      eventAttendanceMode: isOnline
        ? "https://schema.org/OnlineEventAttendanceMode"
        : "https://schema.org/OfflineEventAttendanceMode",
      eventStatus: "https://schema.org/EventScheduled",
      location: isOnline
        ? { "@type": "VirtualLocation", url: canonicalUrl, ...(loc ? { name: loc } : {}) }
        : { "@type": "Place", name: loc },
      ...(image ? { image: [image] } : {}),
      organizer: { "@type": "Organization", name: storeName, url: origin },
      offers: offer,
    };
  } else if (p.type === "course") {
    mainEntity = {
      "@type": "Course",
      name: p.title,
      description: desc,
      url: canonicalUrl,
      inLanguage: "id-ID",
      ...(image ? { image: [image] } : {}),
      provider: { "@type": "Organization", name: storeName, sameAs: origin },
      offers: { ...offer, category: "Paid" },
      ...ratingBlock,
    };
  } else {
    mainEntity = {
      "@type": "Product",
      name: p.title,
      description: desc,
      url: canonicalUrl,
      ...(image ? { image: [image] } : {}),
      brand: { "@type": "Brand", name: storeName },
      offers: offer,
      ...ratingBlock,
    };
  }

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: storeName, item: origin },
          { "@type": "ListItem", position: 2, name: p.title, item: canonicalUrl },
        ],
      },
      mainEntity,
    ],
  };
}
