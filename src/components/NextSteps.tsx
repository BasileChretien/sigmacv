"use client";

import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics/track";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { computeCvHealth } from "@/lib/cv/health";
import { t, type Locale } from "@/lib/i18n";
import { editorUi } from "@/lib/i18n/editorUi";
import { nextStepsStrings } from "@/lib/i18n/nextSteps";

/** The stored value predates this card (it replaced the "check these are yours"
 *  coachmark), so nobody who closed that hint sees a first-visit card again. */
export const NEXT_STEPS_DISMISS_KEY = "sigmacv:coachmarkDismissed";

/** Whether the first visit is over in this browser. Unreadable storage counts as
 *  over: the card could never be closed for good, and must not hold back others. */
export function isNextStepsDismissed(): boolean {
  try {
    return window.localStorage.getItem(NEXT_STEPS_DISMISS_KEY) === "1";
  } catch {
    return true;
  }
}

/** Remember, in this browser, that the first visit is over. */
export function dismissNextSteps(): void {
  try {
    window.localStorage.setItem(NEXT_STEPS_DISMISS_KEY, "1");
  } catch {
    /* not writable (a full quota, say): the card returns on the next visit */
  }
}

export type NextStepAction = "check" | "design" | "export";

interface NextStepsProps {
  cv: CanonicalCv;
  locale: Locale;
  show: boolean;
  /** Held back by the onboarding sequencer so prompts don't stack. */
  suppressed?: boolean;
  onAction: (action: NextStepAction) => void;
  /** Notifies the sequencer to advance to the next prompt. */
  onDismissed?: () => void;
}

/**
 * The first-visit card: three steps from a freshly imported CV to a finished
 * document. It opens the place where each step is done and does nothing itself.
 * Publishing is deliberately not a step (it stays a free choice, offered after an
 * export by `PublishNudge`). Starts hidden so SSR and the first client render
 * agree, and never returns once closed or once a document was exported.
 */
export default function NextSteps({
  cv,
  locale,
  show,
  suppressed = false,
  onAction,
  onDismissed,
}: NextStepsProps) {
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => setDismissed(isNextStepsDismissed()), []);

  if (suppressed || !show || dismissed) return null;

  const s = nextStepsStrings(locale);
  const toDecide = computeCvHealth(cv).total;
  const steps: { action: NextStepAction; title: string; body: string; cta: string }[] = [
    {
      action: "check",
      title: s.checkTitle,
      body:
        toDecide > 0
          ? s.checkFlagged.replace("{n}", String(toDecide))
          : s.checkClear.replace("{notMine}", t(locale, "notMine")),
      cta: s.checkCta,
    },
    {
      action: "design",
      title: s.designTitle,
      body: s.designBody,
      cta: s.designCta.replace("{design}", editorUi(locale).regionDesign),
    },
    { action: "export", title: s.exportTitle, body: s.exportBody, cta: s.exportCta },
  ];

  const go = (action: NextStepAction) => {
    trackEvent("Next step", { action });
    onAction(action);
  };
  const dismiss = () => {
    setDismissed(true);
    dismissNextSteps();
    onDismissed?.();
  };

  return (
    <section className="next-steps" aria-labelledby="next-steps-title">
      <div className="next-steps-head">
        <h2 id="next-steps-title">{s.title}</h2>
        <button type="button" className="link-btn" onClick={dismiss}>
          {s.dismiss}
        </button>
      </div>
      <ol className="next-steps-list">
        {steps.map((step) => (
          <li key={step.action}>
            <strong>{step.title}</strong>
            <p className="muted">{step.body}</p>
            <button type="button" className="btn btn-sm" onClick={() => go(step.action)}>
              {step.cta}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
