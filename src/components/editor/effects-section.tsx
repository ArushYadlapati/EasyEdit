"use client";

import { useEffect, useRef, useState } from "react";
import { SWATCH_BOX } from "@/components/ui/cx";
import { Field } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/number-input";
import { Select } from "@/components/ui/select";
import { TextInput } from "@/components/ui/text-input";
import {
  ANIMATION_IN,
  ANIMATION_OUT,
  CUSTOM_CURVE,
  DIRECTIONS,
  EASES,
  EMPHASIS_FIELDS,
  FROM_FIELDS,
  SPIN_WAYS,
  animationOps,
  clampEffectFrames,
  defaultEffectFrames,
  emphasisOps,
  emphasisOptions,
  emphasisPercent,
  fromShown,
  goesAWay,
  hasSoftEdge,
  movesText,
  pickEmphasis,
  pickTransition,
  softnessPercent,
  transitionEase,
  transitionKinds,
  transitionOps,
  withEmphasisPercent,
  withFrom,
  withSoftness,
  withTransitionEase,
} from "@/lib/editor/effect-fields";
import { findClip, type EditorStore } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { DEFAULT_DIP_COLOR, DEFAULT_FLASH_COLOR, DEFAULT_HIGHLIGHT_COLOR } from "@/lib/render/effects";
import type { Emphasis, KeyframeCurve, OpInput, TextAnimationIn, TextAnimationOut, TextClip, Transition } from "@/lib/timeline";
import { useEditor, useEditorStore } from "./context";
import { EaseCurve } from "./ease-curve";
import { useLiveEdit } from "./use-live-edit";

// type: a shape has nothing to blend from, so it is offered no crossfade and no push.
type Transitioned = Parameters<typeof transitionOps>[0] & { type?: string };

const HEX = /^#[0-9a-f]{6}$/i;
const CAPTION = "text-xs font-medium text-ed-muted";

function Heading({ children }: { children: string }) {
  return <h2 className="text-sm leading-5 font-semibold text-ed-text">{children}</h2>;
}

// The length is shown in seconds, like Timing, and kept in frames.
function LengthField({ label, frames, fps, canEdit, onCommit }: { label: string; frames: number; fps: number; canEdit: boolean; onCommit(frames: number): void }) {
  return (
    <Field label={label}>
      <NumberInput
        ariaLabel={label}
        data-edit-control
        disabled={!canEdit}
        value={Number((frames / fps).toFixed(2))}
        suffix="s"
        min={1 / fps}
        max={LIMITS.effectFramesMax / fps}
        step={0.1}
        scrub={1 / fps}
        decimals={2}
        onCommit={(seconds) => onCommit(clampEffectFrames(seconds * fps))}
      />
    </Field>
  );
}

// The swatch saves when the picker closes (its change event, not each input event); the hex box on Enter or blur.
export function EffectColor(props: { label: string; value: string; canEdit: boolean; onCommit(color: string): void }) {
  // Keyed by the saved value, so the boxes start over when it changes.
  return <EffectColorBoxes key={props.value} {...props} />;
}

function EffectColorBoxes({ label, value, canEdit, onCommit }: { label: string; value: string; canEdit: boolean; onCommit(color: string): void }) {
  const swatch = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(value);
  useEffect(() => {
    const input = swatch.current;
    if (!input) return;
    const onChange = () => onCommit(input.value);
    input.addEventListener("change", onChange);
    return () => input.removeEventListener("change", onChange);
  });
  function save() {
    if (HEX.test(typed)) onCommit(typed.toLowerCase());
    else setTyped(value);
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={CAPTION}>{label}</span>
      <div className="flex min-w-0 gap-2">
        <input
          ref={swatch}
          type="color"
          aria-label={label}
          data-edit-control
          disabled={!canEdit}
          defaultValue={HEX.test(value) ? value : "#000000"}
          className={SWATCH_BOX}
        />
        <TextInput
          aria-label={`${label} hex`}
          data-edit-control
          disabled={!canEdit}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          className="font-mono"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
          }}
        />
      </div>
    </div>
  );
}

function send(store: EditorStore, ops: OpInput[], label: string) {
  if (ops.length > 0) store.getState().edit(ops, label);
}

