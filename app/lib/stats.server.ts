import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "./db.server";
import { jakartaDay } from "./format";
import { dailyStats, linkClicks, orders } from "./schema";

export function isBot(request: Request) {
  const ua = request.headers.get("user-agent") ?? "";
  if (/bot|crawl|spider|preview|facebookexternalhit|whatsapp/i.test(ua)) return true;
  return request.headers.get("purpose") === "prefetch" || Boolean(request.headers.get("sec-purpose")?.includes("prefetch"));
}

export function trackClick(env: Env, ctx: ExecutionContext, request: Request, storeId: string, target: string) {
  if (isBot(request)) return;
  ctx.waitUntil(
    getDb(env)
      .insert(linkClicks)
      .values({ storeId, day: jakartaDay(), target, clicks: 1 })
      .onConflictDoUpdate({
        target: [linkClicks.storeId, linkClicks.day, linkClicks.target],
        set: { clicks: sql`${linkClicks.clicks} + 1` },
      })
      .run()
      .catch((e) => console.error("[clicks]", e)),
  );
}

export function trackView(env: Env, ctx: ExecutionContext, request: Request, storeId: string, productId = "") {
  if (isBot(request)) return;
  ctx.waitUntil(
    getDb(env)
      .insert(dailyStats)
      .values({ storeId, day: jakartaDay(), productId, views: 1 })
      .onConflictDoUpdate({
        target: [dailyStats.storeId, dailyStats.day, dailyStats.productId],
        set: { views: sql`${dailyStats.views} + 1` },
      })
      .run()
      .catch((e) => console.error("[stats]", e)),
  );
}

export async function storeAnalytics(env: Env, storeId: string, days: number) {
  const db = getDb(env);
  const since = new Date(Date.now() - (days - 1) * 86400_000);
  const sinceDay = jakartaDay(since);
  const [views, sales, clicks] = await Promise.all([
    db
      .select({ day: dailyStats.day, productId: dailyStats.productId, views: dailyStats.views })
      .from(dailyStats)
      .where(and(eq(dailyStats.storeId, storeId), gte(dailyStats.day, sinceDay))),
    db
      .select({
        day: sql<string>`strftime('%Y-%m-%d', ${orders.paidAt} / 1000 + 7 * 3600, 'unixepoch')`,
        productId: orders.productId,
        revenue: sql<number>`sum(${orders.total})`,
        count: sql<number>`count(*)`,
      })
      .from(orders)
      .where(and(eq(orders.storeId, storeId), eq(orders.status, "paid"), gte(orders.paidAt, new Date(sinceDay + "T00:00:00+07:00"))))
      .groupBy(sql`1`, orders.productId),
    db
      .select({ day: linkClicks.day, target: linkClicks.target, clicks: linkClicks.clicks })
      .from(linkClicks)
      .where(and(eq(linkClicks.storeId, storeId), gte(linkClicks.day, sinceDay))),
  ]);

  const series = Array.from({ length: days }, (_, i) => {
    const day = jakartaDay(new Date(since.getTime() + i * 86400_000));
    return { day, views: 0, revenue: 0, orders: 0, clicks: 0 };
  });
  const byDay = new Map(series.map((s) => [s.day, s]));
  const perProduct = new Map<string, { views: number; revenue: number; orders: number }>();
  const prod = (id: string) => {
    if (!perProduct.has(id)) perProduct.set(id, { views: 0, revenue: 0, orders: 0 });
    return perProduct.get(id)!;
  };
  for (const v of views) {
    const s = byDay.get(v.day);
    if (v.productId === "") {
      if (s) s.views += v.views;
    } else prod(v.productId).views += v.views;
  }
  for (const r of sales) {
    const s = byDay.get(r.day);
    if (s) {
      s.revenue += Number(r.revenue);
      s.orders += Number(r.count);
    }
    const p = prod(r.productId);
    p.revenue += Number(r.revenue);
    p.orders += Number(r.count);
  }
  const perTarget: Record<string, number> = {};
  for (const c of clicks) {
    const s = byDay.get(c.day);
    if (s) s.clicks += c.clicks;
    perTarget[c.target] = (perTarget[c.target] ?? 0) + c.clicks;
  }
  return { series, perProduct: Object.fromEntries(perProduct), perTarget };
}
