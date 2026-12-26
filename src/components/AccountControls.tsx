"use client";

import { useEffect, useRef, useState } from "react";
import { ui } from "@/lib/i18n/ui";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import { objectionStrings } from "@/lib/i18n/objection";
import DigestAddress, { postDigestOptIn, type DigestSettings } from "./DigestAddress";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * GDPR/APPI self-service: the preview objection, the digest settings, data
 * export and account deletion. Research participation (taking part and
 * stopping) has its own panel, opened from the account menu.
 */
interface AccountControlsProps {
  /** Re-sync digest email opt-in (default false; toggled here). */
  digestOptIn?: boolean;
  /** User-set notification address (pending or confirmed), if any. */
  digestContactEmail?: string | null;
  /** Whether that address was confirmed via the emailed link. */
  digestContactEmailVerified?: boolean;
  /** Auth.js login email — the fallback delivery address (often null for ORCID). */
  accountEmail?: string | null;
  /** Reports a saved change, so the editor outlives this menu's own state. */
  onDigestChange?: (next: DigestSettings) => void;
  locale: string;
}

export default function AccountControls({
  digestOptIn = false,
  digestContactEmail = null,
  digestContactEmailVerified = false,
  accountEmail = null,
  onDigestChange,
  locale,
}: AccountControlsProps) {
  const u = ui(locale);
  const wu = workspaceUi(locale);
  const os = objectionStrings(locale);
  const [digest, setDigest] = useState<DigestSettings>({
    optIn: digestOptIn,
    contactEmail: digestContactEmail,
    contactEmailVerified: digestContactEmailVerified,
  });
  // The no-login preview objection (same table as /object). Loaded on mount
  // rather than threaded through four components; null until known, and the
  // control is not offered at all for an account without an ORCID iD.
  const [suppressed, setSuppressed] = useState<boolean | null>(null);
  const [suppressError, setSuppressError] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/preview-suppression")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { suppressed?: boolean; applicable?: boolean } | null) => {
        if (!cancelled && d?.applicable) setSuppressed(!!d.suppressed);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  async function toggleSuppressed(next: boolean) {
    setSuppressed(next); // optimistic
    setSuppressError("");
    try {
      const res = await fetch("/api/account/preview-suppression", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ suppress: next }),
      });
      if (!res.ok) throw new Error("preview suppression update failed");
    } catch {
      setSuppressed(!next);
      setSuppressError(os.accountToggleError);
    }
  }
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  // Modal a11y for the destructive confirm: move focus in, TRAP Tab inside the
  // dialog (WCAG 2.1.2 — focus must not escape a modal alertdialog), close on
  // Escape, and restore focus to the trigger on close (WCAG 2.4.3). Replaces the
  // native window.confirm, which broke the app's visual language.
  useEffect(() => {
    if (!confirmOpen) return;
    restoreFocusRef.current = (document.activeElement as HTMLElement) ?? null;
    cancelRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        setConfirmOpen(false);
        return;
      }
      const dialog = dialogRef.current;
      if (e.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        // While the delete is in flight BOTH buttons are disabled, so FOCUSABLE
        // (which excludes :disabled) finds nothing. Keep focus on the dialog
        // itself instead of letting Tab escape the open modal mid-irreversible
        // action (WCAG 2.1.2 / 2.4.3).
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      restoreFocusRef.current?.focus?.();
    };
  }, [confirmOpen, busy]);

  async function toggleDigest(optIn: boolean) {
    setDigest((d) => ({ ...d, optIn })); // optimistic
    setError("");
    try {
      await postDigestOptIn(optIn);
      onDigestChange?.({ ...digest, optIn });
    } catch {
      setDigest((d) => ({ ...d, optIn: !optIn })); // revert on failure, and say so
      setError(wu.dgFailed);
    }
  }

  function addressSaved(contactEmail: string | null, contactEmailVerified: boolean) {
    // A new or changed address is pending until its owner confirms it.
    const next = { ...digest, contactEmail, contactEmailVerified };
    setDigest(next);
    onDigestChange?.(next);
  }

  async function confirmDelete() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/account", { method: "DELETE" });
      if (!res.ok) throw new Error("delete failed");
      window.location.href = "/";
    } catch {
      setBusy(false);
      setError(u.deleteFailed);
    }
  }

  return (
    <div className="account-controls">
      {suppressed !== null ? (
        <label className="field-inline preview-suppression-toggle" title={os.accountToggleHint}>
          <input
            type="checkbox"
            checked={suppressed}
            onChange={(e) => toggleSuppressed(e.target.checked)}
            data-testid="preview-suppression-toggle"
          />
          <span>{os.accountToggle}</span>
        </label>
      ) : null}
      {suppressError ? <span className="muted">{suppressError}</span> : null}
      <label className="field-inline digest-toggle">
        <input
          type="checkbox"
          checked={digest.optIn}
          aria-describedby="digest-hint"
          onChange={(e) => toggleDigest(e.target.checked)}
        />
        <span>{wu.dgLabel}</span>
      </label>
      <p id="digest-hint" className="muted digest-hint">
        {wu.dgHint}
      </p>
      {/* The notification-address field exists only while the updates are ON —
          opting in is what makes an address relevant (the user's requested UX). */}
      {digest.optIn ? (
        <DigestAddress
          contactEmail={digest.contactEmail}
          contactEmailVerified={digest.contactEmailVerified}
          accountEmail={accountEmail}
          locale={locale}
          onSaved={addressSaved}
        />
      ) : null}
      <a className="link-btn" href="/api/account/export">
        {u.exportData}
      </a>
      <button
        type="button"
        className="link-btn danger"
        onClick={() => {
          setError("");
          setConfirmOpen(true);
        }}
        disabled={busy}
      >
        {u.deleteAccount}
      </button>

      {error && !confirmOpen ? (
        <p className="consent-error" role="alert">
          {error}
        </p>
      ) : null}

      {confirmOpen ? (
        <div className="consent-overlay" role="presentation">
          <div
            className="consent-prompt"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-account-title"
            aria-describedby="delete-account-desc"
            ref={dialogRef}
            tabIndex={-1}
          >
            <h2 id="delete-account-title">{u.deleteAccount}</h2>
            <p id="delete-account-desc">{u.deleteConfirm}</p>
            {error ? (
              <p className="consent-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="consent-actions">
              <button
                type="button"
                className="btn btn-danger"
                onClick={confirmDelete}
                disabled={busy}
              >
                {u.deleteAccount}
              </button>
              <button
                ref={cancelRef}
                type="button"
                className="btn"
                onClick={() => setConfirmOpen(false)}
                disabled={busy}
              >
                {u.cancel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
