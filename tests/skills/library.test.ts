import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { ECHO_SECONDS, ECHO_SECONDS_MAX, ECHO_SECONDS_MIN, RING_SECONDS_MAX } from "@/lib/audio/clean-dsp";
import { BUILT_IN_SOUNDS, builtInSound } from "@/lib/audio/sfx-catalogue";
import { FILM_LOOKS, filmLookPatch } from "@/lib/color/film-looks";
import { GLOW_REACH_LEAST, GLOW_REACH_MOST } from "@/lib/color/glow";
import { DUCK_LEVEL, DUCK_RAMP_SECONDS, VOICE_CLEANUP, duckOps } from "@/lib/editor/sound";
import { freezeFrameOps } from "@/lib/editor/speed";
import { findClip } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { PICTURE_CURSOR } from "@/lib/mcp/picture";
import { previewSheetFrames } from "@/lib/editor/preview-sheet";
import { safeAreaMargins } from "@/lib/render/safe-zones";
import { registerTools } from "@/lib/mcp/server";
import { SKILL_DESCRIPTION, SKILL_MD, SKILL_NAME, SKILL_TOPICS, TOPIC_IDS, skillFiles, skillTopic } from "@/lib/skills";
import { CAPTION_POSITION_Y } from "@/lib/style/caption-position";
import { AGENT_SHEETS } from "@/lib/style/service";
import { suggestStyle } from "@/lib/style/suggest";
import { STYLE_PROFILE_KEYS, transitionCounts, type ProjectAnalysis } from "@/lib/style/types";
import { EXAMPLE_ARROW_CLIP } from "@/lib/mcp/guide";
import {
  COLOR_EXAMPLES,
  EXAMPLE_ADD_IMPACT,
  EXAMPLE_BACKWARD,
  EXAMPLE_BLUR_A_FACE,
  EXAMPLE_BUILD_RISE_FROM_MIDDLE,
  EXAMPLE_CAMERA_PUSH,
  EXAMPLE_CAMERA_TRACK,
  EXAMPLE_CURVED_KEYFRAMES,
  EXAMPLE_CUSTOM_IN,
  EXAMPLE_DEPTH_PINNED,
  EXAMPLE_ECHO,
  EXAMPLE_FLARE,
  EXAMPLE_FLARE_CROSSING,
  EXAMPLE_FREEZE,
  EXAMPLE_IMPACT,
  EXAMPLE_LEAK,
  EXAMPLE_LIGHTS_TRACK,
  EXAMPLE_LOOK_MARKER_GONE,
  EXAMPLE_MIX_DOWN,
  EXAMPLE_MOTION_BLUR,
  EXAMPLE_RAMP_DOWN_KEEPING_ITS_FOOTAGE,
  EXAMPLE_RISER,
  EXAMPLE_SHINE,
  EXAMPLE_SLOW_TO_HALF_KEEPING_ITS_FOOTAGE,
  EXAMPLE_SOUND_TRACK,
  EXAMPLE_SPANS,
  EXAMPLE_TILT_FLOOR,
  EXAMPLE_TILT_SWING,
  EXAMPLE_TITLE_DESIGNED,
  EXAMPLE_TITLE_GLOW,
  EXAMPLE_TITLE_SPACED,
  EXAMPLE_WHOOSH,
  EXAMPLE_WIPE,
  GLOW_EXAMPLES,
} from "@/lib/mcp/guide-examples";
import { fadeCurve, fadeGain } from "@/lib/render/clip-sound";
import { crossfadeFrom, drawFrame, drawnClips, tailAt } from "@/lib/render/compositor";
import { DEFAULT_SOFTNESS, FROM_BEFORE, GLOW_WIDE } from "@/lib/render/effects";
import { needsFinisher } from "@/lib/render/grade";
import { drawLight } from "@/lib/render/lights";
import { cutToWipe } from "@/lib/render/wipe";
import {
  ADJUST_KEYS,
  Adjust,
  BlendMode,
  DEFAULT_TRANSFORM,
  FormatId,
  LIGHT_COLORS,
  LIGHT_DEFAULTS,
  LIGHT_KINDS,
  LIGHT_RANGE,
  OpInput,
  STYLE_KEYS,
  TRACK_ACCEPTS,
  TextStyle,
  TransitionKind,
  applyOps,
  createEmptyDoc,
  describe as describeDoc,
  docDuration,
  isHeld,
  isReversed,
  lightMotes,
  prepareOps,
  sourceRange,
  takesDepth,
  volumeAt,
  type LightClip,
  type MediaClip,
  type TimelineDoc,
  type TrackKind,
} from "@/lib/timeline";
import { sampleDoc } from "../editor/fixtures";
import { fakeCtx, type Call } from "../render/fake-ctx";
import { lastKeyEases } from "../helpers/last-key-eases";
import { USE_CLIENT_AT_TOP, importsOf, sources } from "../helpers/sources";
import { andList, defaultEaseGroups } from "../helpers/transition-eases";

type Skill = { skill: string; topics: Record<string, string> };
type Script = {
  SKILL_DIR: string;
  TARGET: string;
  build(skill: Skill): string;
  made(): string;
  readSkill(): Skill;
  frontMatter(skill: string): [string, string][];
};
const script = async () => (await import("../../scripts/make-skills.mjs")) as Script;

// The skill's files as they are on disk.
let disk: Skill;
let dir: string;
beforeAll(async () => {
  const s = await script();
  disk = s.readSkill();
  dir = s.SKILL_DIR;
});

