"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/limits";
import { notesWithTheme, THEMES, type Theme } from "@/lib/style/themes";
import type { Style, StylePatch } from "@/lib/style/types";
import { STYLE_PROFILE_KEYS, isSetValue } from "@/lib/style/types";

const W = {
  heading: "Start from a theme",
  intro: "Pick a starting style, then make it yours: add your own videos above, or change any field below.",
  use: "Use",
  replace: (name: string) => `Use ${name}? It replaces the fields it sets. Your videos, links and notes stay.`,
  yes: "Replace",
  cancel: "Cancel",
  saving: "Saving…",
  unsavedFirst: "Save or undo your changes below first.",
  done: (name: string) => `${name} is your style now. Change anything below.`,
} as const;

// Whether a style already has fields of its own that a theme would write over.
const hasFields = (style: Style) => STYLE_PROFILE_KEYS.some((key) => isSetValue(style.profile[key]));

// The Style page's row of built-in themes. Picking one saves its fields over the style's and adds its notes after the
// style's own, as one change; a style with fields of its own asks first. Off while the form below has unsaved changes,
// which picking would write over.
export function ThemeSection({
  spaceId,
  style,
  unsaved,
  save,
  onSaved,
}: {
  spaceId: string;
  style: Style;
  unsaved: boolean;
  save: (spaceId: string, patch: StylePatch) => Promise<Style>;
  onSaved: (style: Style) => void;
}): ReactNode {
  const headingId = useId();
  const [asking, setAsking] = useState<Theme | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  async function apply(theme: Theme) {
    setAsking(null);
    setBusy(true);
    setSaid(null);
    try {
      const saved = await save(spaceId, { profile: theme.profile, notes: notesWithTheme(style.notes, theme, LIMITS.styleNotesChars) });
      onSaved(saved);
      setSaid({ ok: true, text: W.done(theme.name) });
    } catch (error) {
      setSaid({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <h2 id={headingId} className="text-sm font-semibold text-ed-text">
        {W.heading}
      </h2>
      <p className="text-[13px] leading-5 text-ed-muted">{W.intro}</p>
      <ul className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
        {THEMES.map((theme) => (
          <li key={theme.id} className="flex min-w-0 flex-col gap-2 rounded-md border border-ed-line bg-ed-raised p-3">
            <p className="text-[13px] font-semibold text-ed-text">{theme.name}</p>
            <p className="flex-1 text-[12px] leading-5 text-ed-muted">{theme.blurb}</p>
            <div>
              <Button size="sm" disabled={busy || unsaved} aria-label={`${W.use} ${theme.name}`} onClick={() => (hasFields(style) ? setAsking(theme) : apply(theme))}>
                {W.use}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {unsaved && <p className="text-[12px] text-ed-muted">{W.unsavedFirst}</p>}
      {asking && (
        <div role="alertdialog" aria-label={W.replace(asking.name)} className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-ed-line bg-ed-raised p-3">
          <p className="min-w-0 flex-1 basis-56 text-[13px] text-ed-text">{W.replace(asking.name)}</p>
          <Button size="sm" variant="primary" onClick={() => apply(asking)}>
            {W.yes}
          </Button>
          <Button size="sm" onClick={() => setAsking(null)}>
            {W.cancel}
          </Button>
        </div>
      )}
      {busy && <p className="text-[12px] text-ed-muted">{W.saving}</p>}
      {said && (
        <p role="status" className={`text-[12px] ${said.ok ? "text-ed-muted" : "text-ed-danger"}`}>
          {said.text}
        </p>
      )}
    </section>
  );
}
