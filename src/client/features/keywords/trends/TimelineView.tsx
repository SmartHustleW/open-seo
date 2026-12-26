import { useState } from "react";
import type { Timeline } from "./readTrends";
import type { timelineReport } from "./analysis";
import { TrendComparison } from "./TrendComparison";

const colors = [
  "var(--o-info)",
  "var(--o-good)",
  "var(--o-warn)",
  "var(--o-bad)",
  "var(--o-ink-2)",
];
const month = (value: number) =>
  new Date(Date.UTC(2020, value - 1)).toLocaleString("en", {
    month: "long",
    timeZone: "UTC",
  });
const score = (value: number | null) =>
  value === null ? "—" : value.toFixed(1);

const previousDay = (date: string) =>
  new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);

export function TimelineView({
  data,
  report,
  projectId,
}: {
  data: Timeline;
  report: ReturnType<typeof timelineReport>;
  projectId: string;
}) {
  const [active, setActive] = useState(0);
  const { length, window, gaps, rows } = report;
  const selected = rows[active];
  const seasonal = selected.seasonal;
  if (length === 0)
    return (
      <p role="status">
        No complete periods yet. Use an export ending at least three days ago.
      </p>
    );
  return (
    <>
      <div className="gt-chart">
        <div className="gt-line">
          <strong>Interest over time</strong>
          <span>Index · 0–100</span>
        </div>
        <svg
          viewBox="0 0 600 132"
          preserveAspectRatio="none"
          role="img"
          aria-label="Google Trends interest by date. Exact values are in the data table."
        >
          {[6, 36, 66, 96, 126].map((y) => (
            <line
              key={y}
              x1="0"
              x2="600"
              y1={y}
              y2={y}
              stroke="var(--o-slab-edge)"
            />
          ))}
          {data.series.map((series, index) => {
            let connected = false;
            const path = series.values
              .slice(0, length)
              .map((value, i) => {
                if (typeof value !== "number") {
                  connected = false;
                  return "";
                }
                const cmd = connected && !gaps[i] ? "L" : "M";
                connected = true;
                const x = 2 + (i * 596) / Math.max(1, length - 1);
                return (
                  cmd +
                  x.toFixed(2) +
                  " " +
                  (126 - value * 1.2).toFixed(1) +
                  (cmd === "M" ? "h0.01" : "")
                );
              })
              .join(" ");
            return (
              <path
                key={series.label}
                d={path}
                fill="none"
                stroke={colors[index]}
                strokeLinecap="round"
                strokeWidth={active === index ? 2.7 : 1.8}
                opacity={active === index ? 1 : 0.68}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        <div className="gt-line">
          <span>{data.dates[0]}</span>
          <span>
            {length} {data.period}
            {length === 1 ? "" : "s"}
          </span>
          <span>{data.dates[length - 1]}</span>
        </div>
      </div>
      <div className="gt-series">
        {rows.map((row, index) => (
          <button
            type="button"
            key={row.label}
            aria-pressed={index === active}
            onClick={() => setActive(index)}
          >
            <span className="gt-dot" style={{ background: colors[index] }} />
            <strong>{row.label}</strong>
            <span>
              {score(row.before)} → {score(row.after)}
            </span>
            <b>
              {row.change === null
                ? "—"
                : (row.change > 0 ? "+" : "") + row.change + "%"}
            </b>
          </button>
        ))}
      </div>
      {window ? (
        <p>
          Mean interest from {window.startDate} to{" "}
          {previousDay(window.splitDate)} compared with {window.splitDate} to{" "}
          {previousDay(window.endExclusive)}.
        </p>
      ) : (
        <p>Change needs 56 days, 8 weeks or 6 months without date gaps.</p>
      )}
      <p>
        Latest three days and unfinished periods excluded. Missing values and
        &lt;1 stay unestimated. A zero baseline has no percentage change.
      </p>
      <div className="gt-season">
        <h3>
          {seasonal
            ? "Prepare in " + month(seasonal.prepare)
            : "No recurring peak confirmed"}
        </h3>
        <p>
          {seasonal
            ? `${month(seasonal.month)} led ${seasonal.hits} of ${seasonal.years} complete years for ${selected.label}. Review content one month ahead.`
            : "A planning month needs the same distinct peak at least 25% above the annual mean in a majority of two or more complete years."}
        </p>
      </div>
      <details>
        <summary>View values · {selected.label}</summary>
        <ul className="gt-values">
          {data.dates.slice(0, length).map((date, i) => (
            <li key={date}>
              {date} · {data.series[active].values[i] ?? "—"}
            </li>
          ))}
        </ul>
      </details>
      {window ? (
        <TrendComparison
          key={selected.label}
          projectId={projectId}
          window={window}
          label={selected.label}
        />
      ) : null}
    </>
  );
}
