import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { money } from "../lib/api";
import { Glyph, Open } from "./pictures";

export type Day = { day: string; captured: number; refunded: number; payments: number; failed: number };

const label = (day: string) =>
  new Date(day + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Round an axis limit up to 1, 2, 2.5 or 5 times a power of ten. */
function ceiling(value: number) {
  if (value <= 0) return 100;
  const power = 10 ** Math.floor(Math.log10(value));
  return power * ([1, 2, 2.5, 5, 10].find((n) => n * power >= value) ?? 10);
}

const GHOST = [3, 5, 4, 7, 6, 9, 5, 8, 11, 7, 10, 13, 9, 12, 15, 11, 14, 17, 13, 16];
/** Pale columns where the chart will be, so an empty workspace shows what is coming. */
export const GhostChart = () => (
  <svg className="ghost" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
    {GHOST.map((h, i) => (
      <rect key={i} x={i * 20 + 3} y={120 - h * 6} width="14" height={h * 6} rx="4" />
    ))}
  </svg>
);

/** A column whose far end is rounded and whose near end sits flat on the baseline. */
function column(x: number, from: number, to: number, w: number) {
  const r = Math.min(4, w / 2, Math.abs(to - from));
  const turn = to < from ? r : -r;
  return `M${x} ${from}V${to + turn}Q${x} ${to} ${x + r} ${to}H${x + w - r}Q${x + w} ${to} ${x + w} ${to + turn}V${from}Z`;
}

/** Money in rises above the line and money out hangs below it, one column a day on one scale. */
export function Trend({ days, currency, onPick }: { days: Day[]; currency: string; onPick?: (day: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [at, setAt] = useState<number | null>(null);
  // Measured before the first paint, so a narrow screen never shows the wide drawing.
  useLayoutEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const fit = (space: number) => setWidth(Math.max(260, space));
    fit(box.current.clientWidth);
    const watch = new ResizeObserver(([entry]) => fit(entry.contentRect.width));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  const height = 280;
  const pad = { top: 28, right: 4, bottom: 30, left: 4 };
  const most = Math.max(...days.map((d) => d.captured));
  const least = Math.max(...days.map((d) => d.refunded));
  const up = ceiling(most);
  const down = least ? Math.max(least * 1.15, up * 0.08) : 0;
  const scale = (height - pad.top - pad.bottom) / (up + down);
  const zero = pad.top + up * scale;
  const step = (width - pad.left - pad.right) / days.length;
  const w = Math.min(26, Math.max(3, step * 0.62));
  const x = (i: number) => pad.left + step * i + (step - w) / 2;
  const short = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const best = days.findIndex((d) => d.captured === most);
  const ticks = [...new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])];
  const picked = at === null ? null : days[at];
  const edge = (i: number) => Math.min(width - 24, Math.max(24, x(i) + w / 2));

  function point(e: PointerEvent<SVGSVGElement>) {
    const left = e.currentTarget.getBoundingClientRect().left;
    setAt(Math.min(days.length - 1, Math.max(0, Math.floor((e.clientX - left - pad.left) / step))));
  }
  function move(e: KeyboardEvent) {
    if (e.key === "Enter" && picked?.payments) onPick?.(picked.day);
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    setAt((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length) + by)));
  }

  return (
    <figure className="trend">
      <div ref={box} className="plot">
        <svg
          width={width}
          height={height}
          tabIndex={0}
          role="img"
          aria-label={`Money received and refunded per day in ${currency}. Use the left and right arrow keys to read each day${onPick ? ", and Enter to open it" : ""}.`}
          onPointerMove={point}
          onPointerLeave={() => setAt(null)}
          onKeyDown={move}
          onClick={() => picked?.payments && onPick?.(picked.day)}
          style={{ cursor: onPick && picked?.payments ? "pointer" : undefined }}
          onBlur={() => setAt(null)}
        >
          <line className="grid" x1={0} x2={width} y1={pad.top} y2={pad.top} />
          {/* The tallest column names itself, so the top line stays quiet beside it. */}
          {(at !== null || edge(best) > 110) && (
            <text x={0} y={pad.top - 8}>
              {short.format(up / 100)}
            </text>
          )}
          {days.map((d, i) => (
            <g key={d.day} className={at !== null && at !== i ? "dim" : undefined}>
              {d.captured > 0 && <path className="bar one" d={column(x(i), zero - 1, zero - Math.max(3, d.captured * scale), w)} />}
              {d.refunded > 0 && <path className="bar two" d={column(x(i), zero + 1, zero + Math.max(3, d.refunded * scale), w)} />}
            </g>
          ))}
          <line className="grid" x1={0} x2={width} y1={zero} y2={zero} />
          {most > 0 && at === null && (
            <text className="peak" x={edge(best)} y={zero - most * scale - 8} textAnchor="middle">
              {short.format(most / 100)}
            </text>
          )}
          {ticks.map((i) => (
            <text key={i} x={i === 0 ? 0 : i === days.length - 1 ? width : x(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>
              {label(days[i].day)}
            </text>
          ))}
        </svg>
        {at !== null && picked && (
          // Beside the column, on whichever side has room, so it never covers what it explains.
          <div className="tip" role="status" style={{ left: x(at) + w + 202 < width ? x(at) + w + 12 : Math.max(0, x(at) - 202) }}>
            <strong>{label(picked.day)}</strong>
            <span className="one">{money(picked.captured, currency)} in</span>
            <span className="two">{money(picked.refunded, currency)} out</span>
            <span>
              {picked.payments} {picked.payments === 1 ? "payment" : "payments"}, {picked.failed} failed
            </span>
          </div>
        )}
      </div>
      <div className="row apart">
        <div className="legend">
          <span className="one">In</span>
          <span className="two">Out</span>
        </div>
        <details className="numbers">
          <summary>Table</summary>
          <div className="table scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col" className="end">
                    Received
                  </th>
                  <th scope="col" className="end">
                    Refunded
                  </th>
                  <th scope="col" className="end">
                    Payments
                  </th>
                </tr>
              </thead>
              <tbody>
                {days
                  .filter((d) => d.payments)
                  .map((d) => (
                    <tr key={d.day}>
                      <td>{label(d.day)}</td>
                      <td className="end">{money(d.captured, currency)}</td>
                      <td className="end">{money(d.refunded, currency)}</td>
                      <td className="end">{d.payments}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </figure>
  );
}

/** Ranked amounts. Every bar carries its picture, name and value, so one color is enough. */
export function Bars({ rows }: { rows: { name: string; value: number; text: string; icon: LucideIcon; tone?: string; to?: string }[] }) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.name}>
          <Glyph icon={r.icon} tone={r.tone} size={46} />
          <span>{r.to ? <Open to={r.to}>{r.name}</Open> : r.name}</span>
          <strong>{r.text}</strong>
          <i style={{ width: `${Math.max(2, (r.value / most) * 100)}%` }} />
        </li>
      ))}
    </ul>
  );
}

