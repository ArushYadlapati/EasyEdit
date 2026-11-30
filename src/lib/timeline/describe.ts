import { NO_FX } from "@/lib/audio/clean-dsp";
import { docCues } from "@/lib/captions/cues";
import { bandsSet } from "@/lib/color/grade";
import { graphemes } from "@/lib/text";
import { ADJUST_KEYS, isAdjusted } from "./adjust";
import { captionStyleOf } from "./captions";
import { NO_STRETCH, docDuration, isCropped, mixVolume, safeAreaOf, stretchOf } from "./presets";
import { KEYFRAME_PROPS } from "./keyframes";
import { nestClips, nestLength } from "./nest";
import { shapeToolOf } from "./shapes";
import { LIGHT_DEFAULTS } from "./lights";
import { CAMERA_IN_DEFAULT, DEPTH_DEFAULT, depthOf, takesDepth } from "./camera";
import { TEXT_EXTRA_KEYS, TEXT_STYLE_DEFAULTS } from "./text-style";
import { isColorClip } from "./types";
import type { CameraClip, Clip, ColorBands, Emphasis, Grade, Keyframe, KeyframeProp, LightClip, MediaClip, NestClip, ShapeClip, Slot, TextAnimationIn, TextAnimationOut, TextStyle, Track, TimelineDoc, Transform, Transition } from "./types";

const TEXT_PREVIEW_CHARS = 40;

export function framesToSeconds(f: number, fps: number): string {
  return (f / fps).toFixed(2);
}

