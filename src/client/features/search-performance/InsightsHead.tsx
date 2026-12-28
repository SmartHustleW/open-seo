import { useReadOnly } from "@/client/features/team/readOnly";
import { Link } from "@tanstack/react-router";
import { PageHead } from "@/client/components/optic";
import { GoogleGlyph } from "@/client/features/gsc/GoogleGlyph";
import { QueueButton } from "./AgentQueue";

/** "acme.com" for "sc-domain:acme.com" or "https://www.acme.com/", or a
 *  formatted platform label such as "YouTube · @handle". */
function propertyLabel(property: string) {
  return property
    .replace(/^sc-domain:/, "")
    .replace(/^sc-creator-profile:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

function PropertyLink({
  projectId,
  property,
  title,
}: {
  projectId: string;
  property: string;
  title: string | null;
}) {
  if (useReadOnly())
    return <span className="sp-property-name">{propertyLabel(property)}</span>;
  return (
    <Link
      className="o-btn o-btn-quiet o-sm sp-property"
      to="/p/$projectId/settings/integrations"
      params={{ projectId }}
      title={`${title ?? property}: change the Search Console property`}
    >
      <GoogleGlyph className="sp-glyph" />
      <span className="sp-property-name">{propertyLabel(property)}</span>
      <span className="sp-property-change">Change</span>
    </Link>
  );
}

export function InsightsHead({
  projectId,
  property,
  propertyTitle,
}: {
  projectId: string;
  property: string | null;
  propertyTitle: string | null;
}) {
  return (
    <PageHead
      title="Search Console"
      description="Clicks, impressions and rankings from Google Search Console."
      actions={
        <>
          <QueueButton />
          {property ? (
            <PropertyLink
              projectId={projectId}
              property={property}
              title={propertyTitle}
            />
          ) : null}
        </>
      }
    />
  );
}
