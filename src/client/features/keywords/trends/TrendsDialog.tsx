import { useState, useRef } from "react";
import { Btn, GlassDialog } from "@/client/components/optic";
import { readTrends, csvBytes, type TrendsFile } from "./readTrends";
import { timelineReport, topRegions } from "./analysis";
import { TimelineView } from "./TimelineView";

function Regions({ data }: { data: Extract<TrendsFile, { kind: "regions" }> }) {
  const [active, setActive] = useState(0);
  const ranked = topRegions(data, active);
  return (
    <>
      <h3>Interest by region</h3>
      <p>
        Relative interest within this export. Percentages in comparison charts
        show a term’s share of the selected terms. Missing and &lt;1 scores are
        excluded from ranking.
      </p>
      <div className="gt-options">
        {data.series.map(({ label }, i) => (
          <Btn
            key={label}
            size="sm"
            aria-pressed={i === active}
            variant={i === active ? "secondary" : "quiet"}
            onClick={() => setActive(i)}
          >
            {label}
          </Btn>
        ))}
      </div>
      {!ranked.length ? (
        <p>No numeric scores for this term.</p>
      ) : (
        ranked.map(({ name, score }, i) => (
          <div key={i} className="gt-region">
            <span>{name}</span>
            <span className="gt-track">
              <span style={{ width: score + "%" }} />
            </span>
            <b>
              {score}
              {data.unit === "share" ? "%" : ""}
            </b>
          </div>
        ))
      )}
    </>
  );
}

function Rising({ data }: { data: Extract<TrendsFile, { kind: "rising" }> }) {
  const count = data.queries.filter((item) => item.breakout).length;
  return (
    <>
      <h3>Rising searches · {count} breakout</h3>
      <p>
        Breakout marks growth of 5,000% or more in Google Trends. A new query
        may start from a very small base.
      </p>
      {data.queries.map((row, i) => (
        <div key={i} className="gt-line">
          <strong>{row.term}</strong>
          <span className={row.breakout ? "text-(--o-good)" : ""}>
            {row.percent === null
              ? "Breakout"
              : "+" + row.percent.toLocaleString("en") + "%"}
          </span>
        </div>
      ))}
    </>
  );
}

function download(data: TrendsFile, asOf: string) {
  const report =
    data.kind === "timeline" ? timelineReport(data, asOf) : undefined;
  const blob = new Blob(
    [
      JSON.stringify(
        { source: "Google Trends CSV", asOf, data, report },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "google-trends.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function TrendsDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [file, setFile] = useState<{
    data: TrendsFile;
    name: string;
    asOf: string;
    key: number;
  } | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  async function load(csv: File) {
    const key = ++version.current;
    setError("");
    setFile(null);
    try {
      if (csv.size > csvBytes) throw new Error("Choose a CSV under 1 MB.");
      const text = await csv.text();
      if (key !== version.current) return;
      setFile({
        data: readTrends(text),
        name: csv.name,
        asOf: new Date().toISOString().slice(0, 10),
        key,
      });
    } catch (err) {
      if (key === version.current)
        setError(
          err instanceof Error ? err.message : "Could not read the file.",
        );
    }
  }
  const data = file?.data;
  return (
    <GlassDialog
      title="Google Trends"
      description="Explore relative search interest. Each export has its own scale."
      size={file ? "wide" : "lg"}
      closeButton
      onClose={onClose}
      className="gt-dialog"
      actions={
        <>
          <Btn
            variant={file ? "secondary" : "primary"}
            onClick={() => input.current?.click()}
          >
            {file ? "Replace CSV" : "Import CSV"}
          </Btn>
          {file ? (
            <Btn
              variant="primary"
              onClick={() => download(file.data, file.asOf)}
            >
              Download JSON
            </Btn>
          ) : null}
        </>
      }
    >
      <input
        type="file"
        ref={input}
        accept=".csv,text/csv"
        hidden
        aria-label="Trends CSV"
        onChange={(e) => {
          const csv = e.target.files?.[0];
          e.target.value = "";
          if (csv) void load(csv);
        }}
      />
      <div className="gt-body" key={file?.key}>
        {file ? (
          <div className="gt-line">
            <span>{file.name}</span>
            <span>Source · Google Trends</span>
          </div>
        ) : (
          <>
            <h3>Start with a chart export</h3>
            <p>
              Open Google Trends, choose a market and date range, then download
              a CSV from Interest over time, Interest by region or Rising
              queries.
            </p>
            <p>
              Compare up to five terms in one chart. For recurring peaks,
              include at least two full calendar years.
            </p>
            <a
              href="https://trends.google.com/trends/explore"
              target="_blank"
              rel="noreferrer"
              className="text-(--o-info) underline"
            >
              Open Google Trends ↗
            </a>
            <p>CSV files stay in your browser. Up to 1 MB per file.</p>
          </>
        )}
        {error ? (
          <p role="alert" className="text-(--o-bad)">
            {error}
          </p>
        ) : null}
        {file && data?.kind === "timeline" ? (
          <TimelineView
            data={data}
            report={timelineReport(data, file.asOf)}
            projectId={projectId}
          />
        ) : null}
        {data?.kind === "regions" ? <Regions data={data} /> : null}
        {data?.kind === "rising" ? <Rising data={data} /> : null}
      </div>
    </GlassDialog>
  );
}
