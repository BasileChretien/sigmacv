"use client";

import { useState } from "react";
import type { BulkFilter } from "@/lib/canonical/bulkCurate";
import type { CanonicalCv } from "@/lib/canonical/schema";

/**
 * One section at a time can be in bulk-selection mode: rows grow checkboxes,
 * a filter narrows the list, and the action bar applies Hide/Show/"not mine"/
 * view-exclude to the whole selection through the pure bulk ops. Drag and
 * per-row reorder are disabled while filtering (moving within a filtered
 * subset would be ambiguous).
 */
export default function useBulkSelection(cv: CanonicalCv, onChange: (next: CanonicalCv) => void) {
  const [bulkSectionId, setBulkSectionId] = useState<string | null>(null);
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set());
  const [bulkText, setBulkText] = useState("");
  const [bulkYearFrom, setBulkYearFrom] = useState("");
  const [bulkYearTo, setBulkYearTo] = useState("");
  const [bulkFlagged, setBulkFlagged] = useState(false);
  const bulkFilter: BulkFilter = {
    text: bulkText.trim() || undefined,
    yearFrom: /^\d{4}$/.test(bulkYearFrom) ? Number(bulkYearFrom) : undefined,
    yearTo: /^\d{4}$/.test(bulkYearTo) ? Number(bulkYearTo) : undefined,
    flaggedOnly: bulkFlagged || undefined,
  };
  const enterBulk = (sectionId: string) => {
    setBulkSectionId(sectionId);
    setBulkSelected(new Set());
    setBulkText("");
    setBulkYearFrom("");
    setBulkYearTo("");
    setBulkFlagged(false);
  };
  const exitBulk = () => {
    setBulkSectionId(null);
    setBulkSelected(new Set());
  };
  /** Apply a bulk op to the current selection, then clear the selection. */
  const applyToSelection = (fn: (doc: CanonicalCv, ids: string[]) => CanonicalCv) => {
    const ids = [...bulkSelected];
    if (ids.length === 0) return;
    onChange(fn(cv, ids));
    setBulkSelected(new Set());
  };

  return {
    bulkSectionId,
    bulkSelected,
    setBulkSelected,
    bulkText,
    setBulkText,
    bulkYearFrom,
    setBulkYearFrom,
    bulkYearTo,
    setBulkYearTo,
    bulkFlagged,
    setBulkFlagged,
    bulkFilter,
    enterBulk,
    exitBulk,
    applyToSelection,
  };
}

export type BulkSelection = ReturnType<typeof useBulkSelection>;
