import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { money } from "../lib/api";

export type Day = { day: string; captured: number; refunded: number; payments: number; failed: number };

const label = (day: string) =>
  new Date(day + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Round an axis limit up to 1, 2, 2.5 or 5 times a power of ten. */
function ceiling(value: number) {
  if (value <= 0) return 100;
  const power = 10 ** Math.floor(Math.log10(value));
  return power * ([1, 2, 2.5, 5, 10].find((n) => n * power >= value) ?? 10);
}

/** Money received and refunded per day, on one axis, with a crosshair and a table view. */
export function Trend({ days, currency }: { days: Day[]; currency: string }) {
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

  const height = 240;
  const pad = { top: 16, right: 12, bottom: 26, left: 62 };
  const top = ceiling(Math.max(...days.map((d) => Math.max(d.captured, d.refunded))));
  const x = (i: number) => pad.left + (i / Math.max(1, days.length - 1)) * (width - pad.left - pad.right);
  const y = (v: number) => height - pad.bottom - (v / top) * (height - pad.top - pad.bottom);
  const line = (key: "captured" | "refunded") =>
    days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d[key]).toFixed(1)}`).join("");
  const short = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const ticks = [...new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])];
  const picked = at === null ? null : days[at];

  function point(e: PointerEvent<SVGSVGElement>) {
    const left = e.currentTarget.getBoundingClientRect().left;
    const share = (e.clientX - left - pad.left) / (width - pad.left - pad.right);
    setAt(Math.min(days.length - 1, Math.max(0, Math.round(share * (days.length - 1)))));
  }
  function step(e: KeyboardEvent) {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    setAt((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length - 1) + move)));
  }

  return (
    <figure className="trend">
      <div className="legend" aria-hidden="true">
        <span className="one">Received</span>
        <span className="two">Refunded</span>
      </div>
      <div ref={box} className="plot">
        <svg
          width={width}
          height={height}
          tabIndex={0}
          role="img"
          aria-label={`Money received and refunded per day in ${currency}. Use the left and right arrow keys to read each day.`}
          onPointerMove={point}
          onPointerLeave={() => setAt(null)}
          onKeyDown={step}
          onBlur={() => setAt(null)}
        >
          {[0, 0.5, 1].map((share) => (
            <g key={share}>
              <line className="grid" x1={pad.left} x2={width - pad.right} y1={y(top * share)} y2={y(top * share)} />
              <text x={pad.left - 10} y={y(top * share) + 4} textAnchor="end">
                {short.format((top * share) / 100)}
              </text>
            </g>
          ))}
          {ticks.map((i) => (
            <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>
              {label(days[i].day)}
            </text>
          ))}
          <path className="fill" d={`${line("captured")}L${x(days.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} />
          <path className="line two" d={line("refunded")} />
          <path className="line one" d={line("captured")} />
          {at !== null && picked && (
            <g>
              <line className="cross" x1={x(at)} x2={x(at)} y1={pad.top} y2={height - pad.bottom} />
              <circle className="dot two" cx={x(at)} cy={y(picked.refunded)} r={5} />
              <circle className="dot one" cx={x(at)} cy={y(picked.captured)} r={5} />
            </g>
          )}
        </svg>
        {at !== null && picked && (
          <div className="tip" role="status" style={{ left: Math.min(width - 190, Math.max(0, x(at) - 90)) }}>
            <strong>{label(picked.day)}</strong>
            <span className="one">Received {money(picked.captured, currency)}</span>
            <span className="two">Refunded {money(picked.refunded, currency)}</span>
            <span>
              {picked.payments} {picked.payments === 1 ? "payment" : "payments"}, {picked.failed} failed
            </span>
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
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
                    <td data-head="Day">{label(d.day)}</td>
                    <td data-head="Received" className="end">
                      {money(d.captured, currency)}
                    </td>
                    <td data-head="Refunded" className="end">
                      {money(d.refunded, currency)}
                    </td>
                    <td data-head="Payments" className="end">
                      {d.payments}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Ranked amounts. Every bar carries its name and value, so one color is enough. */
export function Bars({ rows }: { rows: { name: string; value: number; text: string }[] }) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.name}>
          <span>{r.name}</span>
          <span className="end">{r.text}</span>
          <i style={{ width: `${Math.max(1, (r.value / most) * 100)}%` }} />
        </li>
      ))}
    </ul>
  );
}
