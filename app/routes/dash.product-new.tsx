import { Form, redirect, useNavigation } from "react-router";
import { ArrowLeft, Boxes, CalendarClock, Crown, FileDown, GraduationCap, HeartHandshake, KeyRound, Package, Ticket, type LucideIcon } from "lucide-react";
import { cx, LinkButton, PageHeader } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { PRODUCT_DEFAULTS, PRODUCT_TYPES } from "~/lib/products";
import { createProduct } from "~/lib/products.server";
import type { ProductType } from "~/lib/schema";
import type { Route } from "./+types/dash.product-new";
import { BRAND } from "~/lib/brand";

const ICONS: Record<string, LucideIcon> = { FileDown, GraduationCap, KeyRound, Ticket, CalendarClock, Package, HeartHandshake, Boxes, Crown };

export const meta = () => [{ title: `Produk baru · ${BRAND.name}` }];

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireStore(request, context.cloudflare.env);
  return null;
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const type = String((await request.formData()).get("type")) as ProductType;
  if (!Object.hasOwn(PRODUCT_DEFAULTS, type)) throw new Response("Bad type", { status: 400 });
  const id = await createProduct(getDb(env), store, type);
  return redirect(`/dasbor/produk/${id}?baru=1`);
}

export default function NewProduct({ loaderData }: Route.ComponentProps) {
  const nav = useNavigation();
  const pending = nav.formData?.get("type");
  return (
    <div className="animate-rise">
      <LinkButton to="/dasbor/produk" variant="ghost" size="sm" className="-ml-3 mb-3"><ArrowLeft className="size-4" /> Produk</LinkButton>
      <PageHeader title="Mau jual apa hari ini?" desc="Pilih jenisnya. Detailnya bisa diatur di langkah berikutnya." />
      <Form method="post" className="grid gap-3 sm:grid-cols-2">
        {PRODUCT_TYPES.map((t) => {
          const Icon = ICONS[t.icon];
          return (
            <button
              key={t.type}
              name="type"
              value={t.type}
              className={cx(
                "group flex items-start gap-4 rounded-2xl border border-line bg-card p-5 text-left transition hover:-translate-y-0.5 hover:border-ink hover:shadow-lg",
                pending === t.type && "border-ink opacity-70",
              )}
            >
              <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand transition group-hover:bg-brand group-hover:text-white">
                <Icon className="size-6" />
              </div>
              <div>
                <p className="flex items-center gap-2 font-bold">{t.label}</p>
                <p className="mt-1 text-sm text-muted">{t.desc}</p>
              </div>
            </button>
          );
        })}
      </Form>
    </div>
  );
}
