import { useSearchParams, Link } from "react-router";
import { Card, CardHeader, cx, PageHeader } from "~/components/ui";
import { requireStore } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { searchInsights } from "~/lib/catalog.server";
import type { Route } from "./+types/dash.stats";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Statistik · ${BRAND.name}` }];

const RANGES = [7, 30, 90];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const days = RANGES.includes(Number(new URL(request.url).searchParams.get("hari"))) ? Number(new URL(request.url).searchParams.get("hari")) : 30;
  return { search: await searchInsights(getDb(env), store.id, days), days };
}

export default function Stats({ loaderData }: Route.ComponentProps) {
  const { days } = loaderData;
  const [params] = useSearchParams();
  return (
    <div className="animate-rise space-y-6">
      <PageHeader
        title="Statistik"
        desc="Kata kunci yang dicari pembeli di katalog tokomu."
        action={
          <div className="flex gap-1 rounded-xl bg-card p-1 ring-1 ring-line">
            {RANGES.map((r) => {
              const p = new URLSearchParams(params);
              p.set("hari", String(r));
              return (
                <Link key={r} to={`?${p}`} replace className={cx("rounded-lg px-3 py-1.5 text-sm font-semibold", days === r ? "bg-ink text-white" : "text-muted hover:text-ink")}>{r} hari</Link>
              );
            })}
          </div>
        }
      />
      <SearchInsights search={loaderData.search} days={days} />
    </div>
  );
}

function SearchInsights({ search, days }: { search: Route.ComponentProps["loaderData"]["search"]; days: number }) {
  const list = (rows: { query: string; searches: number; results: number }[], empty: string, zero?: boolean) =>
    rows.length === 0 ? (
      <p className="px-5 py-4 text-sm text-muted">{empty}</p>
    ) : (
      <ul className="divide-y divide-line">
        {rows.slice(0, 10).map((r) => (
          <li key={r.query} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
            <span className="min-w-0 truncate font-semibold">{r.query}</span>
            <span className="shrink-0 text-xs text-muted tabular-nums">{r.searches}× {zero ? "" : `· ${r.results} hasil`}</span>
          </li>
        ))}
      </ul>
    );
  return (
    <Card>
      <CardHeader title="Yang dicari pembeli" desc={`${search.total_searches} pencarian di katalog tokomu, ${days} hari terakhir`} />
      <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
        <div className="min-w-0">
          <p className="px-5 pt-4 text-xs font-bold tracking-wide text-muted uppercase">Paling sering dicari</p>
          {list(search.top, "Belum ada pencarian. Pasang blok Katalog dengan kotak pencarian di halaman tokomu.")}
        </div>
        <div className="min-w-0">
          <p className="px-5 pt-4 text-xs font-bold tracking-wide text-muted uppercase">Dicari tapi tidak ada hasilnya</p>
          {list(search.no_results, "Semua pencarian menemukan produk.", true)}
          {search.no_results.length > 0 && <p className="border-t border-line px-5 py-3 text-xs text-muted">Ini ide produk baru, atau tanda judul dan tagline produkmu perlu memuat kata yang dipakai pembeli.</p>}
        </div>
      </div>
    </Card>
  );
}
