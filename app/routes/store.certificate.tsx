import { count, eq } from "drizzle-orm";
import { redirect } from "react-router";
import { Printer } from "lucide-react";
import { StoreFonts } from "~/components/store/StorePage";
import { getDb } from "~/lib/db.server";
import { formatDate } from "~/lib/format";
import { lessonProgress, lessons, orders, products } from "~/lib/schema";
import { requireStorefront, toStoreView } from "~/lib/storefront.server";
import { themeVars } from "~/lib/themes";
import type { Route } from "./+types/store.certificate";

export const meta = ({ data }: Route.MetaArgs) => [{ title: data ? `Sertifikat · ${data.course}` : "Sertifikat" }, { name: "robots", content: "noindex" }];

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const store = await requireStorefront(request, env);
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: eq(orders.id, params.id) });
  if (!order || order.storeId !== store.id) throw new Response("Pesanan tidak ditemukan", { status: 404 });
  if (order.status !== "paid") throw redirect(`/o/${order.id}`);
  const product = await db.query.products.findFirst({ where: eq(products.id, order.productId) });
  if (!product || product.type !== "course" || product.settings.certificate === false) throw redirect(`/o/${order.id}`);
  const [[{ total }], done] = await Promise.all([
    db.select({ total: count() }).from(lessons).where(eq(lessons.productId, product.id)),
    db.select({ doneAt: lessonProgress.doneAt }).from(lessonProgress).where(eq(lessonProgress.orderId, order.id)),
  ]);
  if (total === 0 || done.length < total) throw new Response("Selesaikan semua materi dulu untuk membuka sertifikat.", { status: 403 });
  const finished = Math.max(...done.map((d) => d.doneAt.getTime()));
  return {
    theme: toStoreView(store).theme,
    storeName: store.name,
    name: order.buyerName,
    course: product.title,
    lessons: total,
    date: formatDate(finished, { day: "numeric", month: "long", year: "numeric" }),
    number: `${order.code}-${new Date(finished).getUTCFullYear()}`,
  };
}

export default function Certificate({ loaderData: c }: Route.ComponentProps) {
  return (
    <div className="store-root min-h-dvh px-3 py-8 sm:px-4 print:bg-white print:p-0 print:py-0" style={themeVars(c.theme)}>
      <StoreFonts theme={c.theme} />
      <style>{"@page { size: A4 landscape; margin: 0 } @media print { .no-print { display: none } }"}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[1000px] justify-end px-4">
        <button type="button" onClick={() => window.print()} className="s-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold">
          <Printer className="size-4" /> Cetak / simpan PDF
        </button>
      </div>
      <div className="mx-auto aspect-[297/210] w-full max-w-[1000px] bg-white p-[3%] text-[#1f1b16] shadow-xl print:max-w-none print:shadow-none">
        <div className="relative flex h-full flex-col items-center justify-center border-[3px] p-[5%] text-center" style={{ borderColor: "var(--s-accent)" }}>
          <div className="pointer-events-none absolute inset-2 border" style={{ borderColor: "color-mix(in srgb, var(--s-accent) 40%, transparent)" }} />
          <p className="text-[clamp(10px,1.4vw,14px)] font-bold tracking-[.35em] uppercase" style={{ color: "var(--s-accent)" }}>Sertifikat kelulusan</p>
          <p className="mt-[3%] text-[clamp(11px,1.5vw,15px)] text-[#6b6358]">Diberikan kepada</p>
          <p className="mt-[1.5%] font-[family-name:var(--s-heading)] text-[clamp(26px,5vw,54px)] leading-tight font-semibold">{c.name}</p>
          <div className="mt-[2%] h-px w-1/3" style={{ background: "var(--s-accent)" }} />
          <p className="mt-[2.5%] max-w-[70%] text-[clamp(11px,1.6vw,16px)] leading-relaxed text-[#3f3a33]">
            atas keberhasilannya menyelesaikan seluruh {c.lessons} materi kelas
          </p>
          <p className="mt-[1%] text-[clamp(16px,2.6vw,28px)] font-semibold">{c.course}</p>
          <div className="mt-[6%] grid w-full max-w-[80%] grid-cols-2 gap-8 text-[clamp(10px,1.3vw,13px)]">
            <div>
              <p className="font-semibold">{c.date}</p>
              <div className="mx-auto mt-1 h-px w-3/4 bg-[#d6cfc3]" />
              <p className="mt-1 text-[#6b6358]">Tanggal lulus</p>
            </div>
            <div>
              <p className="font-semibold">{c.storeName}</p>
              <div className="mx-auto mt-1 h-px w-3/4 bg-[#d6cfc3]" />
              <p className="mt-1 text-[#6b6358]">Penyelenggara</p>
            </div>
          </div>
          <p className="absolute bottom-[4%] text-[clamp(8px,1vw,11px)] tracking-wider text-[#9a8f80]">No. {c.number}</p>
        </div>
      </div>
    </div>
  );
}
