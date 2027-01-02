import { Fragment } from "react";
import {
  cvModelReadings,
  cvModelSources,
  type CvModelReading,
} from "@/lib/canonical/cvModelSources";
import { fill } from "@/lib/i18n/fill";
import type { EditorExtraStrings } from "@/lib/i18n/editorUi";

interface CvModelSourceLineProps {
  modelId: string;
  locale: string;
  strings: Pick<EditorExtraStrings, "modelSourceChecked" | "modelSourceDue">;
}

/** One sentence: the documents read on one day, linked, and that day. */
function ReadingSentence({
  reading,
  locale,
  template,
}: {
  reading: CvModelReading;
  locale: string;
  template: string;
}) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${reading.lastVerified}T00:00:00Z`),
  );
  const [before, after = ""] = fill(template, { date }).split("{docs}");
  // The locale's own "A and B": each element part is one document, in order.
  const parts = new Intl.ListFormat(locale, { type: "conjunction" }).formatToParts(
    reading.documents.map((d) => d.document),
  );
  let next = 0;
  return (
    <>
      {before}
      {parts.map((part, i) => {
        if (part.type !== "element") return part.value;
        const doc = reading.documents[next++];
        return (
          <a key={i} href={doc?.url} target="_blank" rel="noopener noreferrer">
            {part.value}
          </a>
        );
      })}
      {after}
    </>
  );
}

/**
 * Under a CV model's description: the funder documents the model was read
 * against, linked, the day each was read, and a word when that reading is due
 * again. Nothing for a model never read against a document — no date it never had.
 */
export default function CvModelSourceLine({ modelId, locale, strings }: CvModelSourceLineProps) {
  const readings = cvModelReadings(cvModelSources(modelId), new Date());
  if (readings.length === 0) return null;
  return (
    <p className="muted metric-preset-note grant-presets-source">
      {readings.map((reading, i) => (
        <Fragment key={reading.lastVerified}>
          {i > 0 ? " " : null}
          <ReadingSentence
            reading={reading}
            locale={locale}
            template={strings.modelSourceChecked}
          />
          {/* After each due reading, repeated if need be: said once, it would leave the others looking current. */}
          {reading.due ? ` ${strings.modelSourceDue}` : null}
        </Fragment>
      ))}
    </p>
  );
}
