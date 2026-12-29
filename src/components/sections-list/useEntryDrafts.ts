"use client";

import { useState } from "react";
import { addManualEntry, addStructuredEntry, type ManualEntryFields } from "@/lib/canonical/curate";
import type { CanonicalCv } from "@/lib/canonical/schema";

function newId(type: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
  const prefix = type === "positions" ? "position" : type;
  return `${prefix}:manual:${rand}`;
}

/** What is typed in the "add an entry" forms, and the additions themselves. Held by the
 *  list, not by the forms: a section can be collapsed without losing its drafts. */
export default function useEntryDrafts(cv: CanonicalCv, onChange: (next: CanonicalCv) => void) {
  // Draft text for the per-section "add entry" inputs, keyed by section type.
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  function addEntry(type: CanonicalCv["sections"][number]["type"]) {
    const text = (drafts[type] ?? "").trim();
    if (!text) return;
    onChange(addManualEntry(cv, type, text, newId(type)));
    setDrafts((d) => ({ ...d, [type]: "" }));
  }

  // Structured (citation-style) manual entries: a small form whose fields build
  // a CSL item, so the entry renders through citeproc like an imported work.
  const [structDrafts, setStructDrafts] = useState<Record<string, ManualEntryFields>>({});
  // "This is my work" per section type: checkbox + (for multi-author entries)
  // which typed author is the account holder. USER-asserted ownership — the
  // entry gets matchBasis "claimed" and the self-name highlight, like a
  // claim-by-DOI; never an automatic name match.
  const [structSelf, setStructSelf] = useState<Record<string, boolean>>({});
  const [structSelfName, setStructSelfName] = useState<Record<string, string>>({});
  const setStructField = (type: string, key: keyof ManualEntryFields, value: string) =>
    setStructDrafts((d) => ({
      ...d,
      [type]: { ...(d[type] ?? { title: "" }), [key]: value },
    }));
  /** Author names as typed in the form (the same split the CSL build uses). */
  const structAuthors = (type: string): string[] =>
    (structDrafts[type]?.authors ?? "")
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  function addStructured(type: CanonicalCv["sections"][number]["type"]) {
    const fields = structDrafts[type];
    if (!fields?.title?.trim()) return;
    let selfAuthorName: string | undefined;
    if (structSelf[type]) {
      const authors = structAuthors(type);
      const chosen = structSelfName[type];
      // The picked author if still present, else the first typed author, else
      // the account holder's display name (no authors typed at all).
      selfAuthorName =
        chosen && authors.includes(chosen) ? chosen : (authors[0] ?? cv.owner.displayName);
    }
    onChange(addStructuredEntry(cv, type, fields, newId(type), { selfAuthorName }));
    setStructDrafts((d) => ({ ...d, [type]: { title: "" } }));
    setStructSelf((s) => ({ ...s, [type]: false }));
    setStructSelfName((s) => ({ ...s, [type]: "" }));
  }

  // Languages: a language + a proficiency (CEFR level / native / a test+score),
  // composed into "French — C1 (CEFR)" and stored as a manual entry.
  const [langDraft, setLangDraft] = useState({
    lang: "",
    level: "C2 (CEFR)",
    other: "",
  });
  function addLanguage() {
    const lang = langDraft.lang.trim();
    if (!lang) return;
    const level = langDraft.level === "__other__" ? langDraft.other.trim() : langDraft.level;
    const text = level ? `${lang} — ${level}` : lang;
    onChange(addManualEntry(cv, "languages", text, newId("languages")));
    setLangDraft({ lang: "", level: "C2 (CEFR)", other: "" });
  }

  // References: a referee + affiliation/email/phone, composed into
  // "Name, Affiliation · email · phone" and stored as a manual entry.
  const [refDraft, setRefDraft] = useState({
    name: "",
    affiliation: "",
    email: "",
    phone: "",
  });
  function addReference() {
    const name = refDraft.name.trim();
    if (!name) return;
    const head = refDraft.affiliation.trim() ? `${name}, ${refDraft.affiliation.trim()}` : name;
    const contact = [refDraft.email.trim(), refDraft.phone.trim()].filter(Boolean).join(" · ");
    const text = contact ? `${head} · ${contact}` : head;
    onChange(addManualEntry(cv, "references", text, newId("references")));
    setRefDraft({ name: "", affiliation: "", email: "", phone: "" });
  }

  return {
    drafts,
    setDrafts,
    addEntry,
    structDrafts,
    setStructField,
    structSelf,
    setStructSelf,
    structSelfName,
    setStructSelfName,
    structAuthors,
    addStructured,
    langDraft,
    setLangDraft,
    addLanguage,
    refDraft,
    setRefDraft,
    addReference,
  };
}

export type EntryDrafts = ReturnType<typeof useEntryDrafts>;
