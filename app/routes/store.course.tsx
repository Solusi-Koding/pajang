import { and, asc, eq } from "drizzle-orm";
import { Form, Link, redirect } from "react-router";
import { ArrowLeft, ArrowRight, Award, Check, CheckCircle2, Circle, PlayCircle } from "lucide-react";
import { StoreFonts } from "~/components/store/StorePage";
import { cx } from "~/components/ui";
import { youtubeEmbed } from "~/lib/blocks";
import { getDb } from "~/lib/db.server";
import { lessonProgress, lessons, orders, products } from "~/lib/schema";
import { requireStorefront, toStoreView } from "~/lib/storefront.server";
import { themeVars } from "~/lib/themes";
import type { Route } from "./+types/store.course";

export const meta = ({ data }: Route.MetaArgs) => [{ title: data ? `${data.current.title} · ${data.title}` : "Kelas" }, { name: "robots", content: "noindex" }];

async function load(request: Request, env: Env, orderId: string) {
  const store = await requireStorefront(request, env);
  const db = getDb(env);
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order || order.storeId !== store.id) throw new Response("Pesanan tidak ditemukan", { status: 404 });
  if (order.status !== "paid") throw redirect(`/o/${order.id}`);
  const product = await db.query.products.findFirst({ where: eq(products.id, order.productId) });
  if (!product || product.type !== "course") throw redirect(`/o/${order.id}`);
  return { store, order, product, db };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store, order, product, db } = await load(request, env, params.id);
  const [list, done] = await Promise.all([
    db.select().from(lessons).where(eq(lessons.productId, product.id)).orderBy(asc(lessons.position)),
    db.select({ id: lessonProgress.lessonId }).from(lessonProgress).where(eq(lessonProgress.orderId, order.id)),
  ]);
  if (list.length === 0) throw new Response("Materi kelas belum tersedia. Hubungi penjual ya.", { status: 404 });
  const doneSet = new Set(done.map((d) => d.id));
  const current = list.find((l) => l.id === params.lessonId) ?? list.find((l) => !doneSet.has(l.id)) ?? list[0];
  const idx = list.findIndex((l) => l.id === current.id);
  return {
    theme: toStoreView(store).theme,
    title: product.title,
    orderId: order.id,
    certificate: product.settings.certificate !== false,
    outline: list.map((l) => ({ id: l.id, title: l.title, section: l.section, video: Boolean(l.videoUrl), done: doneSet.has(l.id) })),
    current: { id: current.id, title: current.title, content: current.content, embed: current.videoUrl ? youtubeEmbed(current.videoUrl) : null, videoUrl: current.videoUrl, done: doneSet.has(current.id) },
    prevId: list[idx - 1]?.id ?? null,
    nextId: list[idx + 1]?.id ?? null,
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { order, product, db } = await load(request, env, params.id);
  const form = await request.formData();
  const lessonId = String(form.get("lessonId"));
  const lesson = await db.query.lessons.findFirst({ where: and(eq(lessons.id, lessonId), eq(lessons.productId, product.id)) });
  if (!lesson) return { ok: false };
  if (form.get("undo")) {
    await db.delete(lessonProgress).where(and(eq(lessonProgress.orderId, order.id), eq(lessonProgress.lessonId, lessonId)));
    return { ok: true };
  }
  await db.insert(lessonProgress).values({ orderId: order.id, lessonId }).onConflictDoNothing();
  const next = String(form.get("next") ?? "");
  return next ? redirect(`/o/${order.id}/kelas/${next}`) : { ok: true };
}

