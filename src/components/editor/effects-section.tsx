"use client";

import { useEffect, useRef, useState } from "react";
import { SWATCH_BOX } from "@/components/ui/cx";
import { Field } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/number-input";
import { Select } from "@/components/ui/select";
import { TextInput } from "@/components/ui/text-input";
import { Toggle } from "@/components/ui/toggle";
import {
  ANIMATION_BY,
  ANIMATION_IN,
  ANIMATION_ORDER,
  ANIMATION_OUT,
  DIRECTIONS,
  EMPHASIS_FIELDS,
  FROM_FIELDS,
  SHINE_FIELDS,
  TRANSITION_KINDS,
  animationOps,
  clampEffectFrames,
  emphasisOps,
  emphasisOptions,
  emphasisPercent,
  fromShown,
  movesPieces,
  movesText,
  overlapPercent,
  pickAnimation,
  pickEmphasis,
  pickTransition,
  shineOps,
  shineShown,
  shineStart,
  transitionOps,
  withAnimationBy,
  withEmphasisPercent,
  withFromShown,
  withOrder,
  withOverlapPercent,
  withShineColor,
  withShineShown,
} from "@/lib/editor/effect-fields";
import type { EditorStore } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { DEFAULT_DIP_COLOR, DEFAULT_HIGHLIGHT_COLOR, SHINE_DEFAULTS } from "@/lib/render/effects";
import type { AnimationBy, AnimationOrder, Emphasis, OpInput, Shine, TextAnimationIn, TextAnimationOut, TextClip, Transition } from "@/lib/timeline";
import { useEditor, useEditorStore } from "./context";

// type: a shape has nothing to blend from, so it is offered no crossfade.
type Transitioned = Parameters<typeof transitionOps>[0] & { type?: string };

