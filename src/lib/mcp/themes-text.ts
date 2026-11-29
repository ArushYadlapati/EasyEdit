import { THEMES } from "@/lib/style/themes";

// get_editing_guide's topic "themes": the built-in starting styles, each as the fields and notes save_style takes, so
// an agent can offer one to someone with no style yet, or edit in one's spirit when asked ("make it cinematic").
export const THEMES_TOPIC = "themes";

export function themesText(): string {
  const lines = [
    "# Themes: built-in starting styles",
    "",
    "A theme is a ready-made style: the same fields and notes a space's Style keeps. People pick one on their space's Style page (Settings → Style), then make it theirs by adding their own videos, links and projects or changing fields.",
    "- Someone with no style who asks for a look (\"make it cinematic\", \"hype edit\"): follow that theme's fields and notes for this edit. Offer to save it as their style; save only after they agree.",
    "- To save one: save_style with the space, the theme's profile as profile, and its notes after the space's own notes (read the style first; notes replace what is saved).",
    "- A space's own Style comes first. A theme never overrides what the space saved unless the person asks.",
    "",
  ];
  for (const theme of THEMES) {
    lines.push(`## ${theme.name} (${theme.id})`, theme.blurb, `profile: ${JSON.stringify(theme.profile)}`, `notes: ${theme.notes}`, "");
  }
  return lines.join("\n").trimEnd();
}
