import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Btn } from "@/client/components/optic";
import { compareTrendQuery } from "@/serverFunctions/googleTrends";
import type { timelineReport } from "./analysis";

export function TrendComparison({
  projectId,
  window,
  label,
}: {
  projectId: string;
  window: NonNullable<ReturnType<typeof timelineReport>["window"]>;
  label: string;
}) {
  const [query, setQuery] = useState(label.replace(/:\s*\(.+\)$/, ""));
  const [country, setCountry] = useState("");
  const compare = useMutation({
    mutationFn: () =>
      compareTrendQuery({
        data: {
          projectId,
          ...window,
          query: query.trim(),
          country: country.trim() || undefined,
        },
      }),
    retry: false,
    gcTime: 0,
  });
  const result = compare.data;
  const valid =
    query.trim().length > 0 &&
    query.trim().length <= 256 &&
    (!country.trim() || /^[a-z]{3}$/i.test(country.trim()));
  return (
    <section className="gt-compare">
      <h3>Compare with Search Console</h3>
      <p>
        Use a three-letter country code or leave blank for all countries. Only
        the query, country and dates go to your project’s web search report.
      </p>
      <div className="gt-inputs">
        <label>
          Exact query
          <input
            className="o-input"
            value={query}
            disabled={compare.isPending}
            onChange={(e) => {
              setQuery(e.target.value);
              compare.reset();
            }}
          />
        </label>
        <label>
          Country code
          <input
            className="o-input"
            placeholder="e.g. USA"
            maxLength={3}
            value={country}
            disabled={compare.isPending}
            onChange={(e) => {
              setCountry(e.target.value);
              compare.reset();
            }}
          />
        </label>
        <Btn
          size="sm"
          pending={compare.isPending}
          disabled={!valid}
          onClick={() => compare.mutate()}
        >
          Compare
        </Btn>
      </div>
      {compare.isError ? (
        <p role="alert">
          Could not load Search Console. Check the query and project connection.
        </p>
      ) : null}
      {result?.status === "disconnected" ? (
        <p role="status">
          Connect this project in GSC Insights to compare the two periods.
        </p>
      ) : null}
      {result?.status === "outside" ? (
        <p role="status">
          Use a recent export within Search Console’s 16-month history.
        </p>
      ) : null}
      {result?.status === "ready" ? (
        <div role="status" className="gt-stats">
          {[result.before, result.after].map((period, i) => (
            <div key={i}>
              <b>{i === 0 ? "Previous" : "Recent"}</b> · {period.reported}/
              {period.days} days reported
              <p>
                {period.impressions?.toLocaleString("en") ?? "—"} impressions ·{" "}
                {period.clicks?.toLocaleString("en") ?? "—"} clicks
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