const ESCAPES: Record<string, string> = {
  "\\": "\\\\",
  '"': '\\"',
  "\n": "\\n",
  "\r": "\\r",
  "\t": "\\t",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

export function escapeQuoted(text: string): string {
  return text.replace(/[\\"\n\r\t\u2028\u2029]/g, (ch) => ESCAPES[ch]);
}

function describeText(text: string): string {
  const flat = text.replace(/\r\n|\r|\n/g, " ");
  const chars = graphemes(flat);
  const shown = chars.length > TEXT_PREVIEW_CHARS ? `${chars.slice(0, TEXT_PREVIEW_CHARS).join("")}…` : flat;
  return escapeQuoted(shown);
}

// " slot=name" and, when there is one, the hint in quotes. Empty for a clip with no slot, so older docs read the same.
function slotSuffix(slot: Slot | undefined): string {
  if (!slot) return "";
  return ` slot=${slot.name}${slot.hint ? ` "${describeText(slot.hint)}"` : ""}`;
}

// The words inside these tokens are enum values, hex colours and numbers, never user text, so they need no escaping.
// After the kind comes what it is set to: a slide's or whip's direction, a dip's or flash's colour, a spin's direction
// when it turns anticlockwise, and a custom one's far end as the JSON its `from` takes. Then how it travels when that
// is not the kind's own way, written as a keyframe's is: ~ease, or ~curve(x1 y1 x2 y2) for the four numbers of `curve`.
function transitionToken(t: Transition): string {
  let detail = "";
  if (t.kind === "slide" || t.kind === "whip" || t.kind === "wipe" || t.kind === "push") detail = `-${t.direction ?? "left"}`;
  else if (t.kind === "dip") detail = `-${t.color ?? "#000000"}`;
  else if (t.kind === "flash") detail = `-${t.color ?? "#ffffff"}`;
  else if (t.kind === "spin" && t.direction === "left") detail = "-left";
  else if (t.kind === "custom") detail = JSON.stringify(t.from ?? {});
  // A wipe's or an iris's softness, when it has one of its own, as a patch takes it.
  if (t.softness !== undefined) detail += JSON.stringify({ softness: t.softness });
  const travel = t.curve ? `~curve(${t.curve.join(" ")})` : t.ease ? `~${t.ease}` : "";
  return `${t.kind}${detail}${travel}`;
}

// The preset, then what it is set to apart from its own look: a highlight's colour, or a shake's or pulse's amount and
// speed (factors, as update_clip takes them; 1 is left out).
function emphasisToken(e: Emphasis): string {
  if (e.preset === "highlight_word") return `${e.preset} ${e.color ?? "#FFD400"}`;
  let out: string = e.preset;
  if ((e.amount ?? 1) !== 1) out += ` amount ${e.amount}`;
  if ((e.speed ?? 1) !== 1) out += ` speed ${e.speed}`;
  return out;
}

// One property's keyframes, at:value~ease each, so a list can be patched back whole with only one keyframe changed.
// Linear, the default, is left out.
function keyframeList(clip: Clip, prop: KeyframeProp): string {
  const keys = clip.keyframes?.[prop] ?? [];
  // A hand-shaped curve is its four numbers, as a patch gives them in `curve`.
  const shape = (k: Keyframe) => (k.curve && k.ease !== "hold" ? `~curve(${k.curve.join(" ")})` : k.ease && k.ease !== "linear" ? `~${k.ease}` : "");
  return keys.map((k) => `${k.at}:${Number(k.value.toFixed(4))}${shape(k)}`).join(",");
}

// The eight colours' changes that change the picture, as a patch gives them: each colour that has a number off 0,
// with those numbers. Null when there is none.
function colorsSet(colors: ColorBands | undefined): ColorBands | null {
  const set = bandsSet(colors);
  return Object.keys(set).length > 0 ? set : null;
}

// A grade's parts that change the picture, as the JSON an update_clip patch takes: a wheel off its rest, a curve with
// points, the colours of the eight that are changed, a look-up table's id and how much of it when that is not all.
function gradeToken(grade: Grade | undefined): string {
  if (!grade) return "";
  const set: Record<string, unknown> = {};
  for (const key of ["lift", "gamma", "gain"] as const) {
    const wheel = grade[key];
    if (wheel && (wheel.x !== 0 || wheel.y !== 0 || wheel.level !== 0)) set[key] = wheel;
  }
  for (const key of ["curve", "curveR", "curveG", "curveB"] as const) if ((grade[key]?.length ?? 0) > 0) set[key] = grade[key];
  const colors = colorsSet(grade.colors);
  if (colors) set.colors = colors;
  if (grade.lut != null) {
    set.lut = grade.lut;
    if ((grade.lutAmount ?? 1) !== 1) set.lutAmount = grade.lutAmount;
  }
  return Object.keys(set).length > 0 ? ` grade=${JSON.stringify(set)}` : "";
}

// A text animation: its preset and length, then whatever else it sets (what moves, the overlap, the order, the ease,
// a custom one's state) as the JSON keys an update_clip takes beside them. One that sets nothing else prints as it
// always did.
function animationToken(a: TextAnimationIn | TextAnimationOut, fps: number): string {
  const { preset, frames, ...rest } = a;
  const set = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined));
  return `${preset} ${framesToSeconds(frames, fps)}s${Object.keys(set).length > 0 ? ` ${JSON.stringify(set)}` : ""}`;
}

function describeEffects(clip: Clip, fps: number, detail: boolean): string {
  let out = "";
  if (clip.type === "text") {
    if (clip.animationIn) out += ` anim-in=${animationToken(clip.animationIn, fps)}`;
    if (clip.animationOut) out += ` anim-out=${animationToken(clip.animationOut, fps)}`;
    if (clip.emphasis) out += ` emphasis=${emphasisToken(clip.emphasis)}`;
    // A band of light across its letters, whole, as update_clip takes it.
    if (clip.shine) out += ` shine=${JSON.stringify(clip.shine)}`;
    // The stretches of its words with a look of their own, as update_clip takes them.
    if (detail && clip.spans && clip.spans.length > 0) out += ` spans=${JSON.stringify(clip.spans)}`;
  } else if (clip.type !== "adjustment" && clip.type !== "camera") {
    if (clip.transitionIn) out += ` in=${transitionToken(clip.transitionIn)} ${framesToSeconds(clip.transitionIn.frames, fps)}s`;
    if (clip.transitionOut) out += ` out=${transitionToken(clip.transitionOut)} ${framesToSeconds(clip.transitionOut.frames, fps)}s`;
  }
  if ((clip.type === "video" || clip.type === "audio") && clip.pan) out += ` pan=${clip.pan}`;
  if ((clip.type === "video" || clip.type === "audio") && clip.sound) {
    // A part at the value it has when never set says nothing: off, or an echo's time and a room's size as usual.
    const set = Object.entries(clip.sound).filter(([key, value]) => value !== NO_FX[key as keyof typeof NO_FX]).map(([key, value]) => `"${key}":${value}`);
    if (set.length > 0) out += ` sound={${set.join(",")}}`;
  }
  if (isColorClip(clip) && isAdjusted(clip.adjust)) {
    const set = ADJUST_KEYS.filter((key) => (clip.adjust?.[key] ?? 0) !== 0).map((key) => `"${key}":${clip.adjust![key]}`);
    out += ` adjust={${set.join(",")}}`;
  }
  if (isColorClip(clip)) out += gradeToken(clip.grade);
  if (clip.type !== "placeholder" && clip.type !== "adjustment" && clip.blend && clip.blend !== "normal") out += ` blend=${clip.blend}`;
  // The share of a frame its shutter is open, as update_clip takes it; nothing for a clip with none.
  if (clip.type !== "placeholder" && clip.type !== "adjustment" && clip.type !== "caption" && clip.type !== "light" && clip.type !== "camera" && (clip.motionBlur ?? 0) > 0) out += ` motionBlur=${clip.motionBlur}`;
  // Its turns in depth and its eye, as update_clip takes them and an expect holds them; nothing for a clip with none. A
  // tilt with both turns 0 draws flat but is still said, so that what is said is what the clip has.
  const tilt = "tilt" in clip ? clip.tilt : null;
  if (tilt) out += ` tilt=${JSON.stringify(tilt)}`;
  // How near a camera's move takes it, as update_clip takes it; nothing for a clip at the depth leaving it out means. A
  // visual slot says the depth it keeps for what fills it.
  if ((takesDepth(clip) || clip.type === "placeholder") && depthOf(clip) !== DEPTH_DEFAULT) out += ` depth=${clip.depth}`;
  if ((clip.type === "video" || clip.type === "image") && (clip.rounding ?? 0) > 0) out += ` rounding=${clip.rounding}`;
  if ((clip.type === "video" || clip.type === "image") && clip.chroma) out += ` chroma=${JSON.stringify(clip.chroma)}`;
  if (isColorClip(clip) && clip.mask) out += ` mask=${JSON.stringify(clip.mask)}`;
  // Steadied: said, with how much larger it is drawn; the moves themselves are of no use to read.
  if (clip.type === "video" && clip.steady) out += ` steady(zoom ${clip.steady.zoom})`;
  // Smooth slow motion, as the patch that sets it. Said while it is on, whatever the clip's speed is now.
  if (clip.type === "video" && clip.frameBlend) out += " frameBlend=true";
  if (clip.group) out += ` group=${escapeQuoted(clip.group)}`;
  const keyed = KEYFRAME_PROPS.filter((p) => (clip.keyframes?.[p]?.length ?? 0) > 0);
  if (detail) for (const p of keyed) out += ` kf.${p}=${keyframeList(clip, p)}`;
  else if (keyed.length > 0) out += ` kf=${keyed.join(",")}`;
  return out;
}

// Every shape field that is set, as JSON-ish key=value pairs an update_clip patch can copy.
function describeShape(clip: ShapeClip): string {
  const keys = ["shape", "width", "height", "stroke", "strokeWidth", "dash", "fill", "radius", "heads", "head", "headSize", "bend", "points"] as const;
  return keys
    .filter((k) => clip[k] !== undefined && !(clip.shape === "arrow" && k === "height"))
    .map((k) => `${k}=${typeof clip[k] === "number" ? clip[k] : JSON.stringify(clip[k])}`)
    .join(" ");
}

// A light's own fields as key=value pairs an update_clip patch can copy: its kind, seed and colour always, and each
// of the others only when it is set to something other than what leaving it out means. `in` is in whole frames.
function describeLight(clip: LightClip): string {
  const keys = ["color2", "size", "density", "speed", "angle", "in"] as const;
  const set = keys.filter((k) => clip[k] !== undefined && clip[k] !== LIGHT_DEFAULTS[k]).map((k) => ` ${k}=${typeof clip[k] === "number" ? clip[k] : JSON.stringify(clip[k])}`);
  return `light="${clip.light}" seed=${clip.seed} color="${clip.color}"${set.join("")}`;
}

// A camera's move as an update_clip patch takes it: where it looks always, then its zoom and its roll when they are
// not at rest, then its shake as the JSON its `shake` takes, and how far into its shake it starts, in whole frames,
// when that is not 0. Its opacity, stretch, flips and crop are never used, so they are left out.
function describeCamera(clip: CameraClip): string {
  const t = clip.transform;
  let out = `x=${t.x} y=${t.y}`;
  if (t.scale !== 1) out += ` scale=${t.scale}`;
  if (t.rotation !== 0) out += ` rotation=${t.rotation}`;
  if (clip.shake) out += ` shake=${JSON.stringify(clip.shake)}`;
  if ((clip.in ?? CAMERA_IN_DEFAULT) !== CAMERA_IN_DEFAULT) out += ` in=${clip.in}`;
  return out;
}

// A sound fade is only worth a word when the clip has one, in frames as update_clip takes them.
function fadeSuffix(clip: MediaClip): string {
  return `${(clip.fadeIn ?? 0) > 0 ? ` fadeIn=${clip.fadeIn}` : ""}${(clip.fadeOut ?? 0) > 0 ? ` fadeOut=${clip.fadeOut}` : ""}`;
}

function describeClip(clip: Clip, fps: number): string {
  const range = `${framesToSeconds(clip.start, fps)}–${framesToSeconds(clip.start + clip.duration, fps)}s`;
  // The slot comes before the effects, on every kind of clip.
  if (clip.type === "placeholder") {
    return `  ${clip.id}  placeholder(${clip.accepts})  ${range}  ${slotSuffix(clip.slot).trimStart()}${describeEffects(clip, fps, false)}`;
  }
  if (clip.type === "text") {
    return `  ${clip.id}  text  ${range}  "${describeText(clip.text)}"${slotSuffix(clip.slot)}${describeEffects(clip, fps, false)}`;
  }
  if (clip.type === "shape") {
    return `  ${clip.id}  shape(${shapeToolOf(clip)})  ${range}  ${clip.stroke ?? clip.fill ?? ""}${describeEffects(clip, fps, false)}`;
  }
  // An adjustment layer changes everything under it; its opacity is how much.
  if (clip.type === "adjustment") return `  ${clip.id}  adjustment  ${range}  amount=${clip.transform.opacity}${describeEffects(clip, fps, false)}`;
  // A nest is several clips as one; what it holds is listed with the project's details.
  if (clip.type === "nest") return `  ${clip.id}  nest  ${range}  ${nestSummary(clip, fps)}${describeEffects(clip, fps, false)}`;
  // Captions of one file, shown while it lasts.
  if (clip.type === "caption") return `  ${clip.id}  caption  ${range}  asset=${clip.assetId}`;
  // A light draws itself: its kind and its colour say what.
  if (clip.type === "light") return `  ${clip.id}  light(${clip.light})  ${range}  ${clip.color}${describeEffects(clip, fps, false)}`;
  // A camera draws nothing: where it looks says what it does.
  if (clip.type === "camera") return `  ${clip.id}  camera  ${range}  ${describeCamera(clip)}${describeEffects(clip, fps, false)}`;
  return `  ${clip.id}  ${clip.type}  ${range}  asset=${clip.assetId} in=${framesToSeconds(clip.in, fps)}s speed=${clip.speed} vol=${clip.volume}${fadeSuffix(clip)}${captionsSuffix(clip)}${slotSuffix(clip.slot)}${describeEffects(clip, fps, false)}`;
}

// Scale, stretch, rotation, opacity and crop are only worth a word when they are not the defaults. Audio draws nothing, so its
// stretch and crop are left out.
function describeTransformChanges(t: Transform, type: Clip["type"]): string {
  let out = "";
  if (t.scale !== 1) out += ` scale=${t.scale}`;
  if (stretchOf(t) !== NO_STRETCH && type !== "audio") out += ` stretch=${stretchOf(t)}`;
  if (t.rotation !== 0) out += ` rotation=${t.rotation}`;
  if (t.opacity !== 1) out += ` opacity=${t.opacity}`;
  if (t.flipH && (type === "video" || type === "image")) out += " flipH=true";
  if (t.flipV && (type === "video" || type === "image")) out += " flipV=true";
  if (t.crop && isCropped(t.crop) && type !== "audio") {
    const { left, top, right, bottom } = t.crop;
    out += ` crop=${JSON.stringify({ left, top, right, bottom })}`;
  }
  return out;
}

// One value of a text's style as it is printed: text in quotes, a number or a switch as it is, and anything with
// parts of its own (a list, say) as the JSON an update_clip takes.
function lookValue(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  return typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
}

// The optional style fields a text sets to something other than their default, as style keys an update_clip takes.
function describeTextLook(style: TextStyle): string {
  const parts = TEXT_EXTRA_KEYS.flatMap((key) => {
    const value = style[key];
    return value === undefined || value === TEXT_STYLE_DEFAULTS[key] ? [] : [`${key}=${lookValue(value)}`];
  });
  return parts.length ? `  ${parts.join(" ")}` : "";
}

// What a nest holds and plays, in a few words: how many clips, the part of its own timeline it plays, how loud.
function nestSummary(clip: NestClip, fps: number): string {
  const count = nestClips(clip).length;
  const name = clip.name ? `"${escapeQuoted(clip.name)}" ` : "";
  return `${name}${count} ${count === 1 ? "clip" : "clips"} in=${framesToSeconds(clip.in, fps)}s of ${framesToSeconds(nestLength(clip), fps)}s vol=${clip.volume}`;
}

function describeClipInDetail(clip: Clip, fps: number): string {
  const range = `${framesToSeconds(clip.start, fps)}–${framesToSeconds(clip.start + clip.duration, fps)}s`;
  const frames = `frames ${clip.start}–${clip.start + clip.duration}`;
  const head = `  ${clip.id}  ${clip.type}  ${range}  ${frames}`;
  const t = clip.transform;
  if (clip.type === "placeholder") {
    return `  ${clip.id}  placeholder(${clip.accepts})  ${range}  ${frames}  ${slotSuffix(clip.slot).trimStart()}${describeEffects(clip, fps, true)}`;
  }
  if (clip.type === "text") {
    const s = clip.style;
    return (
      `${head}  "${escapeQuoted(clip.text)}"` +
      `  font="${escapeQuoted(s.fontFamily)}" size=${s.fontSize} weight=${s.fontWeight} color="${escapeQuoted(s.color)}" align=${s.align} x=${t.x} y=${t.y}` +
      describeTextLook(s) +
      describeTransformChanges(t, clip.type) +
      slotSuffix(clip.slot) +
      describeEffects(clip, fps, true)
    );
  }
  if (clip.type === "shape") return `${head}  ${describeShape(clip)}  x=${t.x} y=${t.y}` + describeTransformChanges(t, clip.type) + describeEffects(clip, fps, true);
  if (clip.type === "adjustment") return `${head}  amount=${t.opacity}` + describeEffects(clip, fps, true);
  if (clip.type === "caption") return `${head}  asset="${escapeQuoted(clip.assetId)}"`;
  if (clip.type === "light") return `${head}  ${describeLight(clip)}  x=${t.x} y=${t.y}` + describeTransformChanges(t, clip.type) + describeEffects(clip, fps, true);
  if (clip.type === "camera") return `${head}  ${describeCamera(clip)}` + describeEffects(clip, fps, true);
  if (clip.type === "nest") {
    // Its own line, then what it holds, each clip as it is on the nest's own timeline (which starts at 0).
    const inner = clip.tracks.flatMap((track) => track.clips.map((held) => `\n      in ${track.kind} "${track.name}": ${describeClipInDetail(held, fps).trimStart()}`));
    return `${head}  ${nestSummary(clip, fps)}  x=${t.x} y=${t.y}` + describeTransformChanges(t, clip.type) + describeEffects(clip, fps, true) + inner.join("");
  }
  return (
    `${head}  asset="${escapeQuoted(clip.assetId)}" in=${framesToSeconds(clip.in, fps)}s speed=${clip.speed} vol=${clip.volume}${fadeSuffix(clip)}` +
    `  x=${t.x} y=${t.y} fit=${t.fit}` +
    describeTransformChanges(t, clip.type) +
    captionsSuffix(clip) +
    slotSuffix(clip.slot) +
    describeEffects(clip, fps, true)
  );
}

// Only a clip with captions on says so; off is the default.
function captionsSuffix(clip: MediaClip): string {
  return clip.captions ? " captions=on" : "";
}

// The caption track holds no clips of its own: its lines come from the clips that have captions on.
function describeCaptionLines(doc: TimelineDoc, detail: boolean): string[] {
  const cues = docCues(doc);
  if (cues.length === 0) return ["  (empty)"];
  if (!detail) return [`  (${cues.length} caption ${cues.length === 1 ? "line" : "lines"})`];
  return cues.map((cue) => {
    const range = `${framesToSeconds(cue.start, doc.fps)}–${framesToSeconds(cue.end, doc.fps)}s`;
    return `  ${range}  "${escapeQuoted(cue.text)}"  clip=${cue.clipId} asset="${escapeQuoted(cue.assetId)}" words=${cue.words[0].index}-${cue.words[cue.words.length - 1].index}`;
  });
}

function describeTrack(track: Track, doc: TimelineDoc, detail: boolean): string[] {
  const fps = doc.fps;
  const flags = [
    track.hidden && "hidden",
    track.muted && "muted",
    track.locked && "locked",
    // A track's own loudness, on top of each clip's, only when it changes anything.
    track.volume !== undefined && track.volume !== 1 && `vol=${track.volume}`,
  ].filter(Boolean);
  const suffix = flags.length > 0 ? ` (${flags.join(", ")})` : "";
  const lines = [`Track ${track.id} [${track.kind}] "${escapeQuoted(track.name)}"${suffix}`];
  if (track.clips.length === 0) {
    lines.push(...(track.kind === "caption" ? describeCaptionLines(doc, detail) : ["  (empty)"]));
  } else {
    const sorted = [...track.clips].sort((a, b) => a.start - b.start);
    for (const clip of sorted) lines.push(detail ? describeClipInDetail(clip, fps) : describeClip(clip, fps));
  }
  return lines;
}

export function describe(doc: TimelineDoc, opts?: { version?: number; detail?: boolean }): string {
  const version = opts?.version === undefined ? "" : ` · version ${opts.version}`;
  const lines = [
    `Format ${doc.format} ${doc.width}x${doc.height} @${doc.fps}fps · duration ${framesToSeconds(docDuration(doc), doc.fps)}s${version}`,
  ];
  // Only a changed size is worth a line; the guide gives each format's default.
  const safe = safeAreaOf(doc);
  if (safe.custom) {
    const pct = (f: number) => `${Number((f * 100).toFixed(1))}%`;
    lines.push(`Safe area ${pct(safe.width)} wide × ${pct(safe.height)} tall, centred, from ${pct(safe.top)} down (set for this project)`);
  }
  if (doc.guides?.length) {
    const where = (g: { id: string; axis: "x" | "y"; at: number }) => `${g.id} ${g.axis === "x" ? "vertical" : "horizontal"} at ${Number((g.at * 100).toFixed(1))}%`;
    lines.push(`Guides: ${doc.guides.map(where).join(", ")}`);
  }
  if (doc.markers?.length) {
    const sorted = [...doc.markers].sort((a, b) => a.at - b.at);
    lines.push(`Markers: ${sorted.map((m) => `${m.id} ${framesToSeconds(m.at, doc.fps)}s${m.name ? ` "${escapeQuoted(m.name)}"` : ""}`).join(", ")}`);
  }
  if (doc.luts?.length) lines.push(`LUTs: ${doc.luts.map((l) => `${l.id} "${escapeQuoted(l.name)}"`).join(", ")}`);
  if (doc.captions?.style || Object.keys(doc.captions?.transcripts ?? {}).length > 0) {
    const c = captionStyleOf(doc);
    lines.push(`Captions: ${c.preset} font="${escapeQuoted(c.fontFamily)}" size=${c.fontSize} weight=${c.fontWeight} color=${c.color} highlight=${c.highlight} y=${c.y}${c.uppercase ? " uppercase" : ""}`);
  }
  // The whole mix's settings, as set_mix takes them, when one is not at its neutral value.
  if (mixVolume(doc) !== 1) lines.push(`Mix: ${JSON.stringify({ volume: mixVolume(doc) })}`);
  for (const track of doc.tracks) lines.push(...describeTrack(track, doc, opts?.detail === true));
  return lines.join("\n");
}
