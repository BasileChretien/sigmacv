"use client";

import { itemEntryUrl } from "@/lib/canonical/schema";
import { ui } from "@/lib/i18n/ui";
import type { ItemRowProps } from "./types";

/**
 * The entry's own link — ORCID records one per activity (a team page, a society's
 * member listing, an award announcement). Shown beside the entry on the CV; reverts to
 * the source URL when cleared. It sits inside the structured "Edit details" panel where
 * there is one, and in a panel of its own otherwise (Awards, and any entry whose whole
 * line the owner rewrote).
 */
export default function EntryLinkField({
  item,
  locale,
  onSetEntryUrl,
}: Pick<ItemRowProps, "item" | "locale"> & {
  onSetEntryUrl: (url: string) => void;
}) {
  const u = ui(locale);
  return (
    <div className="cv-item-edit-wrap">
      <input
        className="cv-item-edit"
        type="url"
        inputMode="url"
        maxLength={2048}
        value={itemEntryUrl(item) ?? ""}
        onChange={(e) => onSetEntryUrl(e.target.value)}
        placeholder={u.entryUrlAria}
        aria-label={u.entryUrlAria}
      />
      {item.meta.entryUrlOverride !== undefined ? (
        <button
          type="button"
          className="icon-btn cv-item-revert"
          onClick={() => onSetEntryUrl("")}
          title={u.revertToSourceHint}
          aria-label={u.revertToSource}
        >
          ↺
        </button>
      ) : null}
    </div>
  );
}