export default function Course({ loaderData }: Route.ComponentProps) {
  const { outline, current, prevId, nextId, orderId, title } = loaderData;
  const doneCount = outline.filter((l) => l.done).length;
  const pct = Math.round((doneCount / outline.length) * 100);

  return (
    <div className="store-root min-h-dvh" style={themeVars(loaderData.theme)}>
      <StoreFonts theme={loaderData.theme} />
      <div className="mx-auto grid max-w-[1200px] gap-6 px-4 py-6 lg:grid-cols-[320px_1fr] lg:px-6">
        <aside className="order-2 min-w-0 lg:order-1">
          <div className="s-card overflow-hidden lg:sticky lg:top-6">
            <div className="border-b border-[var(--s-border)] p-4">
              <Link to={`/o/${orderId}`} className="s-muted inline-flex items-center gap-1.5 text-xs font-semibold"><ArrowLeft className="size-3.5" /> Pesanan</Link>
              <p className="mt-2 leading-snug font-semibold break-words">{title}</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--s-border)" }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: "var(--s-accent)" }} />
              </div>
              <p className="s-muted mt-1.5 text-xs">{doneCount} dari {outline.length} selesai · {pct}%</p>
              {loaderData.certificate && pct === 100 && (
                <a href={`/o/${orderId}/sertifikat`} target="_blank" rel="noreferrer" className="s-btn mt-3 flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold">
                  <Award className="size-3.5" /> Unduh sertifikat
                </a>
              )}
            </div>
            <nav className="max-h-[60vh] overflow-y-auto py-2">
              {outline.map((l, i) => {
                const header = l.section && l.section !== outline[i - 1]?.section ? l.section : null;
                return (
                  <div key={l.id}>
                    {header && <p className="s-muted px-4 pt-3 pb-1 text-[11px] font-bold tracking-wide uppercase">{header}</p>}
                    <Link
                      to={`/o/${orderId}/kelas/${l.id}`}
                      className={cx("flex items-center gap-3 px-4 py-2.5 text-sm transition", l.id === current.id ? "font-semibold" : "hover:bg-black/[.03]")}
                      style={l.id === current.id ? { background: "color-mix(in srgb, var(--s-accent) 12%, transparent)" } : undefined}
                    >
                      {l.done ? <CheckCircle2 className="size-4 shrink-0" style={{ color: "var(--s-accent)" }} /> : <Circle className="s-muted size-4 shrink-0" />}
                      <span className="min-w-0 flex-1 break-words">{l.title}</span>
                      {l.video && <PlayCircle className="s-muted size-3.5 shrink-0" />}
                    </Link>
                  </div>
                );
              })}
            </nav>
          </div>
        </aside>

        <main className="order-1 min-w-0 lg:order-2">
          {current.embed ? (
            <div className="s-card overflow-hidden !p-0">
              <iframe key={current.id} src={current.embed} title={current.title} className="aspect-video w-full" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
            </div>
          ) : current.videoUrl ? (
            <a href={current.videoUrl} target="_blank" rel="noreferrer" className="s-card flex items-center gap-3 p-4 text-sm font-semibold"><PlayCircle className="size-5" /> Tonton video materi</a>
          ) : null}
          <h1 className="mt-6 text-2xl font-semibold tracking-tight break-words sm:text-3xl">{current.title}</h1>
          {current.content && (
            <div className="prose-plain mt-4 max-w-2xl text-[16px] leading-relaxed break-words whitespace-pre-line">
              {current.content.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
            </div>
          )}

          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--s-border)] pt-6">
            {prevId ? (
              <Link to={`/o/${orderId}/kelas/${prevId}`} className="s-muted inline-flex items-center gap-1.5 text-sm font-semibold"><ArrowLeft className="size-4" /> Sebelumnya</Link>
            ) : <span />}
            <Form method="post" className="flex flex-wrap gap-2">
              <input type="hidden" name="lessonId" value={current.id} />
              {current.done ? (
                <>
                  <button name="undo" value="1" className="s-muted inline-flex items-center gap-1.5 rounded-[var(--s-btn)] border border-[var(--s-border)] px-4 py-2.5 text-sm font-semibold"><Check className="size-4" /> Selesai</button>
                  {nextId && <Link to={`/o/${orderId}/kelas/${nextId}`} className="s-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold">Lanjut <ArrowRight className="size-4" /></Link>}
                </>
              ) : (
                <button name="next" value={nextId ?? ""} className="s-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold">
                  {nextId ? <>Tandai selesai & lanjut <ArrowRight className="size-4" /></> : <>Tandai selesai <Check className="size-4" /></>}
                </button>
              )}
            </Form>
          </div>
        </main>
      </div>
    </div>
  );
}
