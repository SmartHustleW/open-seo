import { Checkbox } from "@/client/components/optic";
import type { reviewArticle } from "@/shared/articleReview";

type Props = {
  result: ReturnType<typeof reviewArticle>;
  reference: string;
  compare: (text: string) => void;
  approved: boolean;
  approve: (checked: boolean) => void;
};
export function ArticleChecks({
  result,
  reference,
  compare,
  approved,
  approve,
}: Props) {
  const {
    claims,
    duplicates,
    missing,
    total,
    pending,
    invalid,
    structure,
    ready,
  } = result;
  const label =
    "I checked the facts, sources, intent and originality of this version.";
  return (
    <div className="aw-checks">
      <section>
        <h3>Editorial checks</h3>
        {!structure && (
          <p>
            Start with one # title, add at least one ## section and write the
            body.
          </p>
        )}
        {pending.length > 0 && (
          <p>Replace placeholders on lines {pending.join(", ")}.</p>
        )}
        {invalid.length > 0 && (
          <p>
            Check source formatting on lines {invalid.join(", ")}. Put a public
            URL in angle brackets beside its claim.
          </p>
        )}
        <p>
          {total - missing.length} of {total} brief terms appear in the body.
          Headings, placeholders and URLs are excluded. The score measures
          wording overlap.
        </p>
        {missing.length > 0 && (
          <p>Consider where relevant · {missing.join(" · ")}</p>
        )}
        {result.topics.length > 0 && (
          <p>
            Related concepts ·{" "}
            {result.topics
              .map((t) => t.name + (t.present ? " ✓" : " (check)"))
              .join(" · ")}
          </p>
        )}
      </section>
      <section>
        <h3>Fact review</h3>
        <p>
          Numbers, price terms and strong claims need a source on the same line,
          such as {"<https://example.org/rates>"}. Read each source yourself.
          Other claims may also need evidence.
        </p>
        {claims.length === 0 && <p>No claims flagged by these rules.</p>}
        {claims.map((c) => (
          <div className="aw-claim" key={c.line}>
            <strong>Line {c.line}</strong> · {c.quote}
            <p>{c.urls.length ? c.urls.join(" · ") : "Source needed"}</p>
          </div>
        ))}
      </section>
      <section>
        <h3>Repeated passages</h3>
        <textarea
          aria-label="Comparison text"
          className="o-input"
          maxLength={40000}
          value={reference}
          rows={3}
          placeholder="Optional · Paste another page to compare locally"
          onChange={(e) => compare(e.target.value)}
        />
        <p>
          Checks repeated lines in this draft and the pasted text after
          normalizing punctuation and case. Comparison text stays here until you
          leave the editor.
        </p>
        {duplicates.length === 0 ? (
          <p>No repeated passages detected.</p>
        ) : (
          duplicates.map((d) => (
            <p key={d.line}>
              Line {d.line} matches{" "}
              {d.other ? "line " + d.other : "the comparison text"}.
            </p>
          ))
        )}
      </section>
      {ready ? (
        <div className="aw-approve">
          <Checkbox label={label} checked={approved} onChange={approve} />
          {label}
        </div>
      ) : (
        <p>
          Resolve structural issues, placeholders, repeated passages and missing
          sources before signing off.
        </p>
      )}
    </div>
  );
}
