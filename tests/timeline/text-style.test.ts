import { describe, expect, it } from "vitest";
import { clipFieldOps, clipFieldValue, fieldContext, lookRange, type ClipField } from "@/lib/editor/inspector-fields";
import { BACKGROUND_START, TEXT_STYLE_DEFAULTS, applyOps, describe as describeDoc, glowPasses, glowStart, gradientStart, hasBackground, hasGlow, hasGradient, hasOutline, hasShadow, outlineStart, prepareOps, shadowStart, textExtras, type Op, type OpInput, type TextClip, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc } from "../editor/fixtures";

// The sample project's x1 is "hi" at 64 px.
const x1 = (d: TimelineDoc) => d.tracks[1].clips[0] as TextClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const style = (patch: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId: "x1", patch: { style: patch } }];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
const field = (d: TimelineDoc, name: ClipField, raw: string) => clipFieldOps(x1(d), name, raw, fieldContext(d, x1(d)));
const shown = (d: TimelineDoc, name: ClipField) => clipFieldValue(x1(d), name, fieldContext(d, x1(d)));
const after = (d: TimelineDoc, name: ClipField, raw: string) => run(d, field(d, name, raw)!).doc;

describe("a text's optional style", () => {
  it("is all off until it is set", () => {
    const look = textExtras(x1(sampleDoc()).style);
    expect(look).toEqual(TEXT_STYLE_DEFAULTS);
    expect([hasOutline(look), hasShadow(look), hasBackground(look)]).toEqual([false, false, false]);
  });

  it("takes each field alone and keeps the rest of the style", () => {
    const d = run(sampleDoc(), style({ italic: true, letterSpacing: 0.1, outlineColor: "#112233", outlineWidth: 4 })).doc;
    expect(x1(d).style).toMatchObject({ fontFamily: "Geist", fontSize: 64, italic: true, letterSpacing: 0.1, outlineColor: "#112233", outlineWidth: 4 });
    expect(hasOutline(textExtras(x1(d).style))).toBe(true);
  });

  it("an undo takes a first-time field back to its default, and the redo sets it again", () => {
    const before = sampleDoc();
    const set = run(before, style({ shadowColor: "#000000", shadowBlur: 12 }));
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(textExtras(x1(undone.doc).style)).toEqual(TEXT_STYLE_DEFAULTS);
    expect(x1(undone.doc).style).toMatchObject({ shadowColor: null, shadowBlur: 0 });
    const redone = applyOps(undone.doc, roundTrip(undone.inverse));
    expect(x1(redone.doc).style).toMatchObject({ shadowColor: "#000000", shadowBlur: 12 });
  });

  it("refuses values out of range and keys it does not know", () => {
    const d = sampleDoc();
    expect(() => run(d, style({ lineHeight: 0.2 }))).toThrow(/lineHeight/);
    expect(() => run(d, style({ letterSpacing: 5 }))).toThrow(/letterSpacing/);
    expect(() => run(d, style({ outlineColor: "black" }))).toThrow(/outlineColor/);
    expect(() => run(d, style({ shadowOpacity: 2 }))).toThrow(/shadowOpacity/);
    expect(() => run(d, style({ wobble: true }))).toThrow();
  });

  it("an expect guards one field of the look", () => {
    const d = run(sampleDoc(), style({ italic: true })).doc;
    const guarded = (expectItalic: boolean): OpInput[] => [{ op: "update_clip", clipId: "x1", patch: { style: { italic: false } }, expect: { style: { italic: expectItalic } } }];
    expect(x1(run(d, guarded(true)).doc).style.italic).toBe(false);
    expect(() => run(d, guarded(false))).toThrow();
    // A field never set holds its default.
    const fresh: OpInput[] = [{ op: "update_clip", clipId: "x1", patch: { style: { underline: true } }, expect: { style: { underline: false } } }];
    expect(x1(run(sampleDoc(), fresh).doc).style.underline).toBe(true);
  });

  it("is listed for agents only where it is set", () => {
    expect(describeDoc(sampleDoc(), { detail: true })).not.toMatch(/italic|outline|shadow|background/);
    const d = run(sampleDoc(), style({ italic: true, outlineColor: "#000000", outlineWidth: 5, shadowColor: null })).doc;
    expect(describeDoc(d, { detail: true })).toContain('italic=true outlineColor="#000000" outlineWidth=5');
  });

  it("a value with parts of its own is listed as the JSON an update_clip takes", () => {
    // No field of the look is a list yet, so one is put in by hand, as a field to come would hold it.
    const d = sampleDoc();
    (x1(d).style as Record<string, unknown>).outlineColor = [{ at: 0, color: "#ff0000" }, { at: 1, color: "#0000ff" }];
    expect(describeDoc(d, { detail: true })).toContain('outlineColor=[{"at":0,"color":"#ff0000"},{"at":1,"color":"#0000ff"}]');
  });
});

