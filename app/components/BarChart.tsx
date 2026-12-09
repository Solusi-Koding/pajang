import { useState } from "react";
import { formatDate, rupiah, shortRupiah } from "~/lib/format";

type Point = { day: string; revenue: number; views: number; orders: number; clicks?: number };

export function BarChart({ data }: { data: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.revenue));
  const ticks = [max, max / 2].map((v) => Math.round(v));
  const active = hover !== null ? data[hover] : null;

  return (
    <div>
      <div className="mb-3 h-10 text-sm">
        {active ? (
          <div className="animate-pop">
            <p className="font-bold">{rupiah(active.revenue)}</p>
            <p className="text-xs text-muted">
              {formatDate(active.day + "T12:00:00+07:00", { weekday: "long", day: "numeric", month: "long" })} · {active.orders} order · {active.views} kunjungan · {active.clicks ?? 0} klik
            </p>
          </div>
        ) : (
          <p className="pt-2 text-xs text-muted">Arahkan kursor ke batang untuk detail harian</p>
        )}
      </div>
      <div className="relative h-44">
        {ticks.map((t, i) => (
          <div key={i} className="absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${i * 50}%` }}>
            <span className="absolute -top-2.5 right-0 bg-card pl-1 text-[10px] text-muted">{shortRupiah(t)}</span>
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 border-t border-line" />
        <div className="absolute inset-0 flex items-end gap-[3px] pr-12" onMouseLeave={() => setHover(null)}>
          {data.map((d, i) => (
            <button
              type="button"
              key={d.day}
              aria-label={`${d.day}: ${rupiah(d.revenue)}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onClick={() => setHover(hover === i ? null : i)}
              className="group flex h-full flex-1 items-end"
            >
              <span
                className={`block w-full rounded-t-[4px] transition-all ${hover === i ? "bg-brand" : d.revenue > 0 ? "bg-ink" : "bg-line"}`}
                style={{ height: `${Math.max(d.revenue > 0 ? 4 : 2, (d.revenue / max) * 100)}%` }}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex justify-between pr-12 text-[10px] text-muted">
        <span>{formatDate(data[0].day + "T12:00:00+07:00", { day: "numeric", month: "short" })}</span>
        <span>Hari ini</span>
      </div>
    </div>
  );
}
