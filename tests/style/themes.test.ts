import { describe, expect, it } from "vitest";
import { LIMITS } from "@/lib/limits";
import { notesWithTheme, themeById, THEMES } from "@/lib/style/themes";
import { StyleNotes, StyleProfile } from "@/lib/style/types";

describe("built-in themes", () => {
  it("are each a style a space could save: every field checks, the notes fit", () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(6);
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    for (const theme of THEMES) {
      expect(StyleProfile.safeParse(theme.profile).success, theme.id).toBe(true);
      expect(StyleNotes.safeParse(theme.notes).success, theme.id).toBe(true);
      expect(theme.profile.summary, theme.id).toBeTruthy();
      expect(theme.profile.pace, theme.id).toBeTruthy();
      expect(theme.blurb.length, theme.id).toBeLessThanOrEqual(90);
    }
    expect(themeById("cinematic")?.name).toBe("Cinematic");
    expect(themeById("nope")).toBeUndefined();
  });

  it("put their notes after a space's own, once, and within the limit", () => {
    const theme = THEMES[0];
    expect(notesWithTheme("", theme, LIMITS.styleNotesChars)).toBe(theme.notes);
    const both = notesWithTheme("We never use emojis.", theme, LIMITS.styleNotesChars);
    expect(both).toBe(`We never use emojis.\n\n${theme.name}: ${theme.notes}`);
    expect(notesWithTheme(both, theme, LIMITS.styleNotesChars)).toBe(both);
    expect(notesWithTheme("x".repeat(1990), theme, LIMITS.styleNotesChars).length).toBeLessThanOrEqual(LIMITS.styleNotesChars);
  });
});