describe("a text that keeps its lines whole", () => {
  it("wraps until it is told not to, and the first change is undone to wrapping", () => {
    const before = sampleDoc();
    expect(textExtras(x1(before).style).wrap).toBe(true);
    const set = run(before, style({ wrap: false }));
    expect(x1(set.doc).style.wrap).toBe(false);
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(x1(undone.doc).style.wrap).toBe(true);
    expect(textExtras(x1(undone.doc).style)).toEqual(TEXT_STYLE_DEFAULTS);
    const redone = applyOps(undone.doc, roundTrip(undone.inverse));
    expect(x1(redone.doc).style.wrap).toBe(false);
  });

  it("is a switch, on a text only, guarded by an expect", () => {
    const d = sampleDoc();
    expect(() => run(d, style({ wrap: "no" }))).toThrow(/wrap/);
    expect(() => run(d, style({ wrap: 0 }))).toThrow(/wrap/);
    // A video has no style to carry it.
    expect(() => run(d, [{ op: "update_clip", clipId: "c1", patch: { style: { wrap: false } } }])).toThrow(/style/);
    const guarded = (expectWrap: boolean): OpInput[] => [{ op: "update_clip", clipId: "x1", patch: { style: { wrap: false } }, expect: { style: { wrap: expectWrap } } }];
    expect(x1(run(d, guarded(true)).doc).style.wrap).toBe(false);
    expect(() => run(d, guarded(false))).toThrow();
  });

  it("is listed for agents once it is off", () => {
    expect(describeDoc(sampleDoc(), { detail: true })).not.toMatch(/wrap/);
    const d = run(sampleDoc(), style({ wrap: false })).doc;
    expect(describeDoc(d, { detail: true })).toContain("wrap=false");
    expect(describeDoc(run(d, style({ wrap: true })).doc, { detail: true })).not.toMatch(/wrap/);
  });
});

