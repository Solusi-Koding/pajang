import { useEffect } from "react";
import { redirect } from "react-router";
import { StorePage } from "~/components/store/StorePage";
import { hasOwner } from "~/lib/auth.server";
import { appUrl } from "~/lib/host.server";
import { buildMeta, safeJsonLd, storeJsonLd } from "~/lib/seo";
import { getStorefront, storefrontData } from "~/lib/storefront.server";
import { trackView } from "~/lib/stats.server";
import type { Route } from "./+types/home";

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env, ctx } = context.cloudflare;
  const store = await getStorefront(env);
  if (!store) throw redirect((await hasOwner(env)) ? "/dasbor" : "/daftar");
  trackView(env, ctx, request, store.id);
  return {
    ...(await storefrontData(env, store)),
    origin: appUrl(env),
  };
}

export function meta({ data }: Route.MetaArgs) {
  if (!data) return [];
  const s = data.store;
  return buildMeta({
    title: s.name,
    description: s.bio || `Beli produk digital, kelas, dan layanan dari ${s.name} langsung via QRIS.`,
    canonical: data.origin,
    ogType: "profile",
    siteName: s.name,
    image: s.theme.coverKey ? `${data.origin}/media/${s.theme.coverKey}` : s.avatarKey ? `${data.origin}/media/${s.avatarKey}` : `${data.origin}/og.png`,
    imageAlt: s.name,
    imageSize: !s.theme.coverKey && !s.avatarKey ? { width: 1200, height: 630 } : undefined,
  });
}

export default function Home({ loaderData }: Route.ComponentProps) {
  useEffect(() => {
    const promo = new URLSearchParams(location.search).get("promo");
    if (!promo) return;
    try {
      sessionStorage.setItem("pj_promo", promo.toUpperCase().slice(0, 30));
    } catch {}
  }, []);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(storeJsonLd({ origin: loaderData.origin, store: loaderData.store, products: Object.values(loaderData.products) })),
        }}
      />
      <StorePage store={loaderData.store} products={loaderData.products} categories={loaderData.categories} branding={loaderData.branding} />
    </>
  );
}
