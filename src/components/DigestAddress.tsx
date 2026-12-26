"use client";

import { useState } from "react";
import { workspaceUi } from "@/lib/i18n/workspaceUi";

/** The account's email-update settings, as the editor holds them. */
export interface DigestSettings {
  optIn: boolean;
  /** User-set notification address (pending or confirmed), if any. */
  contactEmail: string | null;
  /** Whether that address was confirmed via the emailed link. */
  contactEmailVerified: boolean;
}

interface DigestAddressProps {
  contactEmail: string | null;
  contactEmailVerified: boolean;
  /** Auth.js login email: the fallback delivery address (often null for ORCID). */
  accountEmail: string | null;
  locale: string;
  /** The address was stored; unverified until its owner confirms it. */
  onSaved: (email: string | null, verified: boolean) => void;
}

/** Save the email-updates choice; throws when the server refuses it. */
export async function postDigestOptIn(optIn: boolean): Promise<void> {
  const res = await fetch("/api/account/digest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ optIn }),
  });
  if (!res.ok) throw new Error("digest update failed");
}

/**
 * Where the email updates go. Saving stores the address PENDING and mails a
 * confirmation link to it: only a confirmed address is ever used. An unconfirmed
 * one can be sent its link again.
 */
export default function DigestAddress({
  contactEmail,
  contactEmailVerified,
  accountEmail,
  locale,
  onSaved,
}: DigestAddressProps) {
  const wu = workspaceUi(locale);
  const [draft, setDraft] = useState(contactEmail ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const email = draft.trim();
  const settled = email === (contactEmail ?? "") && (contactEmailVerified || email === "");

  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/account/contact-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, locale }),
      });
      if (!res.ok) throw new Error("contact email update failed");
      const data = (await res.json()) as {
        confirmationSent?: boolean;
        verified?: boolean;
      };
      const verified = data.verified === true;
      // Stored even when the confirmation could not go out: report both.
      onSaved(email || null, verified);
      if (email && !verified && data.confirmationSent === false) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  // Confirmed / awaiting the confirmation click / falling back to the login
  // email / no address at all.
  const status = contactEmail
    ? contactEmailVerified && email === contactEmail
      ? wu.dgEmailVerified
      : wu.dgEmailPending
    : accountEmail
      ? wu.dgEmailUsing.replace("{e}", accountEmail)
      : wu.dgEmailNone;

  return (
    <span className="digest-email-row">
      <input
        type="email"
        className="digest-email-input"
        value={draft}
        placeholder="you@university.edu"
        aria-label={wu.dgEmailLabel}
        title={wu.dgEmailLabel}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button type="button" className="btn btn-sm" onClick={save} disabled={busy || settled}>
        {wu.dgEmailSave}
      </button>
      {failed ? (
        <span className="consent-error" role="alert">
          {wu.dgEmailFailed}
        </span>
      ) : (
        <span className="muted digest-email-status" role="status">
          {status}
        </span>
      )}
    </span>
  );
}