describe("a text's gradient", () => {
  it("is off until it has a second colour, and travels from top to bottom unless told otherwise", () => {
    const look = textExtras(x1(sampleDoc()).style);
    expect([look.gradientColor, look.gradientAngle, hasGradient(look)]).toEqual([null, 90, false]);
    const d = run(sampleDoc(), style({ gradientColor: "#FFAA00" })).doc;
    expect(x1(d).style).toMatchObject({ color: "#ffffff", gradientColor: "#FFAA00" });
    expect(hasGradient(textExtras(x1(d).style))).toBe(true);
    // An angle alone is no gradient.
    expect(hasGradient(textExtras(x1(run(sampleDoc(), style({ gradientAngle: 0 })).doc).style))).toBe(false);
  });

  it("the first change is undone to no gradient, through the stored undo, and redone", () => {
    const set = run(sampleDoc(), style({ gradientColor: "#ff0000", gradientAngle: 45 }));
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(x1(undone.doc).style).toMatchObject({ gradientColor: null, gradientAngle: 90 });
    expect(textExtras(x1(undone.doc).style)).toEqual(TEXT_STYLE_DEFAULTS);
    const redone = applyOps(undone.doc, roundTrip(undone.inverse));
    expect(x1(redone.doc).style).toMatchObject({ gradientColor: "#ff0000", gradientAngle: 45 });
  });

  it("takes a hex colour and an angle from -180 to 180, on a text only", () => {
    const d = sampleDoc();
    expect(() => run(d, style({ gradientColor: "red" }))).toThrow(/gradientColor/);
    expect(() => run(d, style({ gradientColor: ["#ff0000", "#0000ff"] }))).toThrow(/gradientColor/);
    expect(() => run(d, style({ gradientAngle: 181 }))).toThrow(/gradientAngle/);
    expect(() => run(d, style({ gradientAngle: -180.5 }))).toThrow(/gradientAngle/);
    expect(x1(run(d, style({ gradientAngle: -180 })).doc).style.gradientAngle).toBe(-180);
    expect(() => run(d, [{ op: "update_clip", clipId: "c1", patch: { style: { gradientColor: "#ff0000" } } }])).toThrow(/style/);
  });

  it("an expect guards it, and it is listed for agents as an update_clip takes it", () => {
    const d = run(sampleDoc(), style({ gradientColor: "#ff0000", gradientAngle: 45 })).doc;
    const guarded = (was: string | null): OpInput[] => [{ op: "update_clip", clipId: "x1", patch: { style: { gradientColor: null } }, expect: { style: { gradientColor: was } } }];
    expect(() => run(d, guarded(null))).toThrow();
    expect(x1(run(d, guarded("#ff0000")).doc).style.gradientColor).toBeNull();
    // A gradient never set holds none.
    expect(x1(run(sampleDoc(), [{ op: "update_clip", clipId: "x1", patch: { style: { gradientColor: "#00ff00" } }, expect: { style: { gradientColor: null } } }]).doc).style.gradientColor).toBe("#00ff00");
    expect(describeDoc(sampleDoc(), { detail: true })).not.toMatch(/gradient/);
    expect(describeDoc(d, { detail: true })).toContain('gradientColor="#ff0000" gradientAngle=45');
    // The angle a gradient has when none is given is not printed.
    expect(describeDoc(run(sampleDoc(), style({ gradientColor: "#ff0000" })).doc, { detail: true })).toMatch(/gradientColor="#ff0000"(?! gradientAngle)/);
  });
});