// Every file of the skill as [name, text]: SKILL.md, then each topic.
const everyFile = () => [["SKILL.md", disk.skill] as const, ...Object.entries(disk.topics).map(([id, text]) => [`references/${id}.md`, text] as const)];
// A file without its fenced code blocks, so inline code can be read on its own.
const prose = (text: string) => text.replace(/```[\s\S]*?```/g, "");
// The JSON in a file's ```json blocks.
const jsonBlocks = (text: string) => [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
// Each ```json block of a text, parsed: an op, or a list of ops.
const blocksOf = (text: string) => jsonBlocks(text).map((block) => JSON.parse(block) as unknown);
// A topic's section, from its heading to the next.
function sectionOf(id: string, heading: string): string {
  const text = disk.topics[id];
  const from = text.indexOf(`\n## ${heading}\n`);
  expect(from, `${id}: ## ${heading}`).toBeGreaterThan(-1);
  const end = text.indexOf("\n## ", from + 1);
  return text.slice(from, end < 0 ? undefined : end);
}
// A project after ops (or lists of them) one after another, a clip in it, and its line in the project text.
const runOps = (doc: TimelineDoc, ops: unknown[]) => applyOps(doc, prepareOps(ops.flat() as OpInput[])).doc;
const clipOf = (doc: TimelineDoc, id: string) => findClip(doc, id)!.clip;
const lineOf = (doc: TimelineDoc, id: string) => describeDoc(doc, { detail: true }).split("\n").find((l) => l.startsWith(`  ${id}  `))!;

// Every property name anywhere in a JSON schema, under unions and arrays too.
function propertyNames(schema: unknown, into: Set<string>): void {
  if (!schema || typeof schema !== "object") return;
  for (const [key, value] of Object.entries(schema)) {
    if (key === "properties" && value && typeof value === "object") for (const name of Object.keys(value)) into.add(name);
    propertyNames(value, into);
  }
}

// The names an agent sees: every tool and every field of its input (save_style's add_links among them), every op and
// every field an op takes, the format ids, and the Style's fields.
async function knownNames(): Promise<Set<string>> {
  const server = new McpServer({ name: "easyedit-test", version: "0.0.0" });
  registerTools(server, {
    db: null as never,
    user: { id: "u1", email: "u1@gmail.com", name: "U1", image: null, allowlistRole: "editor" },
    agent: "claude",
    spaces: [],
    baseUrl: "https://studio.test",
    limits: LIMITS,
    now: () => new Date(),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientSide);
  const tools = (await client.listTools()).tools;
  await client.close();
  const names = new Set<string>();
  for (const tool of tools) {
    names.add(tool.name);
    propertyNames(tool.inputSchema, names);
  }
  for (const option of OpInput.options) names.add(option.shape.op.value as string);
  propertyNames(z.toJSONSchema(OpInput, { io: "input", unrepresentable: "any" }), names);
  for (const format of FormatId.options) names.add(format);
  for (const key of STYLE_PROFILE_KEYS) names.add(key);
  return names;
}

// A tool or op written bare, in prose or in code: a verb, an underscore, then more ("call export_video").
const TOOL_LIKE = /\b(?:get|list|add|remove|update|set|create|fill|undo|move|split|trim|replace|splice|save|delete|edit|export|post|upload|apply|make|render|insert|clear|change|copy|duplicate|read|write)_[a-z0-9_]+\b/g;
// Inline code that is one name: snake_case, like a tool, an op or a tool's input, or camelCase, like an op's field.
const ONE_NAME = /^(?:[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*)$/;

// The paths of keys an example sent that the parsed op no longer has: a field the op doesn't take, quietly dropped.
function droppedKeys(sent: unknown, kept: unknown, path = ""): string[] {
  if (!sent || typeof sent !== "object" || !kept || typeof kept !== "object") return [];
  if (Array.isArray(sent)) return Array.isArray(kept) ? sent.flatMap((item, i) => droppedKeys(item, kept[i], `${path}[${i}]`)) : [];
  return Object.entries(sent).flatMap(([key, value]) =>
    key in kept ? droppedKeys(value, (kept as Record<string, unknown>)[key], `${path}.${key}`) : [`${path}.${key}`],
  );
}

// The fields update_clip can change. Its patch is checked against the clip only when it is applied, so the op's schema
// takes any key there; its expect lists the same fields, strictly.
const UPDATE_CLIP_FIELDS: ReadonlySet<string> = (() => {
  const updateClip = OpInput.options.find((o) => o.shape.op.value === "update_clip")!;
  const expect = (updateClip.shape as unknown as { expect: z.ZodOptional<z.ZodObject> }).expect;
  return new Set(Object.keys(expect.unwrap().shape));
})();

// What is wrong with an op an example shows: the engine refuses it, it would quietly drop a field, or update_clip is
// given a field no clip has. Empty when it is fine.
function opProblems(op: unknown): string[] {
  const parsed = OpInput.safeParse(op);
  if (!parsed.success) return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  const problems = droppedKeys(op, parsed.data).map((path) => `${path}: not a field of ${parsed.data.op}`);
  if (parsed.data.op === "update_clip") {
    for (const key of Object.keys(parsed.data.patch)) if (!UPDATE_CLIP_FIELDS.has(key)) problems.push(`.patch.${key}: no clip has it`);
  }
  return problems;
}

// One clip of each kind an update_clip example could mean, each on a track of its own and long enough for any
// keyframe the topics show (a three-minute video at 30 fps is 5,400 frames).
const LONG = 9000;
const at0 = { start: 0, duration: LONG, transform: { ...DEFAULT_TRANSFORM } };
const EVERY_KIND: [clipId: string, kind: TrackKind, clip: Record<string, unknown>][] = [
  ["video", "video", { type: "video", assetId: "a", in: 0, speed: 1, volume: 1, ...at0 }],
  ["image", "overlay", { type: "image", assetId: "i", in: 0, speed: 1, volume: 1, ...at0 }],
  ["audio", "audio", { type: "audio", assetId: "s", in: 0, speed: 1, volume: 1, ...at0 }],
  ["text", "text", { type: "text", text: "A line long enough for every span the topics show. ".repeat(4), ...at0, style: { fontFamily: "Geist", fontSize: 96, fontWeight: 700, color: "#ffffff", align: "center" } }],
  ["shape", "shape", { ...EXAMPLE_ARROW_CLIP, ...at0, transform: { ...EXAMPLE_ARROW_CLIP.transform } }],
  ["nest", "overlay", { type: "nest", in: 0, volume: 1, ...at0, tracks: [{ id: "n-v", kind: "video", name: "Video", muted: false, hidden: false, locked: false, clips: [{ id: "n-c", type: "image", assetId: "i", in: 0, speed: 1, volume: 1, ...at0 }] }] }],
  ["adjustment", "overlay", { type: "adjustment", ...at0 }],
  ["light", "overlay", { type: "light", light: "flare", seed: 1, color: "#ffe2b8", blend: "screen", ...at0 }],
  ["camera", "overlay", { type: "camera", ...at0 }],
];
function everyKindDoc(): TimelineDoc {
  return applyOps(
    createEmptyDoc("long_16x9"),
    prepareOps(
      EVERY_KIND.flatMap(([id, kind, clip]) => [
        { op: "add_track", track: { id: `track-${id}`, kind, name: id } },
        { op: "add_clip", trackId: `track-${id}`, clip: { id, ...clip } },
      ]) as never,
    ),
  ).doc;
}

// What one skill file names that the app doesn't have, and how many names it checked: tools and ops written bare,
// names in inline code, every "op":"…", and inline ops (`{"op":…}`) with a problem.
function unknownNames(file: string, text: string, known: ReadonlySet<string>): { unknown: string[]; named: number } {
  const ops = new Set(OpInput.options.map((o) => o.shape.op.value as string));
  const unknown: string[] = [];
  let named = 0;
  // Bare words outside inline code (which is checked below), in prose and in code blocks.
  for (const [word] of text.replace(/`[^`\n]+`/g, " ").matchAll(TOOL_LIKE)) {
    named++;
    if (!known.has(word)) unknown.push(`${file}: ${word}`);
  }
  for (const [, code] of prose(text).matchAll(/`([^`\n]+)`/g)) {
    if (code.startsWith('{"op"')) {
      named++;
      let op: unknown;
      try {
        op = JSON.parse(code);
      } catch {
        op = code;
      }
      if (opProblems(op).length > 0) unknown.push(`${file}: \`${code}\``);
      continue;
    }
    if (!ONE_NAME.test(code)) continue;
    named++;
    if (!known.has(code)) unknown.push(`${file}: \`${code}\``);
  }
  for (const [, op] of text.matchAll(/"op"\s*:\s*"([^"]+)"/g)) {
    named++;
    if (!ops.has(op)) unknown.push(`${file}: op "${op}"`);
  }
  return { unknown, named };
}

describe("the generated module", () => {
  it("is exactly what the script makes from the files on disk", async () => {
    const { TARGET, made } = await script();
    expect(readFileSync(TARGET, "utf8"), "run: node scripts/make-skills.mjs").toBe(made());
  });

  it("holds SKILL.md and every topic file word for word, in SKILL.md's order", () => {
    expect(SKILL_MD).toBe(disk.skill);
    expect(SKILL_TOPICS.map((t) => t.body)).toEqual(TOPIC_IDS.map((id) => disk.topics[id]));
    expect(TOPIC_IDS).toHaveLength(23);
    expect(TOPIC_IDS[0]).toBe("hooks");
    expect(TOPIC_IDS.at(-1)).toBe("final-check");
    for (const topic of SKILL_TOPICS) {
      const lines = topic.body.split("\n");
      expect(`# ${topic.title}`).toBe(lines[0]);
      expect(topic.summary).toBe(lines[2]);
    }
    expect(skillTopic("hooks")?.title).toBe("Open strong");
    expect(skillTopic("nope")).toBeUndefined();
  });

  it("lays the files out as an installed skill", () => {
    expect(skillFiles().map((f) => f.path)).toEqual(["easyedit-video/SKILL.md", ...TOPIC_IDS.map((id) => `easyedit-video/references/${id}.md`)]);
    expect(skillFiles()[0].text).toBe(SKILL_MD);
  });

  it("the script refuses a topic SKILL.md doesn't list, a listed topic that isn't there, and a topic with no summary", async () => {
    const { build } = await script();
    const skill = "---\nname: x\ndescription: y\n---\n\n- `references/a.md` — Read this when a.\n";
    const topic = "# A\n\nRead this when a.\n";
    expect(build({ skill, topics: { a: topic } })).toContain('export type SkillTopicId = "a";');
    expect(() => build({ skill, topics: { a: topic, b: topic } })).toThrow("references/b.md is not listed in SKILL.md.");
    expect(() => build({ skill, topics: {} })).toThrow("SKILL.md lists references/a.md, which is not there.");
    expect(() => build({ skill, topics: { a: "# A\nRead this when a.\n" } })).toThrow(/second line must be blank/);
    expect(() => build({ skill, topics: { a: "A\n\nRead this when a.\n" } })).toThrow('must start with "# Title"');
    expect(() => build({ skill: skill.replace("name: x\n", ""), topics: { a: topic } })).toThrow("no name");
  });

  it("the script keeps backticks, backslashes and ${…} word for word", async () => {
    const { build } = await script();
    const tricky = "Use `update_clip`, a \\ path, ${notCode}, \\${still} and a closing `.";
    const skill = `---\nname: x\ndescription: y\n---\n\n${tricky}\n- \`references/a.md\` — Read this when a.\n`;
    const made = build({ skill, topics: { a: `# A\n\nRead this when a.\n\n${tricky}\n` } });
    const skillLiteral = /export const SKILL_MD = (`[\s\S]*?`);\n\n/.exec(made)![1];
    const bodyLiteral = /body: (`[\s\S]*?`),\n {2}\},/.exec(made)![1];
    expect(new Function(`return ${skillLiteral};`)()).toBe(skill);
    expect(new Function(`return ${bodyLiteral};`)()).toBe(`# A\n\nRead this when a.\n\n${tricky}\n`);
  });

  it("stays out of the browser: no client file imports it, and the page's words import nothing", () => {
    const clientImports = sources("src")
      .filter(([, code]) => USE_CLIENT_AT_TOP.test(code))
      .flatMap(([file, code]) => importsOf(code).filter(({ from }) => /^@\/lib\/skills(?:\/(?:index|library\.generated|zip))?$/.test(from)).map(({ from }) => `${file}: ${from}`));
    expect(clientImports, "the skill is about 250 KB of text; a page should import @/lib/skills/words only").toEqual([]);
    expect(importsOf(readFileSync("src/lib/skills/words.ts", "utf8"))).toEqual([]);
  });
});

describe("SKILL.md", () => {
  it("has front matter with only a name and a description, as claude.ai and the Agent Skills spec require", async () => {
    const { frontMatter } = await script();
    const fields = frontMatter(disk.skill);
    expect(fields.map(([key]) => key)).toEqual(["name", "description"]);
    const [[, name], [, description]] = fields;
    expect(name).toBe(basename(dir));
    expect(name).toBe(SKILL_NAME);
    expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(name.length).toBeLessThanOrEqual(64);
    expect(description).toBe(SKILL_DESCRIPTION);
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it("lists every topic file once, and no file that isn't there", () => {
    const listed = [...disk.skill.matchAll(/^- `references\/([a-z0-9-]+)\.md` — (.+)$/gm)];
    expect(listed.map((m) => m[1]).sort()).toEqual(Object.keys(disk.topics).sort());
    expect(new Set(listed.map((m) => m[1])).size).toBe(listed.length);
    // Each line says when to read the topic in the topic's own words.
    for (const [, id, when] of listed) expect(when, id).toBe(disk.topics[id].split("\n")[2]);
  });

  it("stays well under the spec's 500 lines", () => {
    expect(disk.skill.split("\n").length).toBeLessThan(500);
  });
});

describe("every topic file", () => {
  it("opens with its title, a blank line and a short 'Read this when' line, and has the two sections every topic has", () => {
    for (const [id, text] of Object.entries(disk.topics)) {
      const lines = text.split("\n");
      expect(lines[0], id).toMatch(/^# \S/);
      expect(lines[1], id).toBe("");
      expect(lines[2].startsWith("Read this when "), id).toBe(true);
      expect(lines[2].length, id).toBeLessThanOrEqual(200);
      expect(lines, id).toContain("## The short version");
      expect(lines, id).toContain("## Common mistakes");
      expect(text.endsWith("\n"), id).toBe(true);
      expect(lines.length, id).toBeLessThan(350);
    }
  });

  it("shows only ops the engine accepts in its JSON examples, with no field it would drop", () => {
    let checked = 0;
    for (const [id, text] of Object.entries(disk.topics)) {
      jsonBlocks(text).forEach((block, i) => {
        const value = JSON.parse(block) as unknown;
        for (const op of Array.isArray(value) ? value : [value]) {
          expect(opProblems(op), `${id} block ${i}`).toEqual([]);
          checked++;
        }
      });
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("shows update_clip patches that a clip of some kind takes as written, every nested part and range included", () => {
    // The op's schema takes any patch, so only applying it checks a style key, a grade's wheel or a tilt's range.
    // An example names a clip of a kind it does not say, so it is tried on a long clip of every kind.
    const doc = everyKindDoc();
    const someKindTakes = (op: Record<string, unknown>) =>
      EVERY_KIND.some(([clipId]) => {
        try {
          applyOps(doc, prepareOps([{ ...op, clipId } as never]));
          return true;
        } catch {
          return false;
        }
      });
    let checked = 0;
    const refused: string[] = [];
    for (const [id, text] of Object.entries(disk.topics)) {
      const inline = [...prose(text).matchAll(/`(\{"op":"update_clip"[^`\n]*)`/g)].map((m) => m[1]);
      for (const [where, value] of [...jsonBlocks(text).map((block, i) => [`block ${i}`, JSON.parse(block)] as const), ...inline.map((code) => ["inline", JSON.parse(code)] as const)]) {
        for (const op of (Array.isArray(value) ? value : [value]) as Record<string, unknown>[]) {
          if (op.op !== "update_clip") continue;
          checked++;
          if (!someKindTakes(op)) refused.push(`${id} ${where}: ${JSON.stringify(op.patch)}`);
        }
      }
    }
    expect(refused).toEqual([]);
    expect(checked).toBeGreaterThan(60);
    // It would catch a key inside a part, a number out of its range, or a part on no kind that takes it.
    const update = (patch: unknown) => ({ op: "update_clip", clipId: "x", patch });
    expect(someKindTakes(update({ style: { glowColor: "#ffffff", glowSize: 24 } }))).toBe(true);
    expect(someKindTakes(update({ style: { wobble: 1 } }))).toBe(false);
    expect(someKindTakes(update({ grade: { lift: { x: 2, y: 0, level: 0 } } }))).toBe(false);
    expect(someKindTakes(update({ tilt: { x: 90, y: 0 } }))).toBe(false);
    expect(someKindTakes(update({ shine: { at: 0, frames: 20 }, adjust: { glow: 0.5 } }))).toBe(false);
  });

  it("names only tools, tool inputs, ops and op fields that exist", async () => {
    const known = await knownNames();
    const unknown: string[] = [];
    let named = 0;
    for (const [file, text] of everyFile()) {
      const found = unknownNames(file, text, known);
      unknown.push(...found.unknown);
      named += found.named;
    }
    expect(unknown).toEqual([]);
    expect(named).toBeGreaterThan(400);
  });

  it("would catch an invented tool, op or field", async () => {
    const known = await knownNames();
    const made = [
      "Then call export_video to finish.",
      "Use `get_style` first.",
      "Set `fadeDuration` on the clip.",
      'Send {"op":"zoom_clip","clipId":"c1"}.',
      'Send `{"op":"update_clip","clipId":"c1","patch":{"wobble":1}}`.',
    ].join("\n");
    expect(unknownNames("made.md", made, known).unknown).toEqual([
      "made.md: export_video",
      "made.md: `get_style`",
      "made.md: `fadeDuration`",
      'made.md: `{"op":"update_clip","clipId":"c1","patch":{"wobble":1}}`',
      'made.md: op "zoom_clip"',
    ]);
    const real = 'Call get_project, then `update_clip` with `transitionIn`, or `{"op":"set_caption_style","clear":true}`.';
    expect(unknownNames("real.md", real, known).unknown).toEqual([]);
    expect(opProblems({ op: "remove_clip", clipId: "c1", wobble: 1 })).toEqual([".wobble: not a field of remove_clip"]);
    expect(opProblems({ op: "update_clip", clipId: "c1", patch: { volume: 0.5, wobble: 1 } })).toEqual([".patch.wobble: no clip has it"]);
    expect(opProblems({ op: "update_clip", clipId: "c1", patch: { transitionIn: null, volume: 0.5 } })).toEqual([]);
  });

  it("points only at topics that exist", () => {
    const ids = new Set<string>([...TOPIC_IDS, "style"]); // "style" is the space's saved Style, served by the guide
    const missing: string[] = [];
    let pointers = 0;
    for (const [file, text] of everyFile()) {
      for (const [, id] of text.matchAll(/\btopics? "([a-z0-9-]+)"/g)) {
        pointers++;
        if (!ids.has(id)) missing.push(`${file}: topic "${id}"`);
      }
      for (const [, id] of text.matchAll(/references\/([a-z0-9-]+)\.md/g)) {
        pointers++;
        if (!disk.topics[id]) missing.push(`${file}: references/${id}.md`);
      }
    }
    expect(missing).toEqual([]);
    expect(pointers).toBeGreaterThan(30);
  });

  it("puts an ease or a curve only on a keyframe with one after it, since an ease shapes the way to the next keyframe", () => {
    const found: string[] = [];
    let lists = 0;
    for (const [file, text] of everyFile()) {
      const values = [
        ...jsonBlocks(text).map((block, i) => [`block ${i}`, JSON.parse(block)] as const),
        ...[...prose(text).matchAll(/`(\{[^`\n]*\})`/g)].flatMap((m) => {
          try {
            return [["inline", JSON.parse(m[1]) as unknown] as const];
          } catch {
            return [];
          }
        }),
      ];
      for (const [where, value] of values) {
        lists += JSON.stringify(value).split('"at":').length > 2 ? 1 : 0;
        found.push(...lastKeyEases(value, `${file} ${where}`));
      }
      // A keyed property as get_project prints it, kf.scale=0:1~ease_out,89:1.15: no ease after its last keyframe.
      for (const [printed] of text.matchAll(/kf\.[a-zA-Z]+=(?:[-0-9.:~a-z_,]|\([^)]*\))+/g)) {
        if (printed.replace(/[,.]+$/, "").split(",").pop()!.includes("~")) found.push(`${file}: ${printed}`);
      }
    }
    expect(found).toEqual([]);
    expect(lists).toBeGreaterThan(20);
  });
});

describe("what the topics say about a style", () => {
  const OTHER_FORMATS = FormatId.options.filter((format) => format !== "short_9x16");
  // The y a topic gives a position, for a format it names or for "the other formats" (all the same).
  const expectedY = (formats: readonly FormatId[], position: "upper" | "middle" | "lower") => {
    const values = new Set(formats.map((format) => CAPTION_POSITION_Y[format][position]));
    expect(values.size, `${formats.join(", ")} share one ${position}`).toBe(1);
    return [...values][0];
  };

  it("give every caption position the y the editor's own table has, in every format", () => {
    let checked = 0;
    const wrong: string[] = [];
    for (const [file, text] of everyFile()) {
      for (const line of text.split("\n")) {
        // A table row per format: | formats | default y | keep y between | upper | middle | lower |
        const row = /^\| ([a-z0-9_, ]+) \| ([\d.]+) \| [^|]+ \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|$/.exec(line);
        if (row && row[1].split(", ").every((f) => (FormatId.options as string[]).includes(f))) {
          const formats = row[1].split(", ") as FormatId[];
          const [, , fallback, upper, middle, lower] = row.map(Number);
          for (const [position, y] of [["upper", upper], ["middle", middle], ["lower", lower]] as const) {
            checked++;
            if (y !== expectedY(formats, position)) wrong.push(`${file}: ${row[1]} ${position} ${y}`);
          }
          // Lower is where the editor puts captions before anyone moves them.
          if (fallback !== expectedY(formats, "lower")) wrong.push(`${file}: ${row[1]} default ${fallback}`);
          continue;
        }
        // "upper 0.25", "middle 0.45, lower 0.558", "Middle captions on short_9x16 sit at y 0.45", in prose.
        for (const m of line.matchAll(/\b(upper|middle|lower)\b(?: captions)?(?: on ([a-z0-9_]+))?(?: (?:sit at|is|at|as))?(?: y)? (\d+(?:\.\d+)?)\b/gi)) {
          const position = m[1].toLowerCase() as "upper" | "middle" | "lower";
          // Which format it is for: named with it, or the last one named before it on the line.
          const before = line.slice(0, m.index);
          const named = m[2] ?? [...before.matchAll(/short_9x16|9:16|other formats/g)].at(-1)?.[0];
          checked++;
          if (named === undefined) {
            wrong.push(`${file}: "${m[0]}" doesn't say which format it is for`);
            continue;
          }
          const formats = named === "other formats" ? OTHER_FORMATS : [named === "9:16" ? "short_9x16" : (named as FormatId)];
          if (Number(m[3]) !== expectedY(formats, position)) wrong.push(`${file}: "${m[0]}" (${named}) should be ${expectedY(formats, position)}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    // The captions table (6 numbers), your-style and final-check (6 each), and learn-a-style's example.
    expect(checked).toBeGreaterThanOrEqual(19);
  });

  it("read transitions at a past project's cuts with the same cutoffs Fill in from my videos uses", () => {
    const rule = disk.topics["learn-a-style"].split("\n").find((line) => line.startsWith("- Transitions:"))!;
    expect(rule).toContain('None, or under about 1 cut in 20, is "cuts". Up to about half is "few". More than half, a transition at most cuts, is "lots".');
    const byTheTopic = (share: number) => (share < 1 / 20 ? "cuts" : share <= 0.5 ? "few" : "lots");
    const none = transitionCounts();
    const project = (shots: number, atCuts: number): ProjectAnalysis => ({
      kind: "project",
      seconds: 30,
      format: "short_9x16",
      fps: 30,
      shots: { count: shots, averageSeconds: 1, medianSeconds: 1, firstSeconds: 1, perMinute: 60, transitions: { ...none, whip: atCuts } },
      text: { clips: 0, perMinute: 0, fonts: [], averageWords: 0, sizes: { small: 0, medium: 0, large: 0 } },
      captions: null,
      transitions: { ...none, whip: atCuts },
      textAnimations: {},
      music: null,
      speedChanges: 0,
      looks: {},
      effects: [],
    });
    // 22 shots have 21 cuts: a transition at 7 of them is a third, which is "few", not "lots".
    for (const [shots, atCuts] of [[22, 0], [41, 1], [22, 7], [22, 10], [22, 11], [22, 15], [22, 21]]) {
      expect(suggestStyle([project(shots, atCuts)]).transitions, `${atCuts} of ${shots - 1} cuts`).toBe(byTheTopic(atCuts / (shots - 1)));
    }
  });

  it("promise frame sheets from only as many videos as an agent is handed", () => {
    const promises: string[] = [];
    for (const [file, text] of everyFile()) {
      expect(text, file).not.toMatch(/(?:frame )?sheets? (?:of|for) each analyzed|grid of frames[^.]*\bfor each analyzed/);
      for (const [promise, count] of text.matchAll(/frame sheets from up to (\d+)|frames?[^.]*?, for up to (\d+)/g)) {
        promises.push(`${file}: ${promise}`);
        expect(Number(count ?? promise.match(/up to (\d+)/)![1]), `${file}: ${promise}`).toBe(AGENT_SHEETS);
      }
    }
    expect(promises.length).toBeGreaterThanOrEqual(4);
  });

  it("let a saved look sit on one adjustment layer or on each clip in the final check, never both", () => {
    const row = disk.topics["final-check"].split("\n").find((line) => line.startsWith("| look |"))!;
    expect(row).toContain("the look is in one place, never two");
    expect(row).toContain("one adjustment layer over the whole video has that look's numbers, at any amount");
    expect(row).toContain("When a layer covers the clips, leave their adjust alone");
    expect(row).not.toMatch(/If not, set them with update_clip/);
  });
});

describe("what the topics say about the built-in sounds", () => {
  // The topics work at 30 fps, where a sound's length and its hit are these many whole frames.
  const frames = (seconds: number) => Math.floor(seconds * 30);

  it("give every sound of the kit in sound-design's table, with its name, its length and its hit in seconds and in frames at 30 fps", () => {
    // The guide sends agents here for the kit: this table is the one list of it they read.
    const rows = disk.topics["sound-design"]
      .split("\n")
      .map((line) => /^\| (sfx:[a-z-]+) \| ([^|]+) \| ([\d.]+) \| ([\d.]+|no hit) \| (\d+) \| (\d+|no hit) \| [^|]+ \|$/.exec(line))
      .filter((m) => m !== null);
    expect(rows.map((m) => m[1])).toEqual(BUILT_IN_SOUNDS.map((s) => s.id));
    for (const [, id, name, seconds, anchor, length, hit] of rows) {
      const sound = builtInSound(id)!;
      const none = sound.anchor === 0;
      expect([name, Number(seconds), anchor, Number(length), hit], id).toEqual([sound.name, sound.seconds, none ? "no hit" : String(sound.anchor), frames(sound.seconds), none ? "no hit" : String(frames(sound.anchor))]);
    }
  });

  it("say which sounds that hit at their start still start before the cut at 30 frames a second, as their anchors put them", () => {
    const early = BUILT_IN_SOUNDS.filter((s) => s.group !== "whoosh" && s.group !== "riser" && frames(s.anchor) > 0);
    expect(early.length).toBeGreaterThan(0);
    const before = (n: number) => `${n} ${n === 1 ? "frame" : "frames"} before it`;
    expect(disk.topics["sound-design"]).toContain(`At 30 fps that is the cut itself for every sound whose hit is at its start, but ${andList(early.map((s) => `${s.id} (${before(frames(s.anchor))})`))}.`);
  });

  it("show the kit and mix lanes' own examples on one project, which the engine takes, each hit on the cut the topic says", () => {
    const topic = disk.topics["sound-design"];
    const [kit] = blocksOf(sectionOf("sound-design", "Every kind on one project"));
    expect(kit).toEqual([EXAMPLE_IMPACT, EXAMPLE_SOUND_TRACK, EXAMPLE_WHOOSH, EXAMPLE_RISER, EXAMPLE_ECHO]);
    expect(blocksOf(topic)).toContainEqual(EXAMPLE_MIX_DOWN);
    // The sample project has an audio track a1, as the topic says.
    const d = runOps(sampleDoc(), [kit, EXAMPLE_MIX_DOWN]);
    const hit = lineOf(d, "hit");
    expect(hit).toContain('asset="sfx:impact-deep"');
    expect(hit).toContain('sound={"echo":0.4,"echoTime":0.25}');
    expect(describeDoc(d, { detail: true })).toContain('Mix: {"volume":0.8}');
    // Each starts floor(anchor × 30) before its cut, so its hit lands on it.
    for (const [example, cut] of [[EXAMPLE_IMPACT, 120], [EXAMPLE_WHOOSH, 90], [EXAMPLE_RISER, 300]] as const) {
      expect(example.clip.start, example.clip.id).toBe(cut - frames(builtInSound(example.clip.assetId)!.anchor));
    }
    // add_media's input, as its own test sends it (tests/mcp/built-in-sounds.test.ts).
    expect(topic).toContain(`\`${JSON.stringify(EXAMPLE_ADD_IMPACT)}\``);
  });

  it("teach the echo, the reverb and the width with the clean-up's own ranges, and that a fade out takes the ring", () => {
    const topic = disk.topics["sound-design"];
    expect(topic).toContain(`echoTime (${ECHO_SECONDS_MIN} to ${ECHO_SECONDS_MAX} seconds between repeats, ${ECHO_SECONDS} when left out)`);
    expect(topic).toContain(`for up to ${RING_SECONDS_MAX} seconds, never past the project's end, and not at all when the clip has a fadeOut`);
    for (const phrase of ["**echo** (0 to 1)", "**reverb** (0 to 1)", "reverbSize (0 a small room to 1 a hall", "**width** runs from -1 (one channel) through 0 (as recorded) to 1 (wide)", "echoTime and reverbSize alone switch nothing on"]) {
      expect(topic, phrase).toContain(phrase);
    }
  });

  it("show in music-and-sound the editor's Clean up voice, a keyed volume and a track's volume, which the engine takes and get_project prints", () => {
    const blocks = blocksOf(disk.topics["music-and-sound"]).flat() as Record<string, unknown>[];
    const cleanUp = blocks.find((op) => op.op === "update_clip" && isDeepStrictEqual((op.patch as { sound?: unknown }).sound, VOICE_CLEANUP));
    const ducked = blocks.find((op) => op.op === "update_clip" && ((op.patch as { keyframes?: { volume?: unknown[] } }).keyframes?.volume?.length ?? 0) > 0);
    const trackVolume = blocks.find((op) => op.op === "update_track" && (op.patch as { volume?: number }).volume === 0.5);
    expect([cleanUp, ducked, trackVolume].every(Boolean)).toBe(true);
    // On the long audio clip of every kind's project, so every keyframe fits.
    const d = runOps(everyKindDoc(), [{ ...cleanUp, clipId: "audio" }, { ...ducked, clipId: "audio" }, { ...trackVolume, trackId: "track-audio" }]);
    const line = lineOf(d, "audio");
    for (const part of [' sound={"lowCut":true', '"gate":0.25', '"mid":3', '"denoise":0.4', " kf.volume=111:0.8,120:0.2"]) expect(line, part).toContain(part);
    expect(describeDoc(d, { detail: true })).toContain('Track track-audio [audio] "audio" (vol=0.5)');
  });

  it("separate a video's sound with its speed keys too, as the editor's Separate audio does, so a ramped clip's sound keeps up", () => {
    let told = 0;
    for (const [file, text] of everyFile()) {
      for (const line of text.split("\n").filter((l) => /audio clip of the same (video )?asset/.test(l))) {
        told++;
        expect(line, file).toContain("keyframes.speed");
        // Separate audio also takes the video's sound settings, pan and keyed volume over, and clears the keyed volume
        // the video had, which would sound over its volume of 0.
        expect(line, file).toMatch(/sound, pan and keyframes\.volume/);
        expect(text, file).toContain("keyframes.volume to [] if it had any");
      }
    }
    expect(told).toBeGreaterThanOrEqual(3);
  });

  it("never say get_project leaves out a track's volume or a clip's pan, which it prints", () => {
    for (const [file, text] of everyFile()) expect(text, file).not.toMatch(/doesn't (list|show) a track's volume|doesn't list a track's volume or a clip's pan/);
    expect(disk.topics["music-and-sound"]).toContain("`get_project` shows each clip's vol, pan, fades and sound settings, and a track's volume as vol= after its name.");
  });

  it("name only sounds the kit has, and never run a clip of one past its length", () => {
    let named = 0;
    for (const [file, text] of everyFile()) {
      for (const [id] of text.matchAll(/sfx:[a-z][a-z-]*[a-z]/g)) {
        named++;
        expect(builtInSound(id), `${file}: ${id}`).toBeDefined();
      }
      for (const block of jsonBlocks(text)) {
        const value = JSON.parse(block) as unknown;
        for (const op of (Array.isArray(value) ? value : [value]) as { op: string; clip?: { assetId?: string; in: number; duration: number; speed: number } }[]) {
          const sound = op.op === "add_clip" && op.clip?.assetId ? builtInSound(op.clip.assetId) : undefined;
          if (sound) expect(op.clip!.in + op.clip!.duration * op.clip!.speed, `${file}: ${sound.id}`).toBeLessThanOrEqual(frames(sound.seconds));
        }
      }
    }
    expect(named).toBeGreaterThan(30);
  });
});

describe("what light-and-effects says, held to the code", () => {
  const topic = () => disk.topics["light-and-effects"];
  // A table's rows as cells, for the rows whose first cell is one of names (bare or quoted).
  const rowsOf = (text: string, names: readonly string[]) =>
    text
      .split("\n")
      .filter((line) => line.startsWith("| "))
      .map((line) => line.slice(2, -2).split(" | "))
      .filter((cells) => names.includes(cells[0].replace(/"/g, "")));

  it("gives every kind of light in its table, in order, with what its density draws and the colors it starts in", () => {
    const rows = rowsOf(topic(), LIGHT_KINDS);
    expect(rows.map((cells) => cells[0])).toEqual(LIGHT_KINDS.map((kind) => `"${kind}"`));
    for (const [name, , density, , starts] of rows) {
      const kind = name.replace(/"/g, "") as (typeof LIGHT_KINDS)[number];
      const fewest = lightMotes({ light: kind, density: 0 });
      const most = lightMotes({ light: kind, density: 1 });
      expect(density, kind).toMatch(new RegExp(`^${fewest > 0 ? `${fewest} to` : "up to"} ${most} [a-z]+$`));
      const colors = LIGHT_COLORS[kind];
      expect(starts, kind).toBe(colors.color2 ? `${colors.color} and ${colors.color2}` : colors.color);
    }
    expect(topic()).toContain(`A light draws at most ${LIMITS.lightMotes} motes`);
    // A light's own in and its way in are both written in= on its line: the topic says which is which.
    expect(topic()).toContain("two in= tokens");
  });

  it("gives every field of a light its range and what it is when left out, as the code has them", () => {
    const rows = new Map(rowsOf(topic(), ["light", "seed", "color", "color2", "size", "density", "speed", "angle", "in"]).map((cells) => [cells[0], cells]));
    expect([...rows.keys()]).toEqual(["light", "seed", "color", "color2", "size", "density", "speed", "angle", "in"]);
    for (const field of ["seed", "size", "density", "speed", "angle"] as const) {
      expect(rows.get(field)![1], field).toBe(`${LIGHT_RANGE[field].min} to ${LIGHT_RANGE[field].max}`);
    }
    for (const field of ["size", "density", "speed", "angle", "in", "color2"] as const) expect(rows.get(field)![2], field).toBe(String(LIGHT_DEFAULTS[field]));
    for (const field of ["light", "seed", "color"]) expect(rows.get(field)![2], field).toBe("needed");
  });

  it("gives every adjust number its range, as the clip's schema has it, in color-and-looks or here", () => {
    const rows = [...rowsOf(disk.topics["color-and-looks"], ADJUST_KEYS), ...rowsOf(topic(), ADJUST_KEYS)];
    for (const key of ADJUST_KEYS) {
      const row = rows.find((cells) => cells[0] === key);
      expect(row, key).toBeDefined();
      const range = (Adjust.shape[key] as unknown as { unwrap(): { minValue: number; maxValue: number } }).unwrap();
      expect(row![1], key).toBe(`${range.minValue} to ${range.maxValue}`);
    }
    // The guide's line on what needs the graphics card is the export's; the topic says the same of these numbers.
    expect(STYLE_KEYS[0]).toBe("sharpen");
    expect(topic()).toContain("Every number from sharpen down is drawn on the graphics card once it is above 0");
    const share = (fraction: number) => `${Number((fraction * 100).toFixed(1))}%`;
    expect(topic()).toContain(`${share(GLOW_REACH_LEAST)} of the frame's shorter side at 0, ${share(GLOW_REACH_MOST)} at 1`);
  });

  it("shows the light lane's own examples on one project, which the engine takes, and the project text shows them", () => {
    const [ops] = blocksOf(sectionOf("light-and-effects", "A flare and a leak on one project"));
    expect(ops).toEqual([EXAMPLE_LIGHTS_TRACK, EXAMPLE_FLARE, EXAMPLE_FLARE_CROSSING, EXAMPLE_LEAK]);
    const d = runOps(sampleDoc(), [ops]);
    expect(lineOf(d, "flare1")).toContain('light="flare" seed=7 color="#ffe2b8" color2="#7fb4ff"');
    expect(lineOf(d, "leak1")).toContain('light="leak" seed=21');
  });
});

describe("what color-and-looks says, held to the code", () => {
  it("shows the color and track lanes' own examples on one project, which the engine takes one after another", () => {
    const [ops] = blocksOf(sectionOf("color-and-looks", "Every color change on one project"));
    expect(ops).toEqual([...GLOW_EXAMPLES.bloom, ...GLOW_EXAMPLES.punchIn, ...COLOR_EXAMPLES.deeperSky, EXAMPLE_BLUR_A_FACE]);
    // The sample project with an overlay track o1 over its videos, for the adjustment layer.
    const d = runOps(sampleDoc(), [{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, ops]);
    expect(clipOf(d, "c1")).toMatchObject({ adjust: { glow: 0.6, glowSpread: 0.6, glowThreshold: 0.7 }, grade: COLOR_EXAMPLES.deeperSky[0].patch.grade });
    expect(clipOf(d, "c2")).toMatchObject({ keyframes: GLOW_EXAMPLES.punchIn[0].patch.keyframes });
    expect(clipOf(d, "blur1")).toMatchObject({ type: "adjustment", adjust: { blur: 24 } });
  });

  it("gives a curve's points as many as the code allows, and every blend mode", () => {
    const topic = disk.topics["color-and-looks"];
    expect(topic).toContain(`each a list of 2 to ${LIMITS.curvePoints} points`);
    expect(topic).toContain(BlendMode.options.map((mode) => `"${mode}"`).join(", ").replace(/, ("[a-z-]+")$/, " or $1"));
  });
});

describe("what on-screen-text says, held to the code", () => {
  it("says a glow fades out by about as far as the drawing's widest pass reaches", () => {
    const text = disk.topics["on-screen-text"];
    expect(text).toContain(`a soft falloff that runs on from letter to letter and fades out by about ${GLOW_WIDE} times glowSize`);
    expect(text).toContain(`| glowSize | 0 to 400 | with glowColor: the glow's size in project pixels, its falloff fading out by about ${GLOW_WIDE} times it; 0 until set |`);
  });

  it("gives every number of a text's style its range, as the style's schema has it", () => {
    const text = disk.topics["on-screen-text"];
    const shape = TextStyle.shape as unknown as Record<string, { unwrap?: () => { minValue?: number | null; maxValue?: number | null } }>;
    let checked = 0;
    for (const [key, field] of Object.entries(shape)) {
      const inner = field.unwrap?.();
      if (key === "fontSize" || key === "fontWeight" || typeof inner?.minValue !== "number" || typeof inner.maxValue !== "number") continue;
      checked++;
      expect(text, key).toMatch(new RegExp(`^\\| ${key} \\| ${inner.minValue} to ${inner.maxValue} \\|`, "m"));
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it("shows the text lane's own examples on one text, which the engine takes one after another, and the project text shows them", () => {
    const [ops] = blocksOf(sectionOf("on-screen-text", "Every look on one text"));
    expect(ops).toEqual([EXAMPLE_TITLE_SPACED, EXAMPLE_TITLE_GLOW, EXAMPLE_BUILD_RISE_FROM_MIDDLE, EXAMPLE_SHINE, EXAMPLE_TITLE_DESIGNED, EXAMPLE_SPANS]);
    const d = runOps(sampleDoc(), [ops]);
    const x1 = lineOf(d, "x1");
    for (const part of [
      '"COMING SOON"',
      "letterSpacing=0.4",
      "wrap=false",
      'glowColor="#00c8ff"',
      "glowSize=24",
      'anim-in=custom 1.00s {"by":"letter","stagger":0.4,"order":"center","from":{"y":0.6,"opacity":0,"blur":12}}',
      'shine={"at":20,"frames":24}',
      `spans=${JSON.stringify(EXAMPLE_SPANS.patch.spans)}`,
    ]) {
      expect(x1, part).toContain(part);
    }
    expect(clipOf(d, "x1")).toMatchObject({ spans: EXAMPLE_SPANS.patch.spans });
    const designed = d.tracks[1].clips.find((clip) => clip.type === "text" && clip.text === "THE RETURN");
    expect(designed).toMatchObject({ style: EXAMPLE_TITLE_DESIGNED.clip.style });
    for (const phrase of ["custom needs from, and no other preset takes it", "frames is the whole build"]) expect(disk.topics["on-screen-text"], phrase).toContain(phrase);
  });

  it("takes the marker it looked through away again with the sight lane's op, which the engine takes with the id the add made", () => {
    const blocks = blocksOf(sectionOf("on-screen-text", "A designed title, step by step"));
    const add = blocks.find((op) => (op as { op: string }).op === "add_marker") as OpInput;
    expect(blocks).toContainEqual(EXAMPLE_LOOK_MARKER_GONE);
    const marked = runOps(everyKindDoc(), [add]);
    const id = marked.markers![0].id;
    expect(runOps(marked, [{ ...EXAMPLE_LOOK_MARKER_GONE, markerId: id }]).markers ?? []).toEqual([]);
  });
});

describe("what color-and-looks says about film looks", () => {
  it("gives every film look's patch whole under the look's own line, as the color code makes it, and the None patch", () => {
    const text = disk.topics["color-and-looks"];
    const from = text.indexOf("## Film looks");
    const section = text.slice(from, text.indexOf("\n## ", from + 1));
    const blocks = jsonBlocks(section).map((block) => JSON.parse(block) as unknown);
    for (const look of FILM_LOOKS) {
      const at = section.indexOf(`- "${look.id}", ${look.label}:`);
      expect(at, look.id).toBeGreaterThan(-1);
      expect(JSON.parse(jsonBlocks(section.slice(at))[0]), look.id).toEqual({ op: "update_clip", clipId: "c1", patch: filmLookPatch(look) });
    }
    expect(blocks).toContainEqual({ op: "update_clip", clipId: "c1", patch: filmLookPatch(null) });
  });
});

describe("what transitions-and-motion says about a cut and an ease", () => {
  const topic = () => disk.topics["transitions-and-motion"];
  // The transition kinds a sentence names, as whole words.
  const kindsIn = (sentence: string) => TransitionKind.options.filter((kind) => new RegExp(`\\b${kind}\\b`).test(sentence));

  it("names as going from the clip before, and as leaving it playing underneath, exactly the kinds the drawing blends from it", () => {
    // Each sentence that says which kinds go from one picture to the other, and the whole bullet that says what each
    // does to the clip before.
    const lines = topic().split("\n");
    const sentences = [
      ...lines.flatMap((line) => line.split(/(?<=\.) /)).filter((s) => /goe?s? from one picture to the other/.test(s)),
      ...lines.filter((line) => line.startsWith("- The outgoing clip (a video, image, or nest trimmed at its end) keeps playing under the new one")),
    ];
    expect(sentences.length).toBeGreaterThanOrEqual(3);
    for (const sentence of sentences) expect(new Set(kindsIn(sentence)), sentence).toEqual(FROM_BEFORE);
  });

  it("says only a video or image coming in goes from the clip before, a video, image or nest trimmed at its end, as the drawing finds that clip", () => {
    for (const words of [
      "goes from one picture to the other when that clip is a video or image. Anywhere else, and on a nest, shape or light, it brings the clip in over what is under it.",
      '| "push" | In only. The clip slides in a whole frame. At a cut, the clip before it slides out the same way. |',
      "That happens at a cut: the incoming clip is a video or image, it starts on the exact frame the outgoing one ends, on the same track",
      // A nest played to its timeline's end has nothing to show past it and keeps its way out (asDrawn, held in the guide's test).
      "- The outgoing clip (a video, image, or nest trimmed at its end) keeps playing under the new one",
      "- With a gap of even one frame, the clips on different tracks, or a nest, shape or light coming in, they bring the clip in over whatever is under it, as a fade does (black on the bottom track), and a push is a slide in. A text's animationIn always comes in that way.",
      "The incoming clip has to be a video or image and start on the exact frame the outgoing one ends",
    ]) {
      expect(topic()).toContain(words);
    }
    // c2 of the sample project starts on v1 where c1 ends. Each kind of clip that takes a way in, put in its place.
    const comingIn = ["video", "image", "nest", "shape", "light", "placeholder", "text"] as const;
    // Each kind of clip a video's or image's track can hold, put in c1's place. An adjustment layer is found as well,
    // but has no picture of its own to play on underneath, so the topic names the other three.
    const before = [...new Set([...TRACK_ACCEPTS.video, ...TRACK_ACCEPTS.overlay, "placeholder"])];
    for (const kind of FROM_BEFORE) {
      const doc = runOps(sampleDoc(), [{ op: "update_clip", clipId: "c2", patch: { transitionIn: { kind, frames: 10, ...(kind === "custom" ? { from: { opacity: 0 } } : {}) } } }]);
      const [v1, c1, c2] = [doc.tracks[0], clipOf(doc, "c1"), clipOf(doc, "c2")];
      for (const type of comingIn) {
        const coming = { ...c2, type } as typeof c2;
        expect(crossfadeFrom({ ...v1, clips: [c1, coming] }, coming)?.id ?? null, `${kind} into a ${type}`).toBe(type === "video" || type === "image" ? "c1" : null);
      }
      const found = before.filter((type) => {
        const from = { ...c1, type } as typeof c1;
        return crossfadeFrom({ ...v1, clips: [from, c2] }, c2) === from;
      });
      expect(found.sort(), kind).toEqual(["adjustment", "image", "nest", "video"]);
    }
  });

  it("says how each kind travels when it is given no ease, as the drawing does", () => {
    const { slow, inOut, other } = defaultEaseGroups();
    expect(other).toEqual([]);
    expect(topic()).toContain(`Left out, ${andList(slow)} slow into rest, ${andList(inOut)} ease in and out, and the others run evenly.`);
  });

  it("says a tilt needs the graphics card and a camera does not, as the export finds", () => {
    const tilted = applyOps(everyKindDoc(), prepareOps([{ op: "update_clip", clipId: "text", patch: { tilt: { x: 60, y: 0 } } }])).doc;
    const moved = applyOps(everyKindDoc(), prepareOps([{ op: "update_clip", clipId: "camera", patch: { keyframes: { scale: [{ at: 0, value: 1 }, { at: 60, value: 1.2 }] } } }])).doc;
    expect(needsFinisher(everyKindDoc())).toBe(false);
    expect([needsFinisher(tilted), needsFinisher(moved)]).toEqual([true, false]);
    expect(topic()).toContain("A tilt is drawn on the graphics card, and an export in a browser without one stops with a message about effects. A camera needs none.");
    expect(topic()).not.toContain("Both are drawn on the graphics card");
  });
});

describe("what transitions-and-motion says, held to the code", () => {
  it("shows the motion, tilt and camera lanes' own examples on one project, which the engine takes one after another", () => {
    const [ops] = blocksOf(sectionOf("transitions-and-motion", "Every motion on one project"));
    expect(ops).toEqual([EXAMPLE_CUSTOM_IN, EXAMPLE_WIPE, EXAMPLE_MOTION_BLUR, EXAMPLE_TILT_FLOOR, EXAMPLE_TILT_SWING, EXAMPLE_CAMERA_TRACK, EXAMPLE_CAMERA_PUSH, EXAMPLE_DEPTH_PINNED]);
    const d = runOps(sampleDoc(), [ops]);
    expect(clipOf(d, "c1")).toMatchObject({ transitionIn: EXAMPLE_CUSTOM_IN.patch.transitionIn });
    expect(clipOf(d, "c2")).toMatchObject({ transitionIn: EXAMPLE_WIPE.patch.transitionIn });
    expect(clipOf(d, "x1")).toMatchObject({ motionBlur: 0.5, tilt: { x: 65, y: 0 }, depth: 0 });
    // The camera's track is after the video's and the text's, so it moves both.
    expect(d.tracks.map((t) => t.id).slice(0, 3)).toEqual(["v1", "t1", "cam"]);
    expect(clipOf(d, "push").type).toBe("camera");
  });

  it("shows a hand-shaped curve the engine takes as written, on a video and on a text, and get_project prints it", () => {
    const curved = blocksOf(disk.topics["transitions-and-motion"]).find((op) => isDeepStrictEqual((op as { patch?: { keyframes?: unknown } }).patch?.keyframes, EXAMPLE_CURVED_KEYFRAMES));
    expect(curved).toBeDefined();
    const d = runOps(everyKindDoc(), ["video", "text"].map((clipId) => ({ ...(curved as object), clipId })));
    for (const id of ["video", "text"]) expect(clipOf(d, id), id).toMatchObject({ keyframes: EXAMPLE_CURVED_KEYFRAMES });
    expect(lineOf(d, "video")).toContain(" kf.scale=0:1~curve(0.3 0 0.2 1.4),20:1.2");
  });
});

describe("what speed-and-time says on one small project", () => {
  it("shows the speed lane's own examples and the two for backward and held, each taken by the engine on the sample project, using the footage it says", () => {
    const blocks = blocksOf(sectionOf("speed-and-time", "Four changes on one small project"));
    expect(blocks).toEqual([EXAMPLE_SLOW_TO_HALF_KEEPING_ITS_FOOTAGE, EXAMPLE_BACKWARD, EXAMPLE_FREEZE, EXAMPLE_RAMP_DOWN_KEEPING_ITS_FOOTAGE]);
    const [slow, backward, freeze, ramp] = blocks.map((example) => runOps(sampleDoc(), [example]));
    expect(clipOf(slow, "c2")).toMatchObject({ speed: 0.5, frameBlend: true, duration: 60 });
    expect(sourceRange(clipOf(slow, "c2") as MediaClip)).toEqual({ from: 0, to: 30 });
    // Backward, in is the latest frame it uses: the same 30 frames, played the other way.
    expect(isReversed(clipOf(backward, "c2") as MediaClip)).toBe(true);
    expect(sourceRange(clipOf(backward, "c2") as MediaClip)).toEqual({ from: 0, to: 30 });
    expect(isHeld(clipOf(freeze, "c1") as MediaClip)).toBe(true);
    expect(sourceRange(clipOf(freeze, "c1") as MediaClip)).toEqual({ from: 12, to: 13 });
    expect(clipOf(ramp, "c2")).toMatchObject({ duration: 40 });
    expect(sourceRange(clipOf(ramp, "c2") as MediaClip)).toEqual({ from: 0, to: 30 });
  });
});

describe("what speed-and-time says about a freeze", () => {
  it("has a hold made by hand take every part of the clip's look that the editor's Freeze frame gives its hold", () => {
    // A video with every part of a look a hold can carry, frozen in the editor.
    const look = {
      grade: filmLookPatch(FILM_LOOKS[0]).grade,
      adjust: { contrast: 0.2 },
      blend: "screen",
      chroma: { color: "#00ff00", tolerance: 0.3, softness: 0.1 },
      mask: { shape: "ellipse", x: 0.5, y: 0.5, width: 0.6, height: 0.6, feather: 0.2, invert: false },
      rounding: 0.2,
      motionBlur: 0.5,
      tilt: { x: 20, y: 0 },
      depth: 0.5,
    };
    const doc = applyOps(everyKindDoc(), prepareOps([{ op: "update_clip", clipId: "video", patch: look } as OpInput])).doc;
    let n = 0;
    const frozen = freezeFrameOps(doc, ["video"], 10, () => `f${n++}`);
    const held = frozen.ok ? frozen.ops.find((op) => op.op === "add_clip") : undefined;
    expect(held?.op).toBe("add_clip");
    // What it takes beyond the file, the times and the place every add_clip of a video gives. Its steadying is left
    // out: get_project says only how much larger a steadied clip is drawn, not its moves, so it cannot be copied.
    const basic = ["id", "type", "assetId", "start", "duration", "in", "speed", "volume", "transform"];
    const taken = Object.keys(held?.op === "add_clip" ? held.clip : {}).filter((key) => !basic.includes(key));
    expect(taken.sort()).toEqual(["adjust", "blend", "chroma", "depth", "grade", "mask", "motionBlur", "rounding", "tilt"]);
    const said = disk.topics["speed-and-time"].split("\n").find((line) => line.startsWith("Use the clip's own assetId from `get_project`"));
    expect(said).toBeDefined();
    expect(said).toContain("transform");
    for (const key of taken) expect(said, key).toContain(`\`${key}\``);
  });
});

describe("what the topics say about emphasis", () => {
  it("never teach highlight word: old projects keep it, but agents are pointed at captions and spans", () => {
    for (const [file, text] of everyFile()) expect(text, file).not.toMatch(/highlight[_ ]word/i);
  });

  it("never sell a shake or a pulse for a moment: it's a rare accent, not a call to action or a punch line", () => {
    const sentences = everyFile().flatMap(([file, text]) => text.split(/(?<=[.!?])\s+|\n/).map((sentence) => [file, sentence] as const));
    const about = sentences.filter(([, sentence]) => /\b(shake|pulse|emphasis)\b/i.test(sentence));
    expect(about.length).toBeGreaterThanOrEqual(5);
    for (const [file, sentence] of about) expect(sentence, file).not.toMatch(/call to action|punch line|a fail\b|a joke/i);
  });

  it("set every shake or pulse they show small, in code blocks and inline", () => {
    const shown = everyFile().flatMap(([file, text]) => [...text.matchAll(/\{"preset":"(?:shake|pulse)"[^}]*\}/g)].map((m) => [file, m[0]] as const));
    expect(shown.length).toBeGreaterThanOrEqual(1);
    for (const [file, emphasis] of shown) expect(Number(emphasis.match(/"amount":([\d.]+)/)?.[1] ?? 1), `${file}: ${emphasis}`).toBeLessThan(1);
  });
});

describe("what the topics say about looking and about a trailer, held to the code", () => {
  it("send the last pass to the contact sheet, with the picture's own cursor, as the guide's Seeing your work does", () => {
    const check = disk.topics["final-check"];
    expect(check).toContain("\n## Look at the frames\n");
    expect(check).toContain(`\`get_project\` with cursor ${PICTURE_CURSOR} returns a contact sheet`);
    for (const said of ["You can't see the frames.", "You can't watch or listen.", "You checked numbers, not pictures"]) expect(check, said).not.toContain(said);
    // The sheet's frames are the middles of equal parts, so neither the first frame nor the last is one of them
    // unless a marker puts it there, as the topic says.
    const doc = sampleDoc();
    const last = docDuration(doc) - 1;
    expect(previewSheetFrames(doc).frames).not.toContain(0);
    expect(previewSheetFrames(doc).frames).not.toContain(last);
    const marked = runOps(doc, [{ op: "add_marker", marker: { at: 0, name: "first" } }, { op: "add_marker", marker: { at: last, name: "last" } }]);
    expect(previewSheetFrames(marked).markers).toEqual([0, last]);
    // Every file that names the picture's cursor names the one get_project takes.
    for (const [file, text] of everyFile()) for (const [, cursor] of text.matchAll(/cursor (\d{6,})/g)) expect(Number(cursor), file).toBe(PICTURE_CURSOR);
  });

  it("lay a trailer's beats in story-shapes on the frames sound-design times its sound to", () => {
    const shape = disk.topics["story-shapes"];
    const sound = sectionOf("sound-design", "A trailer's sound, step by step");
    expect(sound).toContain("A whip at the cut at frame 90, the title \"RACE DAY\" lands at frame 240, and the end card starts at frame 810.");
    for (const row of ["| 0–3 s | 0–90 | Cold open", "| 3–8 s | 90–240 | The build: a whip in", "| 8–12 s | 240–360 | The title lands on a hit", "| 27–30 s | 810–900 | The end card"]) expect(shape, row).toContain(row);
    expect(shape).toContain("recap, how-to, reveal, talking head, vlog, promo, event, before/after, list or trailer.");
  });

  it("put the lights' track after the Color track and before the camera's, at the indexes light-and-effects gives", () => {
    const topic = disk.topics["light-and-effects"];
    expect(topic).toContain("since an adjustment layer changes only the tracks before its own");
    expect(topic).toContain("(in a new project, Lights at index 2 and Camera at 3)");
    const tracks = runOps(createEmptyDoc("long_16x9"), [
      { op: "add_track", track: { id: "color", kind: "overlay", name: "Color" }, index: 1 },
      { op: "add_track", track: { id: "lights", kind: "overlay", name: "Lights" }, index: 2 },
      { op: "add_track", track: { id: "cam", kind: "overlay", name: "Camera" }, index: 3 },
    ]).tracks.map((t) => t.id);
    expect(tracks).toEqual(["v1", "color", "lights", "cam", "t1", "a1"]);
    // A camera moves lights and never an adjustment layer.
    expect(takesDepth({ type: "light" })).toBe(true);
    expect(takesDepth({ type: "adjustment" })).toBe(false);
  });

  it("work out the race-day title's width against the 16:9 safe area, as the safe area's margins give it", () => {
    const zone = safeAreaMargins({ format: "long_16x9" });
    const safeWidth = Math.round(1920 * (1 - zone.left - zone.right));
    expect(safeWidth).toBe(1728);
    const width = (spacing: number) => Math.round("RACE DAY".length * 160 * (0.45 + spacing));
    expect(disk.topics["on-screen-text"]).toContain(`about 8 × 160 × (0.45 + 0.35) = ${width(0.35).toLocaleString("en")} px wide, and ${width(0.45).toLocaleString("en")} at the 0.45 step 4 opens it to: well inside the ${safeWidth.toLocaleString("en")} px of the safe area`);
  });
});

describe("what the topics teach from a trailer's review, held to the code", () => {
  const named = (calls: Call[], name: string) => calls.filter((call) => call[0] === name);
  // The one line of a topic that starts so.
  const topicLine = (id: string, start: string) => {
    const line = disk.topics[id].split("\n").find((l) => l.startsWith(start));
    expect(line, `${id}: ${start}`).toBeDefined();
    return line!;
  };
  // The sample project (c1 0–30, then c2 on v1) with c2 wiped in at the cut over 12 frames, and a lights track.
  const WIPE = 12;
  const wiped = (more: unknown[] = []) =>
    runOps(sampleDoc(), [
      { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "wipe", frames: WIPE, direction: "left" } } },
      { op: "add_track", track: { id: "lights", kind: "overlay", name: "Lights" }, index: 1 },
      ...more,
    ]);
  const embers = (extra: Record<string, unknown>) => ({ op: "add_clip", trackId: "lights", clip: { id: "e1", type: "light", light: "embers", seed: 1, color: "#ff7a2a", start: 0, blend: "screen", transform: { ...DEFAULT_TRANSFORM }, ...extra } });
  const drawnAt = (doc: TimelineDoc, frame: number) => drawnClips(doc, frame).map(({ clip, tail }) => `${clip.id}${tail ? " tail" : ""}`);

  it("run a light over a shot on to the end of the transition the next shot blends in with, as the shot plays on under it and the light does not", () => {
    // The bullet's first sentence names the kinds; a later one gives the light a fade.
    const [kinds] = topicLine("light-and-effects", "- At a cut where the next video or image comes in with").split(/(?<=\.) /);
    expect(new Set(TransitionKind.options.filter((kind) => new RegExp(`\\b${kind}\\b`).test(kinds)))).toEqual(FROM_BEFORE);
    // A light that ends on the cut is gone while the shot before still plays under the wipe.
    const ending = wiped([embers({ duration: 30 })]);
    expect(drawnAt(ending, 29)).toContain("e1");
    for (let frame = 30; frame < 30 + WIPE; frame++) expect(drawnAt(ending, frame), `${frame}`).toEqual(expect.arrayContaining(["c1 tail"]));
    expect(drawnAt(ending, 30)).not.toContain("e1");
    // Run on the wipe's frames past the cut with a fade out of as many, it is there until the shot has gone, and no longer.
    const carried = wiped([embers({ duration: 30 + WIPE, transitionOut: { kind: "fade", frames: WIPE } })]);
    for (let frame = 30; frame < 30 + WIPE; frame++) expect(drawnAt(carried, frame), `${frame}`).toEqual(expect.arrayContaining(["c1 tail", "e1"]));
    expect(drawnAt(carried, 30 + WIPE)).not.toContain("c1 tail");
    expect(drawnAt(carried, 30 + WIPE)).not.toContain("e1");
  });

  it("place embers and sparks by the field's x, y and scale, as the drawing does: born between y + 0.3 and y + 0.55 of scale in 16:9 at size 1, across the field's width", () => {
    expect(disk.topics["light-and-effects"]).toContain("between y + 0.3 × scale and y + 0.55 × scale of the frame's height");
    expect(disk.topics["light-and-effects"]).toContain("y to the flames minus about 0.4 × scale");
    // The frame moves the light's own space to its x and y and scales it by its scale, motes and all.
    const doc = runOps(createEmptyDoc("long_16x9"), [
      { op: "add_track", track: { id: "lights", kind: "overlay", name: "Lights" }, index: 1 },
      { op: "add_clip", trackId: "lights", clip: { id: "e1", type: "light", light: "embers", seed: 1, color: "#ff7a2a", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM, x: 0.3, y: 0.6, scale: 0.25 } } },
    ]);
    const onFrame = fakeCtx();
    (onFrame.ctx as unknown as { canvas: unknown }).canvas = { width: 1920, height: 1080 };
    drawFrame(onFrame.ctx, doc, 10, { finish: null, makeLayer: () => null });
    expect(named(onFrame.calls, "translate")[0]).toEqual(["translate", 0.3 * 1920, 0.6 * 1080]);
    expect(named(onFrame.calls, "scale")[0]).toEqual(["scale", 0.25, 0.25]);
    // In its own space, a 1920 × 1080 frame at size 1: one mote followed frame by frame (600 a second, so it moves
    // little between two), and where it is on the first frame of each new life.
    const H = 1080;
    const births = (kind: "embers" | "sparks", speed: number) => {
      const found: { x: number; y: number }[] = [];
      for (let seed = 1; seed <= 30; seed++) {
        const clip = { id: "l1", type: "light", light: kind, seed, color: "#ff7a2a", start: 0, duration: 1200, speed, density: 1 / lightMotes({ light: kind, density: 1 }), transform: { ...DEFAULT_TRANSFORM } } as LightClip;
        let last: { x: number; y: number } | null = null;
        for (let frame = 0; frame < 1200; frame++) {
          const { ctx, calls } = fakeCtx();
          drawLight(ctx, { width: 1920, height: H, fps: 600 }, clip, frame, clip.transform);
          // An ember is three dots, its body the second; a spark is moved to its place.
          const arcs = named(calls, "arc");
          const at = kind === "embers" ? (arcs.length === 3 ? arcs[1] : null) : (named(calls, "translate")[0] ?? null);
          if (!at) continue;
          const now = { x: at[1] as number, y: at[2] as number };
          // Within a life it moves well under a hundredth of the frame's height a frame; a jump is the next life.
          if (last && Math.hypot(now.x - last.x, now.y - last.y) > H / 100) found.push(now);
          last = now;
        }
      }
      return found;
    };
    for (const [kind, speed] of [["embers", 4], ["sparks", 1]] as const) {
      const born = births(kind, speed);
      expect(born.length, kind).toBeGreaterThan(30);
      const ys = born.map(({ y }) => y / H);
      expect(Math.min(...ys), kind).toBeGreaterThanOrEqual(0.3 - 0.005);
      expect(Math.min(...ys), kind).toBeLessThan(0.33);
      expect(Math.max(...ys), kind).toBeLessThanOrEqual(0.55 + 1e-6);
      expect(Math.max(...ys), kind).toBeGreaterThan(0.52);
      // Across the whole width of the field: from near one side to near the other, and little past either.
      const xs = born.map(({ x }) => x / 1920);
      expect(Math.min(...xs), kind).toBeLessThan(-0.35);
      expect(Math.max(...xs), kind).toBeGreaterThan(0.35);
      expect(Math.max(...xs.map(Math.abs)), kind).toBeLessThan(0.56);
      // So the middle of where they are born is about 0.4 of scale below y.
      expect((Math.min(...ys) + Math.max(...ys)) / 2, kind).toBeCloseTo(0.4, 1);
    }
  });

  it("keep a wipe's and an iris's softness low over faces, with the band each draws at a softness", () => {
    expect(DEFAULT_SOFTNESS).toBe(0.15);
    const topic = disk.topics["transitions-and-motion"];
    expect(topic).toContain(`0 for a hard edge to 1, ${DEFAULT_SOFTNESS} when left out`);
    expect(topic).toContain(`keep softness at ${DEFAULT_SOFTNESS} or lower`);
    expect(topic).toContain("the band is softness × the frame's width on a sideways wipe, and softness × half the frame's diagonal on an iris");
    const doc = { width: 1280, height: 720 };
    const edge = fakeCtx();
    cutToWipe(edge.ctx, doc, { shape: "edge", direction: "left", along: 0.5, softness: 0.2, ahead: false }, 1);
    const [, x0, y0, x1, y1] = named(edge.calls, "createLinearGradient")[0] as [string, number, number, number, number];
    expect(Math.hypot(x1 - x0, y1 - y0)).toBeCloseTo(0.2 * doc.width);
    const iris = fakeCtx();
    cutToWipe(iris.ctx, doc, { shape: "circle", open: 0.6, softness: 0.3 }, 1);
    const [, , , inner, , , outer] = named(iris.calls, "createRadialGradient")[0] as [string, number, number, number, number, number, number];
    expect(outer - inner).toBeCloseTo((0.3 * Math.hypot(doc.width, doc.height)) / 2);
  });

  it("start a title meant for the incoming shot on the frame the transition ends, the cut plus its frames", () => {
    expect(disk.topics["transitions-and-motion"]).toContain("starts on the frame the transition ends, the cut plus its frames");
    const doc = wiped();
    const v1 = doc.tracks[0];
    const c2 = clipOf(doc, "c2");
    expect(tailAt(v1, c2, 30 + WIPE - 1)?.id).toBe("c1");
    expect(tailAt(v1, c2, 30 + WIPE)).toBeNull();
  });

  it("duck the music under effects by hand, timed as Duck under speech times a voice, to half where it goes to a quarter, since it never takes a kit sound for speech", () => {
    const topic = disk.topics["sound-design"];
    expect(DUCK_LEVEL).toBe(1 / 4);
    expect(Math.round(DUCK_RAMP_SECONDS * 30)).toBe(9);
    expect(topic).toContain(`to about half the music's volume (${Math.round(-20 * Math.log10(0.5))} dB), not the quarter Duck under speech goes to under words, and take about ${DUCK_RAMP_SECONDS} s (9 frames at 30 fps)`);
    expect(disk.topics["music-and-sound"]).toContain("but the kit's sounds, which it never takes for speech");
    // The race-day music and the whoosh on the whip (pass1, 83 for 15 frames, from the trailer's own example).
    const [dip] = blocksOf(sectionOf("sound-design", "Duck the music under effects")) as { patch: { keyframes: { volume: { at: number; value: number }[] } } }[];
    const audio = (id: string, assetId: string, start: number, duration: number, volume: number) => ({ id, type: "audio", assetId, start, duration, in: 0, speed: 1, volume, transform: { ...DEFAULT_TRANSFORM } });
    const project = (over: string) =>
      runOps(createEmptyDoc("long_16x9"), [
        { op: "add_track", track: { id: "a2", kind: "audio", name: "Audio 2" } },
        { op: "add_clip", trackId: "a1", clip: audio("m1", "song", 0, 900, 0.5) },
        { op: "add_clip", trackId: "a2", clip: audio("pass1", over, 83, 15, 1) },
      ]);
    expect(duckOps(project("sfx:whoosh-short"), ["m1"])).toEqual({ ok: false, why: "silent" });
    const byEditor = duckOps(project("voice"), ["m1"]);
    expect(byEditor.ok).toBe(true);
    const editorKeys = byEditor.ok ? (byEditor.ops[0] as unknown as typeof dip).patch.keyframes.volume : [];
    const keys = dip.patch.keyframes.volume;
    expect(keys.map((k) => k.at)).toEqual(editorKeys.map((k) => k.at));
    expect(keys.map((k) => k.value)).toEqual([0.5, 0.25, 0.25, 0.5]);
    expect(editorKeys.map((k) => k.value)).toEqual([0.5, Math.round(0.5 * DUCK_LEVEL * 100) / 100, Math.round(0.5 * DUCK_LEVEL * 100) / 100, 0.5]);
    const d = runOps(project("sfx:whoosh-short"), [dip]);
    expect(lineOf(d, "m1")).toContain(" kf.volume=74:0.5,83:0.25,97:0.25,106:0.5");
  });

  it("repeat a short song with its bars lined up, and key the crossfade, which holds the level where two faded copies dip about 9 dB", () => {
    const topic = disk.topics["music-and-sound"];
    expect(fadeCurve(0.5)).toBe(1 / 4);
    expect(Math.round(-10 * Math.log10(2 * fadeCurve(0.5) ** 2))).toBe(9);
    expect(topic).toContain("A fade's curve is x squared, so half way through each is at a quarter of its level and the two together about 9 dB under one copy at full.");
    expect(topic).toContain("A reel at 30 fps uses a 20-second song at 120 BPM, a bar of 60 frames, with a one-bar intro. m1 plays it at 0.8 from frame 0 to 600. m2, from in_seconds 2, starts at 540, over m1's last bar (540 − 60 = 480, eight bars after m1's start):");
    const bar = ((4 * 60) / 120) * 30;
    expect(bar).toBe(60);
    expect((540 - 2 * 30) / bar).toBe(8);
    const [ops] = blocksOf(sectionOf("music-and-sound", "A song shorter than the video"));
    const audio = (id: string, start: number, duration: number, inFrames: number) => ({ id, type: "audio", assetId: "song", start, duration, in: inFrames, speed: 1, volume: 0.8, fadeIn: 15, fadeOut: 15, transform: { ...DEFAULT_TRANSFORM } });
    const d = runOps(createEmptyDoc("long_16x9"), [
      { op: "add_track", track: { id: "a2", kind: "audio", name: "Audio 2" } },
      { op: "add_clip", trackId: "a1", clip: audio("m1", 0, 600, 0) },
      { op: "add_clip", trackId: "a2", clip: audio("m2", 540, 360, 60) },
      ops,
    ]);
    const [m1, m2] = [clipOf(d, "m1"), clipOf(d, "m2")] as MediaClip[];
    expect([m1.fadeOut, m2.fadeIn]).toEqual([0, 0]);
    // Against one copy at full: never a decibel under across the overlap, and level at its middle.
    const level = (frame: number) => 10 * Math.log10((volumeAt(m1, frame) ** 2 + volumeAt(m2, frame) ** 2) / 0.8 ** 2);
    for (let frame = 540; frame < 600; frame++) expect(level(frame), `${frame}`).toBeGreaterThan(-1);
    expect(Math.abs(level(570))).toBeLessThan(0.1);
    // The same overlap with a fade out and a fade in of its 60 frames: about 9 dB down at its middle.
    const faded = 10 * Math.log10((0.8 * fadeGain(570, 600, 0, 60)) ** 2 / 0.8 ** 2 + (0.8 * fadeGain(30, 360, 60, 0)) ** 2 / 0.8 ** 2);
    expect(Math.round(-faded)).toBe(9);
  });
});

describe("the Claude Code plugin", () => {
  it("has no version of its own, so each commit that changes a skill reaches people who installed it", () => {
    // An installed plugin is kept by its version: one left at 1.0.0 would never pick up a later skill edit. With no
    // version, Claude Code goes by the commit.
    const manifest = JSON.parse(readFileSync("plugins/easyedit/.claude-plugin/plugin.json", "utf8")) as Record<string, unknown>;
    expect(manifest.name).toBe("easyedit");
    expect(manifest).not.toHaveProperty("version");
  });

  it("tells Claude Code users to sign in after installing, and not to add EasyEdit twice", () => {
    const readme = readFileSync("plugins/easyedit/README.md", "utf8");
    expect(readme).toContain("Then run `/mcp`, pick **easyedit**, choose **Authenticate**");
    expect(readme).toContain("run `claude mcp remove easyedit` first");
    // The skill's own connect step gives Claude Code's way, sign-in included.
    const connect = disk.skill.split("\n").find((line) => line.startsWith("- **Connect.**"))!;
    expect(connect).toContain("In Claude Code, it's `claude mcp add --transport http easyedit https://easyedit.arush.dev/api/mcp`");
    expect(connect).toContain("then they run `/mcp`, pick easyedit and choose Authenticate");
  });
});
