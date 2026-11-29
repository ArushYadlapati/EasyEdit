"use client";

import { Button } from "@/components/ui/button";
import { addAdjustmentLayer } from "@/lib/editor/actions";
import { useEditor, useEditorStore } from "../context";
import { BuiltInSection } from "./built-in-section";

// The Built-in tab's layers: clips with no picture of their own, which change what is under them. The button adds an
// adjustment layer as the timeline's right-click and the search do.
export function LayersList() {
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.canEdit);
  return (
    <BuiltInSection title="Layers">
      <Button data-edit-control disabled={!canEdit} aria-label="Add adjustment layer" className="w-full justify-start" onClick={() => addAdjustmentLayer(store)}>
        Adjustment layer
      </Button>
      <p className="text-[13px] leading-5 text-ed-muted">Adds a layer at the playhead that changes everything under it: color, effects, a grade.</p>
    </BuiltInSection>
  );
}