function TransitionSide({ clip, side, canEdit, fps }: { clip: Transitioned; side: "in" | "out"; canEdit: boolean; fps: number }) {
  const store = useEditorStore();
  const live = useLiveEdit(store, "transition");
  const current = (side === "in" ? clip.transitionIn : clip.transitionOut) ?? null;
  const title = side === "in" ? "In" : "Out";
  const set = (next: Transition | null) => send(store, transitionOps(clip, side, next), "transition");
  // A drag of the curve is worked out against the clip as saved now, not against what the drag is showing.
  const curveOps = (curve: KeyframeCurve): OpInput[] | null => {
    const saved = findClip(store.getState().doc, clip.id)?.clip as Transitioned | undefined;
    const now = saved && (side === "in" ? saved.transitionIn : saved.transitionOut);
    return saved && now ? transitionOps(saved, side, { ...now, curve }) : null;
  };
  const ease = current ? transitionEase(current) : "";
  return (
    <div className="flex flex-col gap-2">
      <Field label={title}>
        <Select
          aria-label={`Transition ${side}`}
          data-edit-control
          disabled={!canEdit}
          value={current?.kind ?? ""}
          onChange={(event) => {
            const kind = event.target.value;
            set(kind === "" ? null : pickTransition(current, kind as Transition["kind"], fps));
          }}
        >
          <option value="">None</option>
          {/* A shape and a light have no picture to blend from the clip before, so no crossfade and no push. */}
          {transitionKinds(side, clip.type).map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      {current && (
        <div className="grid grid-cols-2 gap-2">
          <LengthField label={`${title} length`} frames={current.frames} fps={fps} canEdit={canEdit} onCommit={(frames) => set({ ...current, frames })} />
          {goesAWay(current) && (
            <Field label={`${title} direction`}>
              <Select
                data-edit-control
                disabled={!canEdit}
                value={current.direction ?? "left"}
                onChange={(event) => set({ ...current, direction: event.target.value as NonNullable<Transition["direction"]> })}
              >
                {DIRECTIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {current.kind === "spin" && (
            <Field label={`${title} direction`}>
              <Select
                data-edit-control
                disabled={!canEdit}
                value={current.direction === "left" ? "left" : "right"}
                onChange={(event) => {
                  // Clockwise is a spin's own way, kept as no direction at all.
                  const next: Transition = { ...current };
                  delete next.direction;
                  set(event.target.value === "left" ? { ...next, direction: "left" } : next);
                }}
              >
                {SPIN_WAYS.map((way) => (
                  <option key={way.value} value={way.value}>
                    {way.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {current.kind === "dip" && (
            <EffectColor label={`${title} color`} value={current.color ?? DEFAULT_DIP_COLOR} canEdit={canEdit} onCommit={(color) => set({ ...current, color })} />
          )}
          {current.kind === "flash" && (
            <EffectColor label={`${title} color`} value={current.color ?? DEFAULT_FLASH_COLOR} canEdit={canEdit} onCommit={(color) => set({ ...current, color })} />
          )}
          {hasSoftEdge(current) && (
            <Field label={`${title} softness`}>
              <NumberInput
                ariaLabel={`${title} softness`}
                data-edit-control
                disabled={!canEdit}
                value={softnessPercent(current)}
                suffix="%"
                min={0}
                max={100}
                step={5}
                scrub={1}
                decimals={0}
                onCommit={(percent) => set(withSoftness(current, percent))}
              />
            </Field>
          )}
          <Field label={`${title} ease`}>
            <Select
              title="Easing shapes how the transition travels through its length"
              data-edit-control
              disabled={!canEdit}
              value={ease}
              onChange={(event) => set(withTransitionEase(current, event.target.value))}
            >
              <option value="">Default</option>
              {EASES.map((e) => (
                <option key={e.value} value={e.value}>
                  {e.label}
                </option>
              ))}
              <option value={CUSTOM_CURVE}>Custom curve</option>
              {/* Not offered, but an agent may set it; shown as it is rather than as Default. */}
              {ease === "hold" && <option value="hold">Hold</option>}
            </Select>
          </Field>
        </div>
      )}
      {current?.kind === "custom" && (
        <div role="group" aria-label={side === "in" ? "Where it starts" : "Where it ends"} className="flex flex-col gap-1">
          <span className={CAPTION}>{side === "in" ? "Starts from" : "Ends at"}</span>
          <div className="grid grid-cols-2 gap-2">
            {FROM_FIELDS.map((field) => (
              <Field key={field.key} label={field.label}>
                <NumberInput
                  ariaLabel={`${title} ${field.label.toLowerCase()}`}
                  data-edit-control
                  disabled={!canEdit}
                  value={fromShown(current, field.key)}
                  suffix={field.suffix}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  scrub={1}
                  decimals={1}
                  onCommit={(typed) => set(withFrom(current, field.key, typed))}
                />
              </Field>
            ))}
          </div>
        </div>
      )}
      {current?.curve && (
        <EaseCurve
          label={`${title} ease curve`}
          curve={current.curve}
          canEdit={canEdit}
          onPreview={(curve) => live.preview(curveOps(curve))}
          onEnd={live.finish}
          onCommit={(curve) => send(store, curveOps(curve) ?? [], "transition")}
        />
      )}
    </div>
  );
}

// Video and image clips, shapes and lights, and visual slots (the clip that fills one keeps its transitions).
export function TransitionsSection({ clip }: { clip: Transitioned }) {
  const canEdit = useEditor((s) => s.canEdit);
  const fps = useEditor((s) => s.doc.fps);
  return (
    <div className="flex flex-col gap-2">
      <Heading>Transitions</Heading>
      <TransitionSide clip={clip} side="in" canEdit={canEdit} fps={fps} />
      <TransitionSide clip={clip} side="out" canEdit={canEdit} fps={fps} />
    </div>
  );
}

function AnimationSide({ clip, side, canEdit, fps }: { clip: TextClip; side: "in" | "out"; canEdit: boolean; fps: number }) {
  const store = useEditorStore();
  const current = (side === "in" ? clip.animationIn : clip.animationOut) ?? null;
  const options = side === "in" ? ANIMATION_IN : ANIMATION_OUT;
  const title = side === "in" ? "In" : "Out";
  return (
    <div className="flex flex-col gap-2">
      <Field label={title}>
        <Select
          aria-label={`Transition ${side}`}
          data-edit-control
          disabled={!canEdit}
          value={current?.preset ?? ""}
          onChange={(event) => {
            const preset = event.target.value;
            const next = preset === "" ? null : { preset, frames: current?.frames ?? defaultEffectFrames(fps) };
            send(store, animationOps(clip, side, next as TextAnimationIn | TextAnimationOut | null), "text animation");
          }}
        >
          <option value="">None</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>
      {current && (
        <LengthField
          label={`${title} length`}
          frames={current.frames}
          fps={fps}
          canEdit={canEdit}
          onCommit={(frames) => send(store, animationOps(clip, side, { ...current, frames } as TextAnimationIn | TextAnimationOut), "text animation")}
        />
      )}
    </div>
  );
}

// Text clips.
export function AnimationSection({ clip }: { clip: TextClip }) {
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.canEdit);
  const fps = useEditor((s) => s.doc.fps);
  const emphasis = clip.emphasis ?? null;
  const setEmphasis = (next: Emphasis | null) => send(store, emphasisOps(clip, next), "text animation");
  return (
    <div className="flex flex-col gap-2">
      <Heading>Transitions</Heading>
      <AnimationSide clip={clip} side="in" canEdit={canEdit} fps={fps} />
      <AnimationSide clip={clip} side="out" canEdit={canEdit} fps={fps} />
      <Field label="Emphasis" hint={emphasis?.preset === "highlight_word" ? "No longer offered: it lights the words on a timer, not as they're said. Captions follow speech." : undefined}>
        <Select
          data-edit-control
          disabled={!canEdit}
          value={emphasis?.preset ?? ""}
          onChange={(event) => {
            const preset = event.target.value;
            setEmphasis(preset === "" ? null : pickEmphasis(emphasis, preset as Emphasis["preset"]));
          }}
        >
          <option value="">None</option>
          {emphasisOptions(emphasis?.preset).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>
      {movesText(emphasis) && (
        <div className="grid grid-cols-2 gap-2">
          {EMPHASIS_FIELDS.map(({ key, label, range }) => (
            <Field key={key} label={label}>
              <NumberInput
                ariaLabel={`Emphasis ${label.toLowerCase()}`}
                data-edit-control
                disabled={!canEdit}
                value={emphasisPercent(emphasis, key)}
                suffix="%"
                min={range.min * 100}
                max={range.max * 100}
                step={5}
                scrub={1}
                decimals={0}
                onCommit={(percent) => setEmphasis(withEmphasisPercent(emphasis, key, percent))}
              />
            </Field>
          ))}
        </div>
      )}
      {emphasis?.preset === "highlight_word" && (
        <EffectColor label="Highlight color" value={emphasis.color ?? DEFAULT_HIGHLIGHT_COLOR} canEdit={canEdit} onCommit={(color) => setEmphasis({ ...emphasis, color })} />
      )}
    </div>
  );
}
