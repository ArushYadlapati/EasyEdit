import { describe, expect, it } from "vitest";
import { TextAnimationIn, TextAnimationOut, applyOps, describe as describeDoc, prepareOps, type Op, type OpInput, type TextClip, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc } from "../editor/fixtures";

// The sample project's x1 is "hi" at 64 px, on frames 0 to 60 of a 30 fps project.
const x1 = (d: TimelineDoc) => d.tracks[1].clips[0] as TextClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (p: Record<string, unknown>, expect?: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId: "x1", patch: p, ...(expect && { expect }) } as OpInput];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));

describe("a text animation that builds the text piece by piece", () => {
  it("an animation from before these keys still reads, and means the whole text at once", () => {
    expect(TextAnimationIn.parse({ preset: "pop", frames: 10 })).toEqual({ preset: "pop", frames: 10 });
    expect(TextAnimationOut.parse({ preset: "fade", frames: 10 })).toEqual({ preset: "fade", frames: 10 });
  });

  it("a preset takes what moves, how far the pieces overlap, their order and an ease", () => {
    const fade = { preset: "fade", frames: 20, by: "letter", stagger: 0.3, order: "center", ease: "ease_out" };
    const pop = { preset: "pop", frames: 12, by: "word" };
    const d = run(sampleDoc(), patch({ animationIn: fade, animationOut: pop })).doc;
    expect(x1(d).animationIn).toEqual(fade);
    expect(x1(d).animationOut).toEqual(pop);
    for (const by of ["clip", "line", "word", "letter"]) expect(() => run(sampleDoc(), patch({ animationIn: { preset: "fade", frames: 10, by } }))).not.toThrow();
    for (const order of ["forward", "backward", "center", "edges", "random"]) expect(() => run(sampleDoc(), patch({ animationOut: { preset: "fade", frames: 10, by: "word", order } }))).not.toThrow();
  });

  it("custom travels from a state it is given, in and out", () => {
    const from = { x: -1, y: 0.5, scale: 0.5, rotation: -20, opacity: 0, blur: 12 };
    const d = run(sampleDoc(), patch({ animationIn: { preset: "custom", frames: 15, by: "letter", from }, animationOut: { preset: "custom", frames: 15, from: { opacity: 0 } } })).doc;
    expect(x1(d).animationIn).toEqual({ preset: "custom", frames: 15, by: "letter", from });
    expect(x1(d).animationOut).toEqual({ preset: "custom", frames: 15, from: { opacity: 0 } });
  });

  it("custom needs its state, and no other preset takes one", () => {
    expect(() => run(sampleDoc(), patch({ animationIn: { preset: "custom", frames: 15 } }))).toThrow(/animationIn.*custom needs "from"/);
    expect(() => run(sampleDoc(), patch({ animationOut: { preset: "custom", frames: 15, by: "word" } }))).toThrow(/animationOut.*custom needs "from"/);
    expect(() => run(sampleDoc(), patch({ animationIn: { preset: "fade", frames: 15, from: { opacity: 0 } } }))).toThrow(/animationIn.*only custom takes "from"/);
  });

  it("refuses values out of range and keys it does not know", () => {
    const bad = (extra: Record<string, unknown>, side = "animationIn") => () => run(sampleDoc(), patch({ [side]: { preset: "custom", frames: 15, from: {}, ...extra } }));
    expect(bad({ by: "sentence" })).toThrow(/by/);
    expect(bad({ stagger: 1.2 })).toThrow(/stagger/);
    expect(bad({ stagger: -0.1 })).toThrow(/stagger/);
    expect(bad({ order: "shuffle" })).toThrow(/order/);
    expect(bad({ ease: "bounce" })).toThrow(/ease/);
    expect(bad({ from: { x: 4.5 } })).toThrow(/from\.x/);
    expect(bad({ from: { y: -4.5 } })).toThrow(/from\.y/);
    expect(bad({ from: { scale: -0.1 } })).toThrow(/from\.scale/);
    expect(bad({ from: { scale: 4.1 } })).toThrow(/from\.scale/);
    expect(bad({ from: { rotation: 361 } })).toThrow(/from\.rotation/);
    expect(bad({ from: { opacity: 1.1 } })).toThrow(/from\.opacity/);
    expect(bad({ from: { blur: 101 } })).toThrow(/from\.blur/);
    expect(bad({ from: { skew: 1 } })).toThrow(/from/);
    expect(bad({ delay: 3 })).toThrow();
    expect(bad({ from: { x: 4, y: -4, scale: 4, rotation: 360, opacity: 1, blur: 100 } })).not.toThrow();
    expect(bad({ from: { x: 4.5 } }, "animationOut")).toThrow(/from\.x/);
    // Typing in and punching in are still ways in only.
    expect(() => run(sampleDoc(), patch({ animationOut: { preset: "typewriter", frames: 10 } }))).toThrow(/animationOut/);
  });

  it("only a text takes one", () => {
    expect(() => run(sampleDoc(), patch({ animationIn: { preset: "fade", frames: 10, by: "letter" } }).map((op) => ({ ...op, clipId: "c1" }) as OpInput))).toThrow(/"animationIn" is not allowed on a video clip/);
  });

  it("the first one is undone to none through the stored undo, and redone", () => {
    const build = { preset: "custom", frames: 15, by: "word", stagger: 0.8, order: "random", ease: "ease_in_out", from: { y: 1, opacity: 0 } };
    const set = run(sampleDoc(), patch({ animationIn: build }));
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(x1(undone.doc).animationIn).toBeNull();
    const redone = applyOps(undone.doc, roundTrip(undone.inverse));
    expect(x1(redone.doc).animationIn).toEqual(build);
  });

  it("is one value: a new one leaves nothing of the old, and an expect compares the whole", () => {
    const build = { preset: "custom", frames: 15, by: "letter", from: { opacity: 0 } };
    const d = run(sampleDoc(), patch({ animationIn: build })).doc;
    const next = run(d, patch({ animationIn: { preset: "fade", frames: 9 } }, { animationIn: build })).doc;
    expect(x1(next).animationIn).toEqual({ preset: "fade", frames: 9 });
    expect(() => run(d, patch({ animationIn: null }, { animationIn: { ...build, by: "word" } }))).toThrow();
    expect(() => run(d, patch({ animationIn: null }, { animationIn: { preset: "custom", frames: 15, from: { opacity: 0 } } }))).toThrow();
  });

  it("a split leaves the way in on the left piece and the way out on the right, whole", () => {
    const build = { preset: "fade", frames: 10, by: "letter", stagger: 1 };
    const out = { preset: "custom", frames: 10, by: "line", from: { y: -1, opacity: 0 } };
    const d = run(sampleDoc(), [...patch({ animationIn: build, animationOut: out }), { op: "split_clip", clipId: "x1", at: 30, newClipId: "x1b" }]).doc;
    const [left, right] = d.tracks[1].clips as TextClip[];
    expect([left.animationIn, left.animationOut]).toEqual([build, null]);
    expect([right.animationIn, right.animationOut]).toEqual([null, out]);
  });

  it("is listed for agents with every key that is set, as an update_clip takes them", () => {
    const plain = run(sampleDoc(), patch({ animationIn: { preset: "pop", frames: 15 } })).doc;
    expect(describeDoc(plain, { detail: true })).toContain(" anim-in=pop 0.50s");
    expect(describeDoc(plain, { detail: true })).not.toMatch(/anim-in=pop 0\.50s \{/);
    const d = run(sampleDoc(), patch({
      animationIn: { preset: "custom", frames: 15, by: "letter", stagger: 0.3, order: "center", ease: "ease_out", from: { y: 1, opacity: 0 } },
      animationOut: { preset: "fade", frames: 30, by: "word" },
    })).doc;
    const listed = describeDoc(d, { detail: true });
    expect(listed).toContain(' anim-in=custom 0.50s {"by":"letter","stagger":0.3,"order":"center","ease":"ease_out","from":{"y":1,"opacity":0}}');
    expect(listed).toContain(' anim-out=fade 1.00s {"by":"word"}');
    // The short list says the same.
    expect(describeDoc(d)).toContain(' anim-out=fade 1.00s {"by":"word"}');
  });
});

// The ops the notes for this work give as examples, word for word and in this order.
describe("the animated-title examples", () => {
  const EXAMPLES: OpInput[] = [
    { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "fade", frames: 24, by: "letter" } } },
    { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "custom", frames: 30, by: "letter", stagger: 0.4, order: "center", from: { y: 0.6, opacity: 0, blur: 12 } } } },
    { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "pop", frames: 24, by: "word", stagger: 1 } } },
    { op: "update_clip", clipId: "x1", patch: { animationOut: { preset: "slide_up", frames: 18, by: "line", order: "backward" } } },
    { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "custom", frames: 20, ease: "ease_out", from: { scale: 1.3, opacity: 0, blur: 16 } } } },
    { op: "update_clip", clipId: "x1", patch: { shine: { at: 20, frames: 24 } } },
    { op: "update_clip", clipId: "x1", patch: { shine: { at: 0, frames: 20, every: 90, angle: 30, width: 0.3, color: "#ffe9a8", strength: 0.6 } } },
    { op: "update_clip", clipId: "x1", patch: { style: { wrap: false }, keyframes: { letterSpacing: [{ at: 0, value: 0.05, ease: "ease_out" }, { at: 60, value: 0.35 }] } } },
    { op: "update_clip", clipId: "x1", patch: { animationOut: null, shine: null, keyframes: { letterSpacing: [] } } },
    {
      op: "add_clip",
      trackId: "t1",
      clip: {
        type: "text", start: 120, duration: 90, text: "COMING SOON",
        transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "contain" },
        style: { fontFamily: "Geist", fontSize: 120, fontWeight: 700, color: "#ffffff", align: "center", letterSpacing: 0.2, wrap: false },
        animationIn: { preset: "custom", frames: 30, by: "letter", order: "random", from: { y: 0.5, opacity: 0, blur: 10 } },
        animationOut: { preset: "fade", frames: 15, by: "word", order: "backward" },
        shine: { at: 36, frames: 24 },
        keyframes: { letterSpacing: [{ at: 0, value: 0.2 }, { at: 90, value: 0.3 }] },
      },
    },
  ];

  it("each go through as written, one after another, and every one can be undone", () => {
    let d = sampleDoc();
    for (const example of EXAMPLES) {
      const done = run(d, [JSON.parse(JSON.stringify(example))]);
      // Undone, the project reads as it did: a field set for the first time is back at the value that means none.
      expect(describeDoc(applyOps(done.doc, prepareOps(roundTrip(done.inverse))).doc, { detail: true })).toBe(describeDoc(d, { detail: true }));
      d = done.doc;
    }
    expect(x1(d)).toMatchObject({
      animationIn: { preset: "custom", frames: 20, ease: "ease_out", from: { scale: 1.3, opacity: 0, blur: 16 } },
      animationOut: null,
      shine: null,
      style: { wrap: false },
      keyframes: { letterSpacing: [] },
    });
    // add_clip keeps every new key: none is dropped as a key it does not know.
    const added = d.tracks[1].clips.find((clip) => clip.type === "text" && clip.text === "COMING SOON") as TextClip;
    expect(added).toMatchObject({
      animationIn: { preset: "custom", frames: 30, by: "letter", order: "random", from: { y: 0.5, opacity: 0, blur: 10 } },
      animationOut: { preset: "fade", frames: 15, by: "word", order: "backward" },
      shine: { at: 36, frames: 24 },
      keyframes: { letterSpacing: [{ at: 0, value: 0.2 }, { at: 90, value: 0.3 }] },
    });
    const listed = describeDoc(d, { detail: true });
    expect(listed).toContain(' anim-in=custom 1.00s {"by":"letter","order":"random","from":{"y":0.5,"opacity":0,"blur":10}} anim-out=fade 0.50s {"by":"word","order":"backward"} shine={"at":36,"frames":24}');
    expect(listed).toContain(" kf.letterSpacing=0:0.2,90:0.3");
  });
});
