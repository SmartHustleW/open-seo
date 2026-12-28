import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Btn, fmtInt } from "@/client/components/optic";
import { getSerpAnalysis } from "@/serverFunctions/keywords";
import { organicSnapshot, readOutline } from "./rankingEvidence";

type Market = { projectId: string; locationCode: number; languageCode: string };

function LocalOutline() {
  const [outline, setOutline] =
    useState<Awaited<ReturnType<typeof readOutline>>>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function load(file: File) {
    setOutline(undefined);
    setError("");
    if (file.size > 2 * 1024 * 1024) {
      setError("Choose an HTML file up to 2 MB.");
      return;
    }
    setPending(true);
    try {
      setOutline(await readOutline(await file.text()));
    } catch {
      setError("Could not read this file. Try a UTF-8 HTML file.");
    } finally {
      setPending(false);
    }
  }
  return (
    <details className="sp-outline">
      <summary>Extract page outline</summary>
      <p>
        Choose saved HTML for the competitor page. The file stays on your
        device. Up to 2 MB, first 60 title and H1–H3 entries.
      </p>
      <input
        type="file"
        aria-label="Saved competitor HTML"
        accept=".htm,.html,text/html"
        disabled={pending}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void load(file);
        }}
      />
      {error && <p role="alert">{error}</p>}
      {outline &&
        (outline.length ? (
          <ol>
            {outline.map((item, i) => (
              <li key={i} data-level={item.level}>
                <b>{item.level}</b> {item.text}
              </li>
            ))}
          </ol>
        ) : (
          <p>No title or headings in this file.</p>
        ))}
    </details>
  );
}

export function CompetitorEvidence({
  market,
  keyword,
  own,
  rival,
  hasUrl,
}: {
  market: Market;
  keyword: string;
  own: string;
  rival: string;
  hasUrl: boolean;
}) {
  const serp = useMutation({
    retry: false,
    mutationFn: async () =>
      organicSnapshot(
        (await getSerpAnalysis({ data: { ...market, keyword, depth: 10 } }))
          .items,
      ),
  });
  const snapshot = serp.data;
  return (
    <div className="sp-evidence-tools">
      {hasUrl && <LocalOutline />}
      {snapshot ? (
        snapshot.items.length ? (
          <div>
            <b>Organic results</b> · {snapshot.items.length}{" "}
            {snapshot.items.length === 1 ? "result" : "results"} across{" "}
            {snapshot.hosts} {snapshot.hosts === 1 ? "host" : "hosts"}
            <p>
              The most visible host holds {snapshot.mostSlots} of{" "}
              {snapshot.items.length} positions.
            </p>
            <ol>
              {snapshot.items.map((item) => (
                <li key={item.rank}>
                  <b>#{item.rank}</b>{" "}
                  <a href={item.url} rel="noreferrer" target="_blank">
                    {item.title || item.host}
                  </a>{" "}
                  · {item.host}
                  {item.host === own
                    ? " (yours)"
                    : item.host === rival
                      ? " (competitor)"
                      : ""}
                  {item.referringDomains != null && (
                    <> · {fmtInt(item.referringDomains)} referring domains</>
                  )}
                </li>
              ))}
            </ol>
            <p>
              Positions here count organic results only. Domain reports use
              absolute positions.
            </p>
          </div>
        ) : (
          <p>No usable organic results returned.</p>
        )
      ) : (
        <div className="sp-compare-line">
          <Btn size="sm" pending={serp.isPending} onClick={() => serp.mutate()}>
            Check top 10
          </Btn>
          <span>One SERP lookup. Charges may apply.</span>
          {serp.isError && (
            <span role="alert">
              Couldn’t load results. Check the provider settings before
              retrying.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
