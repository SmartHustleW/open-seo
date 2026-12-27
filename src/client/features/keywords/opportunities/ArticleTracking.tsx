import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Btn } from "@/client/components/optic";
import { getArticleImpact } from "@/serverFunctions/articleDelivery";
import { publicationSchema, publicationDay } from "@/shared/publication";

const errors = {
  disconnected: "Connect Search Console to check this page.",
  outside: "This URL is outside the connected Search Console property.",
  changed: "The property or reporting range changed. Recheck the URL and date.",
  unavailable: "Search Console is unavailable. Try again later.",
};
function remembered(key: string) {
  try {
    const result = publicationSchema.safeParse(
      JSON.parse(localStorage.getItem(key) ?? "null"),
    );
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function ArticleTracking({
  projectId,
  storageKey,
  initial,
}: {
  projectId: string;
  storageKey: string;
  initial: string | null;
}) {
  const key = storageKey + ":impact";
  const [input, setInput] = useState(
    () => remembered(key) ?? { page: initial ?? "", date: "" },
  );
  const [message, setMessage] = useState("");
  const request = useMutation({
    mutationFn: () => getArticleImpact({ data: { ...input, projectId } }),
    retry: false,
    gcTime: 0,
  });
  function update(change: Partial<typeof input>) {
    setInput({ ...input, ...change });
    setMessage("");
    request.reset();
  }
  function remember(clear: boolean) {
    try {
      if (clear) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(input));
      setMessage(
        clear
          ? "Saved details removed."
          : "URL and date saved in this browser.",
      );
    } catch {
      setMessage("Browser storage unavailable.");
    }
  }
  const valid = publicationSchema.safeParse(input).success;
  const result = request.data;
  return (
    <div className="cd-fields">
      <h3>After publication</h3>
      <p>
        Enter the live canonical URL and the day you published or updated it, in
        Pacific time. Compare equal periods before and after that day. Allow
        three extra days for reporting.
      </p>
      <label>
        Published URL
        <input
          className="o-input"
          placeholder="https://example.com/article"
          type="url"
          value={input.page}
          maxLength={4096}
          onChange={(e) => update({ page: e.target.value })}
        />
      </label>
      <label>
        Publication date
        <input
          className="o-input"
          type="date"
          max={publicationDay()}
          value={input.date}
          onChange={(e) => update({ date: e.target.value })}
        />
      </label>
      <div className="ko-actions">
        <Btn
          disabled={!valid || request.isPending}
          onClick={() => request.mutate()}
        >
          {request.isPending ? "Checking…" : "Check GSC"}
        </Btn>
        <Btn size="sm" disabled={!valid} onClick={() => remember(false)}>
          Save details
        </Btn>
        <Btn size="sm" onClick={() => remember(true)}>
          Forget details
        </Btn>
      </div>
      {message && <p role="status">{message}</p>}
      {request.isError && <p role="alert">Unable to check this page.</p>}
      {result && result.status !== "ok" && (
        <p role="alert">{errors[result.status]}</p>
      )}
      {result?.status === "ok" &&
        result.periods.map(({ days, expired, readyOn, report }) => (
          <section key={days}>
            <h3>Day {days}</h3>
            {!report ? (
              <p>
                {expired
                  ? "Baseline outside the 16-month history."
                  : "Check from " + readyOn}
              </p>
            ) : (
              <>
                {[report.before, report.after].map(
                  ({ start, end, reported, totals }, i) => (
                    <div key={start}>
                      <strong>
                        {i ? "After" : "Before"} · {start} – {end}
                      </strong>
                      <p>
                        {totals
                          ? totals.clicks +
                            " clicks · " +
                            totals.impressions +
                            " impressions · " +
                            (100 * totals.ctr).toFixed(2) +
                            "% CTR · Position " +
                            (totals.position ? totals.position.toFixed(1) : "—")
                          : "No rows"}{" "}
                        · {reported}/{days} days
                      </p>
                    </div>
                  ),
                )}
                <p>{report.advice}</p>
              </>
            )}
          </section>
        ))}
      <p>
        Web search across all countries. Missing days may affect comparisons.
        Changes in traffic can have several causes. Checks run on demand.
      </p>
    </div>
  );
}