/** One value for each day. A day with something in it opens that day. */
export function DayBars({ days, name, tone = "one" }: { days: { day: string; value: number; text: string; to?: string }[]; name: string; tone?: string }) {
  const most = Math.max(0, ...days.map((d) => d.value));
  const peak = days.findIndex((d) => d.value === most);
  const ticks = [days[0], days[Math.floor((days.length - 1) / 2)], days[days.length - 1]];
  if (!most) return <GhostChart />;
  return (
    <figure className={`day-bars ${tone}`} aria-label={`${name} for each day`}>
      <div>
        {days.map((d, i) => {
          const bar = (
            <>
              <i style={{ height: `${d.value > 0 ? Math.max(3, (d.value / most) * 100) : 0}%` }} />
              <span className={i > days.length / 2 ? "left" : undefined}>
                <strong>{d.text}</strong>
                {label(d.day)}
              </span>
            </>
          );
          return d.to && d.value > 0 ? (
            <Link key={d.day} to={d.to} className={i === peak ? "peak" : undefined}>
              {bar}
            </Link>
          ) : (
            <div key={d.day}>{bar}</div>
          );
        })}
      </div>
      <figcaption>
        {ticks.map((d) => (
          <small key={d.day}>{label(d.day)}</small>
        ))}
      </figcaption>
    </figure>
  );
}