describe("a text's glow", () => {
  it("is off until it has a colour and a size, at a strength of 1", () => {
    const look = textExtras(x1(sampleDoc()).style);
    expect([look.glowColor, look.glowSize, look.glowStrength, hasGlow(look)]).toEqual([null, 0, 1, false]);
    // A colour alone reaches nowhere: it needs a size too.
    expect(hasGlow(textExtras(x1(run(sampleDoc(), style({ glowColor: "#00ffff" })).doc).style))).toBe(false);
    const d = run(sampleDoc(), style({ glowColor: "#00ffff", glowSize: 24 })).doc;
    expect(x1(d).style).toMatchObject({ glowColor: "#00ffff", glowSize: 24 });
    expect(hasGlow(textExtras(x1(d).style))).toBe(true);
    expect(hasGlow(textExtras(x1(run(d, style({ glowStrength: 0 })).doc).style))).toBe(false);
    // A strength too small to lay down even one faint pass is no glow either, as the drawing has none to lay down.
    expect(glowPasses(0.0004)).toEqual([]);
    expect(hasGlow(textExtras(x1(run(d, style({ glowStrength: 0.0004 })).doc).style))).toBe(false);
    expect(hasGlow(textExtras(x1(run(d, style({ glowStrength: 0.0005 })).doc).style))).toBe(true);
  });

  it("starts at a quarter of the font size, in white unless it is given the text's colour", () => {
    expect(glowStart(64)).toEqual({ glowColor: "#ffffff", glowSize: 16 });
    expect(glowStart(200, "#ffcc00")).toEqual({ glowColor: "#ffcc00", glowSize: 50 });
    expect(glowStart(2).glowSize).toBe(1);
  });

  it("is laid down in passes: one for each whole part of its strength, and what is left over", () => {
    expect(glowPasses(1)).toEqual([1]);
    expect(glowPasses(3)).toEqual([1, 1, 1]);
    expect(glowPasses(2.3)).toEqual([1, 1, 0.3]);
    expect(glowPasses(0.25)).toEqual([0.25]);
    expect(glowPasses(0)).toEqual([]);
  });

  it("the first change is undone to no glow, through the stored undo, and redone", () => {
    const set = run(sampleDoc(), style({ glowColor: "#00ffff", glowSize: 24, glowStrength: 2 }));
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(x1(undone.doc).style).toMatchObject({ glowColor: null, glowSize: 0, glowStrength: 1 });
    expect(textExtras(x1(undone.doc).style)).toEqual(TEXT_STYLE_DEFAULTS);
    const redone = applyOps(undone.doc, roundTrip(undone.inverse));
    expect(x1(redone.doc).style).toMatchObject({ glowColor: "#00ffff", glowSize: 24, glowStrength: 2 });
  });

  it("takes a hex colour, a size up to 400 pixels and a strength up to 3, on a text only", () => {
    const d = sampleDoc();
    expect(() => run(d, style({ glowColor: "cyan" }))).toThrow(/glowColor/);
    expect(() => run(d, style({ glowSize: 401 }))).toThrow(/glowSize/);
    expect(() => run(d, style({ glowSize: -1 }))).toThrow(/glowSize/);
    expect(() => run(d, style({ glowStrength: 3.5 }))).toThrow(/glowStrength/);
    expect(() => run(d, style({ glowStrength: -0.1 }))).toThrow(/glowStrength/);
    expect(x1(run(d, style({ glowSize: 400, glowStrength: 3 })).doc).style).toMatchObject({ glowSize: 400, glowStrength: 3 });
    expect(() => run(d, [{ op: "update_clip", clipId: "c1", patch: { style: { glowColor: "#00ffff" } } }])).toThrow(/style/);
  });

  it("an expect guards it, and it is listed for agents as an update_clip takes it", () => {
    const d = run(sampleDoc(), style({ glowColor: "#00ffff", glowSize: 24, glowStrength: 2 })).doc;
    const guarded = (was: number): OpInput[] => [{ op: "update_clip", clipId: "x1", patch: { style: { glowSize: 40 } }, expect: { style: { glowSize: was } } }];
    expect(() => run(d, guarded(0))).toThrow();
    expect(x1(run(d, guarded(24)).doc).style.glowSize).toBe(40);
    expect(x1(run(sampleDoc(), guarded(0)).doc).style.glowSize).toBe(40);
    expect(describeDoc(sampleDoc(), { detail: true })).not.toMatch(/glow/);
    expect(describeDoc(d, { detail: true })).toContain('glowColor="#00ffff" glowSize=24 glowStrength=2');
  });
});

