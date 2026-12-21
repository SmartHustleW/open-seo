import { useQuery } from "@tanstack/react-query";
import { Btn, fmtInt } from "@/client/components/optic";
import { getPublicationImpact } from "@/serverFunctions/publicationImpact";

export function PublicationImpact({
  projectId,
  property,
  page,
  date,
}: {
  projectId: string;
  property: string;
  page: string;
  date: string;
}) {
  const request = useQuery({
    queryKey: ["publication-impact", projectId, property, page, date],
    enabled: false,
    retry: false,
    queryFn: () =>
      getPublicationImpact({ data: { projectId, property, page, date } }),
  });
  const report = request.data;
  function results() {
    if (request.isError)
      return (
        <p role="alert">
          Couldn’t check this page. Verify the Search Console connection.
        </p>
      );
    if (!report) return null;
    if ("status" in report)
      return (
        <p>
          {report.status === "expired"
            ? "The baseline falls outside Search Console’s 16-month window."
            : "Check again from " +
              report.readyOn +
              " after the 28-day window and reporting delay."}
        </p>
      );
    if (!report.connected)
      return <p>Reconnect Search Console to compare results.</p>;
    const { before, after } = report;
    const delta =
      before.totals && after.totals
        ? after.totals.clicks - before.totals.clicks
        : null;
    return (
      <>
        <div className="sp-impact">
          {[before, after].map((period, i) => (
            <div key={period.startDate}>
              <b>{i === 0 ? "Before" : "After"}</b> · {period.startDate} –{" "}
              {period.endDate}
              {period.totals ? (
                <>
                  <p>
                    {fmtInt(period.totals.clicks)} clicks ·{" "}
                    {fmtInt(period.totals.impressions)} impressions
                  </p>
                  <p>
                    CTR {(period.totals.ctr * 100).toFixed(2)}% · Avg. position{" "}
                    {period.totals.position.toFixed(1)}
                  </p>
                </>
              ) : (
                <p>No reported rows</p>
              )}
              <p>{period.reportedDays} of 28 days with data</p>
            </div>
          ))}
        </div>
        <p>
          {delta === null
            ? "Insufficient data to compare clicks."
            : "Click change " +
              (delta > 0 ? "+" : "") +
              fmtInt(delta) +
              ". Other factors may have influenced traffic."}
        </p>
      </>
    );
  }
  return (
    <div className="sp-task-form">
      <p>
        Recorded on {date} · {page}
      </p>
      <p>
        Web search for this exact URL, 28 days before and after. Excludes
        publication day and uses final data across devices and countries.
      </p>
      <div>
        <Btn
          size="sm"
          pending={request.isFetching}
          onClick={() => void request.refetch()}
        >
          Check GSC impact
        </Btn>
      </div>
      {results()}
    </div>
  );
}