const HEX = /^#[0-9a-f]{6}$/i;
const CAPTION = "text-xs font-medium text-ed-muted";
const HINT = "text-[13px] leading-5 text-ed-muted";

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
  const current = (side === "in" ? clip.transitionIn : clip.transitionOut) ?? null;
  const title = side === "in" ? "In" : "Out";
  const set = (next: Transition | null) => send(store, transitionOps(clip, side, next), "transition");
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
          {TRANSITION_KINDS.filter((k) => (side === "in" ? k.in : k.out) && (k.value !== "crossfade" || clip.type !== "shape")).map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      {current && (
        <div className="grid grid-cols-2 gap-2">
          <LengthField label={`${title} length`} frames={current.frames} fps={fps} canEdit={canEdit} onCommit={(frames) => set({ ...current, frames })} />
          {(current.kind === "slide" || current.kind === "whip") && (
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
          {current.kind === "dip" && (
            <EffectColor label={`${title} color`} value={current.color ?? DEFAULT_DIP_COLOR} canEdit={canEdit} onCommit={(color) => set({ ...current, color })} />
          )}
        </div>
      )}
    </div>
  );
}

// Video and image clips, and visual slots (the clip that fills one keeps its transitions).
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

// A text's way in or out: its preset and length, what it moves (the whole text, or each line, word or letter in
// turn, with how much they overlap and in what order), and for Custom the state the text travels from, or to.
function AnimationSide({ clip, side, canEdit, fps }: { clip: TextClip; side: "in" | "out"; canEdit: boolean; fps: number }) {
  const store = useEditorStore();
  const current = (side === "in" ? clip.animationIn : clip.animationOut) ?? null;
  const options = side === "in" ? ANIMATION_IN : ANIMATION_OUT;
  const title = side === "in" ? "In" : "Out";
  // Every change sends the whole animation, because the project replaces it whole.
  const set = (next: TextAnimationIn | TextAnimationOut | null) => send(store, animationOps(clip, side, next), "text animation");
  const pieces = movesPieces(current) && (current.by ?? "clip") !== "clip";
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
            set(preset === "" ? null : pickAnimation(current, preset as TextAnimationIn["preset"], fps));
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
        <div className="grid grid-cols-2 gap-2">
          <LengthField label={`${title} length`} frames={current.frames} fps={fps} canEdit={canEdit} onCommit={(frames) => set({ ...current, frames })} />
          {movesPieces(current) && (
            <Field label="Animate">
              <Select
                aria-label={`${title} animate`}
                data-edit-control
                disabled={!canEdit}
                value={current.by ?? "clip"}
                onChange={(event) => set(withAnimationBy(current, event.target.value as AnimationBy))}
              >
                {ANIMATION_BY.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      )}
      {current && pieces && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Overlap">
            <NumberInput
              ariaLabel={`${title} overlap`}
              data-edit-control
              disabled={!canEdit}
              value={overlapPercent(current)}
              suffix="%"
              min={0}
              max={100}
              step={5}
              scrub={1}
              decimals={0}
              onCommit={(percent) => set(withOverlapPercent(current, percent))}
            />
          </Field>
          <Field label="Order">
            <Select
              aria-label={`${title} order`}
              data-edit-control
              disabled={!canEdit}
              value={current.order ?? "forward"}
              onChange={(event) => set(withOrder(current, event.target.value as AnimationOrder))}
            >
              {ANIMATION_ORDER.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {current?.preset === "custom" && (
        <div className="flex flex-col gap-1">
          <span className={CAPTION}>{side === "in" ? "Starts from" : "Ends at"}</span>
          <div className="grid grid-cols-3 gap-2">
            {FROM_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <NumberInput
                  ariaLabel={`${title} ${f.label.toLowerCase()}`}
                  data-edit-control
                  disabled={!canEdit}
                  value={fromShown(current.from ?? {}, f.key)}
                  suffix={f.suffix}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  scrub={1}
                  decimals={0}
                  onCommit={(typed) => set(withFromShown(current, f.key, typed))}
                />
              </Field>
            ))}
          </div>
          <p className={HINT}>X and Y are in percent of the font size: 100% is one font size to the right, or down.</p>
        </div>
      )}
    </div>
  );
}

// A band of light that crosses the text's letters: a switch, then when it starts, how long a crossing takes, how
// often it comes back, and how it looks.
function ShineGroup({ clip, canEdit, fps }: { clip: TextClip; canEdit: boolean; fps: number }) {
  const store = useEditorStore();
  const shine = clip.shine ?? null;
  const set = (next: Shine | null) => send(store, shineOps(clip, next), "shine");
  return (
    <div className="flex flex-col gap-2">
      <Toggle label="Shine" data-edit-control checked={shine !== null} disabled={!canEdit} onChange={(on) => set(on ? shineStart(clip, fps) : null)} />
      {shine && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {SHINE_FIELDS.map((f) => {
              const timed = f.suffix === "s";
              return (
                <Field key={f.key} label={f.label}>
                  <NumberInput
                    ariaLabel={`Shine ${f.label.toLowerCase()}`}
                    data-edit-control
                    disabled={!canEdit}
                    value={shineShown(shine, f.key, fps)}
                    suffix={f.suffix}
                    min={f.min}
                    max={f.key === "frames" ? LIMITS.effectFramesMax / fps : f.max}
                    step={f.step}
                    scrub={timed ? 1 / fps : 1}
                    decimals={timed ? 2 : 0}
                    onCommit={(typed) => set(withShineShown(shine, f.key, typed, fps))}
                  />
                </Field>
              );
            })}
          </div>
          <EffectColor label="Shine color" value={shine.color ?? SHINE_DEFAULTS.color} canEdit={canEdit} onCommit={(color) => set(withShineColor(shine, color))} />
          <p className={HINT}>A band of light crosses the letters. It starts that long after the clip does; set Repeat every to 0 for one crossing.</p>
        </>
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
      <ShineGroup clip={clip} canEdit={canEdit} fps={fps} />
    </div>
  );
}