describe("the inspector's fields for a text's look", () => {
  it("show what the text has, in percents, multiples and pixels", () => {
    const d = run(sampleDoc(), style({ letterSpacing: 0.125, lineHeight: 1.5, outlineColor: "#AA0000", outlineWidth: 3, backgroundColor: "#000000", backgroundOpacity: 0.8 })).doc;
    expect((["italic", "letterSpacing", "lineHeight", "outline", "outlineColor", "outlineWidth", "shadow", "shadowColor", "background", "backgroundOpacity", "backgroundPadding"] as const).map((f) => shown(d, f)))
      .toEqual(["off", "12.5", "1.5", "on", "#aa0000", "3", "off", "", "on", "80", "30"]);
    expect(shown(sampleDoc(), "lineHeight")).toBe("1.2");
  });

  it("Italic and Underline switch on and off", () => {
    const d = after(sampleDoc(), "italic", "on");
    expect(x1(d).style.italic).toBe(true);
    expect(field(d, "italic", "on")).toEqual([]);
    expect(x1(after(d, "italic", "off")).style.italic).toBe(false);
    expect(field(d, "underline", "maybe")).toBeNull();
  });

  it("numbers are kept in range", () => {
    expect(x1(after(sampleDoc(), "letterSpacing", "10")).style.letterSpacing).toBe(0.1);
    expect(x1(after(sampleDoc(), "letterSpacing", "999")).style.letterSpacing).toBe(2);
    expect(x1(after(sampleDoc(), "lineHeight", "0.1")).style.lineHeight).toBe(0.5);
    expect(x1(after(sampleDoc(), "shadowY", "-12.34")).style.shadowY).toBe(-12.3);
    expect(x1(after(sampleDoc(), "backgroundOpacity", "45")).style.backgroundOpacity).toBe(0.45);
    expect(field(sampleDoc(), "outlineWidth", "thick")).toBeNull();
    expect(field(sampleDoc(), "lineHeight", "1.2")).toEqual([]);
    expect(lookRange("shadowOpacity")).toEqual({ min: 0, max: 100 });
    expect(lookRange("fontSize")).toBeNull();
  });

  it("Outline turns on with a width that suits the text, and comes back as it was", () => {
    const on = after(sampleDoc(), "outline", "on");
    expect(x1(on).style).toMatchObject(outlineStart(64));
    expect(outlineStart(64)).toEqual({ outlineColor: "#000000", outlineWidth: 5 });
    const wide = after(after(on, "outlineWidth", "20"), "outlineColor", "#FF0000");
    const off = after(wide, "outline", "off");
    expect(x1(off).style).toMatchObject({ outlineColor: null, outlineWidth: 20 });
    expect(x1(after(off, "outline", "on")).style).toMatchObject({ outlineColor: "#000000", outlineWidth: 20 });
    expect(field(on, "outline", "on")).toEqual([]);
  });

  it("Shadow and Background turn on with a look of their own", () => {
    const shadowed = after(sampleDoc(), "shadow", "on");
    expect(x1(shadowed).style).toMatchObject(shadowStart(64));
    expect(hasShadow(textExtras(x1(shadowed).style))).toBe(true);
    const moved = after(after(shadowed, "shadowY", "30"), "shadow", "off");
    expect(x1(after(moved, "shadow", "on")).style).toMatchObject({ shadowColor: "#000000", shadowY: 30 });
    const boxed = after(sampleDoc(), "background", "on");
    expect(x1(boxed).style).toMatchObject(BACKGROUND_START);
    expect(hasBackground(textExtras(x1(after(boxed, "background", "off")).style))).toBe(false);
  });

  it("a colour must be a hex colour", () => {
    const on = after(sampleDoc(), "background", "on");
    expect(x1(after(on, "backgroundColor", "#00FF88")).style.backgroundColor).toBe("#00ff88");
    expect(field(on, "backgroundColor", "green")).toBeNull();
  });

  it("show a new text's gradient, glow and wrapping as off, off and on", () => {
    const d = sampleDoc();
    expect((["gradient", "gradientColor", "gradientAngle", "textGlow", "glowColor", "glowSize", "glowStrength", "wrap"] as const).map((f) => shown(d, f)))
      .toEqual(["off", "", "90", "off", "", "0", "100", "on"]);
    const set = run(d, style({ gradientColor: "#FFAA00", gradientAngle: -45.5, glowColor: "#00FFFF", glowSize: 24, glowStrength: 2.5, wrap: false })).doc;
    expect((["gradient", "gradientColor", "gradientAngle", "textGlow", "glowColor", "glowSize", "glowStrength", "wrap"] as const).map((f) => shown(set, f)))
      .toEqual(["on", "#ffaa00", "-45.5", "on", "#00ffff", "24", "250", "off"]);
  });

  it("Wrap lines switches off and on", () => {
    const off = after(sampleDoc(), "wrap", "off");
    expect(x1(off).style.wrap).toBe(false);
    expect(field(off, "wrap", "off")).toEqual([]);
    expect(field(sampleDoc(), "wrap", "on")).toEqual([]);
    expect(x1(after(off, "wrap", "on")).style.wrap).toBe(true);
    expect(field(off, "wrap", "sometimes")).toBeNull();
  });

  it("Gradient turns on with a shade of the text's own colour, and comes back at the angle it had", () => {
    const on = after(sampleDoc(), "gradient", "on");
    expect(x1(on).style.gradientColor).toBe("#737373");
    expect(x1(on).style.gradientAngle ?? 90).toBe(90);
    expect(field(on, "gradient", "on")).toEqual([]);
    const turned = after(after(on, "gradientAngle", "45"), "gradientColor", "#FF0000");
    expect(x1(turned).style).toMatchObject({ gradientColor: "#ff0000", gradientAngle: 45 });
    const off = after(turned, "gradient", "off");
    expect(x1(off).style).toMatchObject({ gradientColor: null, gradientAngle: 45 });
    expect(x1(after(off, "gradient", "on")).style).toMatchObject({ gradientColor: "#737373", gradientAngle: 45 });
    expect(field(on, "gradient", "maybe")).toBeNull();
  });

  it("a gradient starts at a darker shade of a light colour and a lighter one of a dark colour", () => {
    expect(gradientStart("#ffffff")).toEqual({ gradientColor: "#737373" });
    expect(gradientStart("#FFCC00")).toEqual({ gradientColor: "#735c00" });
    expect(gradientStart("#000000")).toEqual({ gradientColor: "#8c8c8c" });
    expect(gradientStart("#0000ff")).toEqual({ gradientColor: "#8c8cff" });
    // A colour that is not written as #rrggbb gets a plain grey.
    expect(gradientStart("white")).toEqual({ gradientColor: "#808080" });
  });

  it("Glow turns on in the text's own colour at a size that suits it, and comes back at the size it had", () => {
    const on = after(sampleDoc(), "textGlow", "on");
    expect(x1(on).style).toMatchObject({ glowColor: "#ffffff", glowSize: 16 });
    expect(hasGlow(textExtras(x1(on).style))).toBe(true);
    expect(field(on, "textGlow", "on")).toEqual([]);
    const wide = after(after(on, "glowSize", "40"), "glowColor", "#00FFFF");
    const off = after(wide, "textGlow", "off");
    expect(x1(off).style).toMatchObject({ glowColor: null, glowSize: 40 });
    expect(x1(after(off, "textGlow", "on")).style).toMatchObject({ glowColor: "#ffffff", glowSize: 40 });
    // A text in a colour of its own glows in it.
    const gold = run(sampleDoc(), style({ color: "#FFCC00" })).doc;
    expect(x1(after(gold, "textGlow", "on")).style.glowColor).toBe("#ffcc00");
    expect(x1(after(run(sampleDoc(), style({ color: "gold" })).doc, "textGlow", "on")).style.glowColor).toBe("#ffffff");
  });

  it("a glow that is turned on always shows: one left with no size or no strength gets them back", () => {
    const sizeless = run(sampleDoc(), style({ glowColor: "#00ffff", glowSize: 0 })).doc;
    expect(shown(sizeless, "textGlow")).toBe("off");
    expect(x1(after(sizeless, "textGlow", "on")).style).toMatchObject({ glowColor: "#ffffff", glowSize: 16 });
    const faint = run(sampleDoc(), style({ glowSize: 30, glowStrength: 0 })).doc;
    expect(x1(after(faint, "textGlow", "on")).style).toMatchObject({ glowColor: "#ffffff", glowSize: 30, glowStrength: 1 });
    const fainter = run(sampleDoc(), style({ glowSize: 30, glowStrength: 0.0004 })).doc;
    expect(x1(after(fainter, "textGlow", "on")).style).toMatchObject({ glowColor: "#ffffff", glowSize: 30, glowStrength: 1 });
  });

  it("the gradient's angle and the glow's size and strength are kept in range", () => {
    expect(x1(after(sampleDoc(), "gradientAngle", "270")).style.gradientAngle).toBe(180);
    expect(x1(after(sampleDoc(), "gradientAngle", "-45")).style.gradientAngle).toBe(-45);
    expect(field(sampleDoc(), "gradientAngle", "90")).toEqual([]);
    expect(x1(after(sampleDoc(), "glowSize", "500")).style.glowSize).toBe(400);
    expect(x1(after(sampleDoc(), "glowStrength", "250")).style.glowStrength).toBe(2.5);
    expect(x1(after(sampleDoc(), "glowStrength", "999")).style.glowStrength).toBe(3);
    expect(field(sampleDoc(), "glowSize", "wide")).toBeNull();
    expect(lookRange("glowStrength")).toEqual({ min: 0, max: 300 });
    expect(lookRange("gradientAngle")).toEqual({ min: -180, max: 180 });
    expect(field(sampleDoc(), "gradientColor", "green")).toBeNull();
    expect(x1(after(sampleDoc(), "glowColor", "#00FF88")).style.glowColor).toBe("#00ff88");
  });

  it("means nothing on a clip that is not text", () => {
    const d = sampleDoc();
    const c1 = d.tracks[0].clips[0];
    expect(clipFieldOps(c1, "italic", "on", fieldContext(d, c1))).toBeNull();
    expect(clipFieldValue(c1, "outlineColor", fieldContext(d, c1))).toBe("");
    for (const name of ["gradient", "textGlow", "wrap"] as const) {
      expect(clipFieldOps(c1, name, "on", fieldContext(d, c1))).toBeNull();
      expect(clipFieldValue(c1, name, fieldContext(d, c1))).toBe("");
    }
  });
});

