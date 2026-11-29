"use client";

import type { PanelProps } from "../media/media-tab";
import { LayersList } from "./layers-list";
import { LightsList } from "./lights-list";
import { SoundsList } from "./sounds-list";

// The left panel's Built-in tab: what the editor brings itself, with no file behind it. Each kind has a section of
// its own, in a file of its own.
export function BuiltInTab({ panel }: { panel: PanelProps }) {
  return (
    <div {...panel} className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex flex-col gap-5 p-3">
        <LayersList />
        <LightsList />
        <SoundsList />
      </div>
    </div>
  );
}
