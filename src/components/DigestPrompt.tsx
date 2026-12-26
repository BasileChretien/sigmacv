"use client";

import { useState } from "react";
import { digestPromptStrings } from "@/lib/i18n/digestPrompt";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import DigestAddress, { postDigestOptIn, type DigestSettings } from "./DigestAddress";

/** Set once the offer was answered in this browser, either way. */
export const DIGEST_PROMPT_DISMISS_KEY = "sigmacv:digest-prompt-answered";

interface DigestPromptProps {
  settings: DigestSettings;
  accountEmail: string | null;
  locale: string;
  /** Held back by the onboarding sequencer so prompts don't stack. */
  suppressed: boolean;
  /** Another prompt is on screen. Hides the address step too, until it closes. */
  yielding: boolean;
  onSettingsChange: (next: DigestSettings) => void;
  /** Notifies the sequencer that the offer was answered. */
  onDismissed: () => void;
}

/**
 * The one-time offer of the email updates, which are otherwise only in the
 * account menu. A plain question with two equal answers: nothing is pre-ticked,
 * nothing is turned on by silence, and "No" is remembered. After a yes it stays
 * to ask for an address, since an ORCID sign-in rarely comes with one.
 */
export default function DigestPrompt({
  settings,
  accountEmail,
  locale,
  suppressed,
  yielding,
  onSettingsChange,
  onDismissed,
}: DigestPromptProps) {
  const s = digestPromptStrings(locale);
  const wu = workspaceUi(locale);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Turned off again in the account menu: there is nothing left to say here.
  if (yielding || (accepted ? !settings.optIn : suppressed)) return null;

  const remember = () => {
    try {
      window.localStorage.setItem(DIGEST_PROMPT_DISMISS_KEY, "1");
    } catch {
      /* non-fatal: the offer just reappears next visit */
    }
  };
  const close = () => {
    setAccepted(false);
    remember();
    onDismissed();
  };
  const accept = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await postDigestOptIn(true);
      setAccepted(true);
      remember();
      onSettingsChange({ ...settings, optIn: true });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="digest-prompt" role="note" aria-label={s.title}>
      <div className="digest-prompt-text">
        {accepted ? (
          <>
            <p role="status">{s.on}</p>
            <DigestAddress
              contactEmail={settings.contactEmail}
              contactEmailVerified={settings.contactEmailVerified}
              accountEmail={accountEmail}
              locale={locale}
              onSaved={(contactEmail, contactEmailVerified) =>
                onSettingsChange({ ...settings, contactEmail, contactEmailVerified })
              }
            />
          </>
        ) : (
          <>
            <strong>{s.title}</strong>
            <p>{wu.dgHint}</p>
            {failed ? (
              <p className="consent-error" role="alert">
                {wu.dgFailed}
              </p>
            ) : null}
          </>
        )}
      </div>
      <div className="digest-prompt-actions">
        {accepted ? (
          <button type="button" className="btn" onClick={close}>
            {s.close}
          </button>
        ) : (
          <>
            <button type="button" className="btn" onClick={accept} disabled={busy}>
              {s.yes}
            </button>
            <button type="button" className="btn" onClick={close} disabled={busy}>
              {s.no}
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