// The example ops in the text lane's notes (.superpowers/sdd/2026-11-29-pro-look/notes/text.md), word for word, so
// what is taught from them is known to go through.
describe("the designed-title examples", () => {
  const EXAMPLES: OpInput[] = [
    { op: "update_clip", clipId: "x1", patch: { text: "COMING SOON", style: { letterSpacing: 0.4, wrap: false } } },
    { op: "update_clip", clipId: "x1", patch: { style: { color: "#fff3b0", gradientColor: "#b8860b" } } },
    { op: "update_clip", clipId: "x1", patch: { style: { color: "#00e5ff", gradientColor: "#ff2bd6", gradientAngle: 0 } } },
    { op: "update_clip", clipId: "x1", patch: { style: { glowColor: "#00c8ff", glowSize: 24 } } },
    { op: "update_clip", clipId: "x1", patch: { style: { glowColor: "#ff5a00", glowSize: 30, glowStrength: 3 } } },
    { op: "update_clip", clipId: "x1", patch: { transform: { opacity: 0.5 }, style: { outlineColor: "#000000", outlineWidth: 6 } } },
    { op: "update_clip", clipId: "x1", patch: { style: { gradientColor: null, glowColor: null } } },
    {
      op: "add_clip",
      trackId: "t1",
      clip: {
        type: "text", start: 120, duration: 90, text: "THE RETURN",
        transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "contain" },
        style: { fontFamily: "Geist", fontSize: 120, fontWeight: 700, color: "#ffffff", align: "center", letterSpacing: 0.15, wrap: false, gradientColor: "#ff8a00", glowColor: "#ff5a00", glowSize: 30, glowStrength: 2, outlineColor: "#3a1200", outlineWidth: 3 },
      },
    },
  ];

  it("each go through as written, one after another, and every one can be undone", () => {
    let d = sampleDoc();
    for (const example of EXAMPLES) {
      const done = run(d, [JSON.parse(JSON.stringify(example))]);
      // Undone, the project reads as it did: a field set for the first time is back at the value that means none.
      expect(describeDoc(applyOps(done.doc, roundTrip(done.inverse)).doc, { detail: true })).toBe(describeDoc(d, { detail: true }));
      d = done.doc;
    }
    expect(x1(d)).toMatchObject({ text: "COMING SOON", style: { letterSpacing: 0.4, wrap: false, color: "#00e5ff", gradientColor: null, gradientAngle: 0, glowColor: null, glowSize: 30, glowStrength: 3, outlineColor: "#000000", outlineWidth: 6 } });
    const added = d.tracks[1].clips.find((clip) => clip.type === "text" && clip.text === "THE RETURN") as TextClip;
    // add_clip keeps every key of the new look: none is dropped as a key it does not know.
    expect(added.style).toMatchObject({ wrap: false, gradientColor: "#ff8a00", glowColor: "#ff5a00", glowSize: 30, glowStrength: 2 });
    expect(describeDoc(d, { detail: true })).toContain('letterSpacing=0.15 wrap=false gradientColor="#ff8a00" glowColor="#ff5a00" glowSize=30 glowStrength=2 outlineColor="#3a1200" outlineWidth=3');
  });
});
