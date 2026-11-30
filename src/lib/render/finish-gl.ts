import type { Baked } from "@/lib/color/grade";
import { BANDS, BAND_AT, CURVE_STEPS, GREY_FROM, GREY_TO, LIGHT_REACH, PALE_TO } from "@/lib/color/grade";
import { GLOW_GAIN, GLOW_KNEE, GLOW_TAPS, gaussWeights, glowPlan, type Size } from "@/lib/color/glow";
import { SMEAR_TAPS, ZOOM_REACH, smearVector } from "@/lib/color/smear";
import type { Mat3 } from "./tilt";

// The last step of drawing a picture, done on the graphics card (WebGL 2): the colour grade (wheels, curves, a change
// for each of eight colours, look-up table) and the stylised effects (sharpen, grain, pixelate, colour split, glitch, VHS, glow, a blur along a line and
// a blur towards the middle), and a clip turned in depth (its tilt, render/tilt.ts). A 2D canvas can do none of these.
// The picture comes in as a canvas the size of the frame, with everything else already drawn into it, and goes out as
// another canvas of the same size. The preview, the export worker and a thumbnail all run this same shader.

// How much of each stylised effect, as the clip's adjust has them (timeline/adjust.ts): the effects themselves, each
// off at 0, and the numbers that shape a glow and a blur along a line.
export type Style = {
  sharpen: number; grain: number; pixelate: number; split: number; glitch: number; vhs: number;
  glow: number; glowSpread: number; glowThreshold: number; dirBlur: number; dirBlurAngle: number; zoomBlur: number;
};

export type FinishPass = {
  style: Style;
  grade: Baked | null;
  // The project's size, and how many canvas pixels one of its pixels is: every size an effect has is in project
  // pixels, so it is the same share of the picture in a small preview and a full export.
  project: { width: number; height: number };
  scale: number;
  // Seconds into the project. Grain, glitch and VHS change over time, and the same moment always looks the same.
  time: number;
  // The middle a zoom blur closes in on, as shares of the frame from its top left: the middle of the clip's own
  // picture. Left out, it is the frame's middle.
  middle?: { x: number; y: number };
  // A clip seen tilted (render/tilt.ts tiltWarp): for each canvas pixel of the result, the place on the picture handed
  // over that it shows, as shares of that picture from its top left. With it the picture is only seen so: it is the
  // clip painted flat, its own grade and effects already worked on it, and style and grade here are not read.
  warp?: Mat3;
};

// Every stylised effect off: the style of a pass that does nothing but see a picture tilted.
export const STYLE_OFF: Style = { sharpen: 0, grain: 0, pixelate: 0, split: 0, glitch: 0, vhs: 0, glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 };

// source: a canvas of width × height. The result is a canvas of that size, good until the next call; null where the
// graphics card is not there to do it.
export type Finisher = (source: TexImageSource, width: number, height: number, pass: FinishPass) => CanvasImageSource | null;

// How often the moving effects change, a second: glitch and VHS, and grain (as film does).
export const GLITCH_RATE = 12;
export const GRAIN_RATE = 24;

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  // One triangle that covers the frame, made from the corner's number. vUv runs from the picture's top left.
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// A number as the shader's text wants it: always with a decimal point.
const dotted = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));

// The change a hue takes from the eight colours, as the plain code works it out (color/grade.ts bandChange): red's
// change, plus each step to the next colour round the circle, taken as far as the hue has gone between the two.
const BAND_STEPS = BANDS.map((_, i) => {
  const next = (i + 1) % BANDS.length;
  return `change += (uBands[${next}] - uBands[${i}]) * smoothstep(${dotted(BAND_AT[i])}, ${dotted(next === 0 ? 360 : BAND_AT[next])}, hue);`;
}).join("\n      ");

export const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSource;
uniform sampler2D uCurves;
uniform sampler3D uLut;
uniform vec2 uRes;      // the canvas, in its own pixels
uniform vec2 uProject;  // the project, in project pixels
uniform float uScale;   // canvas pixels per project pixel
uniform float uTime;
uniform float uTick;      // floor(time * GLITCH_RATE)
uniform float uGrainTick; // floor(time * GRAIN_RATE)
uniform float uSharpen;
uniform float uGrain;
uniform float uPixelate;
uniform float uSplit;
uniform float uGlitch;
uniform float uVhs;
uniform float uWheels;
uniform vec3 uLift;
uniform vec3 uGamma;
uniform vec3 uGain;
uniform float uHasCurves;
uniform float uHasBands;
uniform vec3 uBands[${BANDS.length}]; // what each of the eight colours does to the hues round it: hue in degrees, saturation, lightness
uniform float uLutAmount;
uniform float uLutSize;
uniform sampler2D uGlowMap; // the glow's light, gathered and blurred beforehand; its rows run from the bottom up
uniform float uGlow;        // how many times that light is laid over the picture
uniform vec2 uSmear;        // a blur along a line: the line, in widths and heights of the picture
uniform float uZoom;        // a blur towards the middle: how far a pixel is smeared, as a share of the way there
uniform vec2 uMiddle;       // that middle, from the picture's top left

// A random number, 0 to 1, from three whole numbers. Whole-number maths, so every graphics card gives the same one.
uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
float rnd(vec3 p) {
  return float(pcg(uvec3(ivec3(floor(p)) + ivec3(65536))).x) * (1.0 / 4294967295.0);
}

// The picture at a place, its red and blue taken from either side when the colours are split.
vec4 take(vec2 uv, float spread) {
  vec4 c = texture(uSource, uv);
  if (spread > 0.0) {
    vec4 r = texture(uSource, uv + vec2(spread, 0.0));
    vec4 b = texture(uSource, uv - vec2(spread, 0.0));
    c = vec4(r.r, c.g, b.b, max(c.a, max(r.a, b.a)));
  }
  return c;
}

void main() {
  vec2 px = vUv * uProject;
  vec2 uv = vUv;
  if (uPixelate > 1.0) {
    px = (floor(px / uPixelate) + 0.5) * uPixelate;
    uv = px / uProject;
  }

  float shift = 0.0;            // rows pushed sideways, in widths of the picture
  float spread = uSplit * 0.02; // red and blue pulled apart, in widths
  float noise = 0.0;
  float tapeLine = max(1.0, uProject.y / 360.0);

  if (uGlitch > 0.0) {
    // Bands of rows, a new set of heights each tick. Some bands jump sideways; some ticks are calm.
    float bandHeight = uProject.y / mix(6.0, 28.0, rnd(vec3(uTick, 3.0, 0.0)));
    float band = floor(px.y / bandHeight);
    float calm = step(rnd(vec3(uTick, 11.0, 0.0)), 0.35 - 0.3 * uGlitch);
    float jump = (1.0 - calm) * step(1.0 - 0.55 * uGlitch, rnd(vec3(band, uTick, 7.0)));
    shift += jump * (rnd(vec3(band, uTick, 19.0)) - 0.5) * 0.25 * uGlitch;
    spread += (0.004 + 0.02 * jump) * uGlitch;
  }
  float tracking = 0.0;
  if (uVhs > 0.0) {
    // Each tape line wobbles a little, and a band of bad tracking rolls up the picture.
    float row = floor(px.y / tapeLine);
    shift += (rnd(vec3(row, uTick, 23.0)) - 0.5) * 0.004 * uVhs;
    float from = abs(vUv.y - fract(1.0 - uTime * 0.11));
    tracking = smoothstep(0.06, 0.0, min(from, 1.0 - from));
    shift += tracking * (rnd(vec3(row, uTick, 29.0)) - 0.3) * 0.03 * uVhs;
    spread += 0.003 * uVhs;
  }
  uv.x += shift;

  vec4 c;
  float fine = 1.0; // how much of the fine work below (the tape's smear, the sharpening) is still done here
  if (uZoom > 0.0 || uSmear != vec2(0.0)) {
    // Smeared along a line (color/smear.ts): the average of the picture at a row of places along it. A blur along
    // a line lies half to each side of the pixel; a blur towards the middle runs from the pixel towards it. One
    // place a canvas pixel, up to the most; past that each pixel shifts its places by an amount of its own, which
    // shows as fine noise where gaps would show as bands.
    vec2 along = uSmear + (uMiddle - uv) * uZoom;
    vec2 from = uv - uSmear * 0.5;
    float len = length(along * uRes);
    float n = clamp(ceil(len), 1.0, ${SMEAR_TAPS}.0);
    float shake = clamp(len / n - 1.0, 0.0, 1.0);
    float first = 0.5 + (rnd(vec3(floor(uv * uRes), 37.0)) - 0.5) * shake;
    vec4 sum = vec4(0.0);
    for (int i = 0; i < ${SMEAR_TAPS}; i++) {
      if (float(i) >= n) break;
      sum += take(from + along * ((float(i) + first) / n), spread);
    }
    c = sum / n;
    fine = 1.0 - smoothstep(1.0, 3.0, len);
  } else {
    c = take(uv, spread);
  }
  if (uVhs > 0.0 && fine > 0.0) {
    // Tape smears sideways.
    vec2 o = vec2((0.75 + 1.5 * uVhs) / uProject.x, 0.0);
    vec4 soft = (c * 2.0 + take(uv + o, spread) + take(uv - o, spread)) * 0.25;
    c = fine < 1.0 ? mix(c, soft, fine) : soft;
  }
  if (uSharpen > 0.0 && fine > 0.0) {
    // What the picture has here that its four neighbours do not is added back on top.
    vec2 o = max(1.0 / uProject, 1.0 / uRes);
    vec4 mid = texture(uSource, uv);
    vec4 around = texture(uSource, uv + vec2(o.x, 0.0)) + texture(uSource, uv - vec2(o.x, 0.0)) + texture(uSource, uv + vec2(0.0, o.y)) + texture(uSource, uv - vec2(0.0, o.y));
    vec3 edge = (mid.rgb * 4.0 - around.rgb) * uSharpen * 0.8;
    c.rgb += fine < 1.0 ? edge * fine : edge;
  }
  if (uGlow > 0.0) {
    // The glow's light brightens the picture as a screen does, so nothing goes past white. Where the picture is
    // see-through the light lands by itself, as solid as its brightest part: that is how a glow passes the edge of
    // what it comes from, and the colour stays one a canvas can take (no part brighter than it is solid). It goes on
    // before the grade and the grain, which then work on the glowing picture.
    vec3 light = min(texture(uGlowMap, vec2(uv.x, 1.0 - uv.y)).rgb * uGlow, 1.0);
    float solid = max(light.r, max(light.g, light.b));
    c = vec4(c.rgb + light - c.rgb * light, c.a + solid - c.a * solid);
  }

  // The canvas hands its colours over already multiplied by how solid they are; colour maths wants them plain.
  float a = c.a;
  vec3 rgb = a > 0.0 ? clamp(c.rgb / a, 0.0, 1.0) : vec3(0.0);

  if (uWheels > 0.5) {
    rgb = clamp((rgb + uLift * (1.0 - rgb)) * uGain, 0.0, 1.0);
    rgb = pow(rgb, 1.0 / uGamma);
  }
  if (uHasCurves > 0.5) {
    vec3 at = (rgb * ${CURVE_STEPS - 1}.0 + 0.5) / ${CURVE_STEPS}.0;
    rgb = vec3(texture(uCurves, vec2(at.r, 0.5)).r, texture(uCurves, vec2(at.g, 0.5)).g, texture(uCurves, vec2(at.b, 0.5)).b);
  }
  if (uHasBands > 0.5) {
    // The eight colours' changes, step for step as the plain code makes them (color/grade.ts bandValue). The colour
    // is read as a hue, how much colour it has and how light it is; its hue picks its change, less of it the nearer
    // the colour is to grey, and none at all for a grey, which has no hue to go by.
    float high = max(rgb.r, max(rgb.g, rgb.b));
    float low = min(rgb.r, min(rgb.g, rgb.b));
    float chroma = high - low;
    float fade = smoothstep(${dotted(GREY_FROM)}, ${dotted(GREY_TO)}, chroma);
    if (fade > 0.0) {
      float hue = 60.0 * (high == rgb.r ? mod((rgb.g - rgb.b) / chroma, 6.0) : high == rgb.g ? (rgb.b - rgb.r) / chroma + 2.0 : (rgb.r - rgb.g) / chroma + 4.0);
      vec3 change = uBands[0];
      ${BAND_STEPS}
      float light = (high + low) * 0.5;
      float colour = chroma / (1.0 - abs(2.0 * light - 1.0));
      hue += change.x * fade;
      colour = clamp(colour * (1.0 + change.y * fade), 0.0, 1.0);
      // Lightness comes in over a wider stretch of colour than the other two, so a pale colour is not blotched.
      float lighter = change.z * smoothstep(${dotted(GREY_FROM)}, ${dotted(PALE_TO)}, chroma);
      light += lighter * ${dotted(LIGHT_REACH)} * (lighter > 0.0 ? 1.0 - light : light);
      vec3 k = mod(vec3(0.0, 8.0, 4.0) + hue / 30.0, 12.0);
      rgb = light - colour * min(light, 1.0 - light) * clamp(min(k - 3.0, 9.0 - k), -1.0, 1.0);
    }
  }
  if (uLutAmount > 0.0) {
    vec3 at = (rgb * (uLutSize - 1.0) + 0.5) / uLutSize;
    rgb = mix(rgb, texture(uLut, at).rgb, uLutAmount);
  }

  if (uVhs > 0.0) {
    float light = dot(rgb, vec3(0.299, 0.587, 0.114));
    rgb = mix(vec3(light), rgb, 1.0 - 0.3 * uVhs);
    rgb = rgb * (1.0 - 0.06 * uVhs) + 0.04 * uVhs;
    // Scan lines, never finer than three canvas pixels, so a small preview shows lines and not a shimmer.
    float cycle = max(uProject.y / 240.0, 3.0 / uScale);
    rgb *= 1.0 - 0.22 * uVhs * (0.5 + 0.5 * cos(px.y / cycle * 6.2831853));
    noise += (0.07 + 0.3 * tracking) * uVhs;
  }
  if (uGrain > 0.0 || noise > 0.0) {
    // A speck is a pixel and a half of a 720-line picture, never smaller than a canvas pixel. Grain shows most in the
    // middle tones, as on film.
    float speck = max(max(1.0, uProject.y / 480.0), 1.0 / uScale);
    float n = rnd(vec3(floor(px / speck), uGrainTick)) - 0.5;
    float light = dot(rgb, vec3(0.299, 0.587, 0.114));
    rgb += n * (uGrain * 0.35 * (0.4 + 2.4 * light * (1.0 - light)) + noise);
  }

  rgb = clamp(rgb, 0.0, 1.0);
  outColor = vec4(rgb * a, a);
}`;

// The glow's own small program, run before the one above when a picture glows (color/glow.ts has every number it
// works from). First it gathers the picture's bright parts into a smaller picture; then, run twice more, it blurs
// that sideways and then up and down. What comes out is the light the program above lays over the picture.
export const GLOW_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uMap;
uniform float uMode;      // 0 gathers the bright parts of the picture; 1 blurs what was gathered, along uStep
uniform float uThreshold; // how bright a part must be to glow
uniform vec2 uStep;       // gathering: how far apart its four places are. Blurring: one pixel along the blur's way
uniform float uLod;       // which smaller copy of the gathered picture the blur reads
uniform float uWeights[${GLOW_TAPS + 1}];

// The light one place in the picture gives the glow: its colour, by how far its brightest part is over the threshold,
// by how solid it is.
vec3 bright(vec2 uv) {
  vec4 c = texture(uMap, uv);
  vec3 rgb = c.a > 0.0 ? clamp(c.rgb / c.a, 0.0, 1.0) : vec3(0.0);
  float light = max(rgb.r, max(rgb.g, rgb.b));
  float w = uThreshold > 0.0 ? smoothstep(uThreshold * ${dotted(1 - GLOW_KNEE)}, uThreshold * ${dotted(1 + GLOW_KNEE)}, light) : 1.0;
  return rgb * (w * c.a);
}

void main() {
  if (uMode < 0.5) {
    // Four places to each pixel made, each on a pixel of the picture under it, so every one is counted and judged
    // by itself: a small highlight glows as it should and does not drown among its dark neighbours first.
    vec3 sum = bright(vUv + uStep) + bright(vUv - uStep) + bright(vUv + vec2(uStep.x, -uStep.y)) + bright(vUv + vec2(-uStep.x, uStep.y));
    outColor = vec4(sum * 0.25, 1.0);
    return;
  }
  // A picture the card drew keeps its rows from the bottom up, so it is read upside down.
  vec2 at = vec2(vUv.x, 1.0 - vUv.y);
  vec3 sum = textureLod(uMap, at, uLod).rgb * uWeights[0];
  for (int i = 1; i <= ${GLOW_TAPS}; i++) {
    vec2 o = uStep * float(i);
    sum += (textureLod(uMap, at + o, uLod).rgb + textureLod(uMap, at - o, uLod).rgb) * uWeights[i];
  }
  outColor = vec4(sum, 1.0);
}`;

// The tilt's own program: the clip, painted flat on a picture the size of the canvas, seen as a card turned in depth.
// Each pixel looks up the place on the flat picture it shows (the warp, render/tilt.ts tiltWarp). Past the picture's
// edge and behind the eye there is nothing to see, so those pixels are see-through. Where one pixel spans many of the
// flat picture (the far side of a steep tilt) it is read from the picture's smaller copies, so the far side is smooth
// and does not shimmer; the card edge is drawn soft over one pixel, not cut.
export const WARP_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uPicture; // the clip, flat; its colours already multiplied by how solid they are
uniform mat3 uWarp;         // from a canvas pixel of the result to the place on the flat picture it shows
uniform vec2 uRes;          // the canvas, in its own pixels
uniform float uWiden;       // how much wider it may be read along a slant: 2 where the card reads slanted pixels, else 1

void main() {
  vec3 at = vec3(vUv * uRes, 1.0);
  vec3 h = uWarp * at;
  // The place is worked out for every pixel, behind the eye too, so the card's measure of how fast it changes from
  // one pixel to the next is whole everywhere.
  vec2 uv = h.xy / max(h.z, 1e-6);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  // Along the slant (the way one pixel here spans more of the flat picture) it is read wider again, up to twice as
  // wide where a pixel spans twice as much one way as the other, so fine lines that run across the slant come out an
  // even grey and do not band. Where the card faces the eye, a pixel spans as much each way and nothing is widened.
  // A card that cannot read slanted pixels reads them as wide across as along already, so there it is not widened.
  float across = length(dx * uRes);
  float down = length(dy * uRes);
  float wider = clamp(max(across, down) / max(min(across, down), 1e-6), 1.0, uWiden);
  vec4 c = textureGrad(uPicture, clamp(uv, 0.0, 1.0), across > down ? dx * wider : dx, across > down ? dy : dy * wider);
  // How far inside each of the flat picture's four edges this pixel is, in pixels of the result. Each edge is a
  // straight line on the canvas too, so this is exact however steep the tilt: the card's edge is drawn soft over one
  // pixel, and nothing past it is drawn, not even along the line its far side vanishes into.
  mat3 rows = transpose(uWarp);
  vec3 right = rows[2] - rows[0];
  vec3 bottom = rows[2] - rows[1];
  vec4 inside = vec4(dot(rows[0], at), dot(right, at), dot(rows[1], at), dot(bottom, at)) / max(vec4(length(rows[0].xy), length(right.xy), length(rows[1].xy), length(bottom.xy)), vec4(1e-12));
  float cover = clamp(min(min(inside.x, inside.y), min(inside.z, inside.w)) + 0.5, 0.0, 1.0) * step(1e-6, h.z);
  outColor = c * cover;
}`;

type GlCanvas = OffscreenCanvas | HTMLCanvasElement;
type Places = Record<string, WebGLUniformLocation | null>;
// A picture the card draws into, and what it is drawn through.
type Target = Size & { texture: WebGLTexture; frame: WebGLFramebuffer };

type State = {
  canvas: GlCanvas;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  at: Places;
  source: WebGLTexture;
  curves: WebGLTexture;
  curvesOf: Uint8Array | null;
  luts: Map<Uint8Array, WebGLTexture>;
  // The glow's program, and the three pictures it works in: the bright parts gathered, then blurred one way, then
  // the other.
  glow: WebGLProgram;
  glowAt: Places;
  bright: Target;
  across: Target;
  blurred: Target;
  // The tilt's program, and the flat picture it reads, with its smaller copies.
  warp: WebGLProgram;
  warpAt: Places;
  picture: WebGLTexture;
};

export const UNIFORMS = [
  "uSource", "uCurves", "uLut", "uRes", "uProject", "uScale", "uTime", "uTick", "uGrainTick", "uSharpen", "uGrain", "uPixelate", "uSplit", "uGlitch", "uVhs",
  "uWheels", "uLift", "uGamma", "uGain", "uHasCurves", "uHasBands", "uBands", "uLutAmount", "uLutSize", "uGlowMap", "uGlow", "uSmear", "uZoom", "uMiddle",
] as const;
export const GLOW_UNIFORMS = ["uMap", "uMode", "uThreshold", "uStep", "uLod", "uWeights"] as const;
export const WARP_UNIFORMS = ["uPicture", "uWarp", "uRes", "uWiden"] as const;

// The most look-up tables kept on the graphics card at once; a project has at most a handful.
const LUTS_KEPT = 12;

function compile(gl: WebGL2RenderingContext, type: number, text: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, text);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.warn("EasyEdit: the effects shader did not compile", gl.getShaderInfoLog(shader));
  return null;
}

function plainTexture(gl: WebGL2RenderingContext, target: number): WebGLTexture {
  const texture = gl.createTexture()!;
  gl.bindTexture(target, texture);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  return texture;
}

// One program from the shared corner shader and a fragment shader, with where each of its numbers goes.
function link(gl: WebGL2RenderingContext, vertex: WebGLShader, text: string, names: readonly string[]): { program: WebGLProgram; at: Places } | null {
  const fragment = compile(gl, gl.FRAGMENT_SHADER, text);
  const program = gl.createProgram();
  if (!fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("EasyEdit: the effects shader did not link", gl.getProgramInfoLog(program));
    return null;
  }
  const at: Places = {};
  for (const name of names) at[name] = gl.getUniformLocation(program, name);
  return { program, at };
}

// A picture for the card to draw into, a pixel a side until it is sized. mips: it keeps smaller copies of itself,
// each half the one before, which are read when it is drawn much smaller. Null where the card will not draw into one.
function target(gl: WebGL2RenderingContext, mips: boolean): Target | null {
  const texture = plainTexture(gl, gl.TEXTURE_2D);
  if (mips) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  if (mips) gl.generateMipmap(gl.TEXTURE_2D);
  const frame = gl.createFramebuffer();
  if (!frame) return null;
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return whole ? { texture, frame, width: 1, height: 1 } : null;
}

function resize(gl: WebGL2RenderingContext, made: Target, size: Size): void {
  if (made.width === size.width && made.height === size.height) return;
  gl.bindTexture(gl.TEXTURE_2D, made.texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size.width, size.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  made.width = size.width;
  made.height = size.height;
}

// The slot the glow's pictures are read through, by both programs.
const GLOW_SLOT = 3;
// The slot the tilt's flat picture is read through.
const WARP_SLOT = 4;
// How many places along a slanted pixel's footprint the card may read, where it can: the far side of a steep tilt
// stays sharp across while it is smoothed along the slant. (Measured on an Apple card: the smaller copies alone keep
// a third of the detail across a floor's far edge; with this and the shader's widening along the slant, all of it,
// with fine lines along that edge as even as an exact average gives.)
const WARP_ANISOTROPY = 16;

function start(canvas: GlCanvas): State | null {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  if (!vertex) return null;
  // Every program or none: where one will not build (or, below, the card will not draw into a picture of its own),
  // nothing is finished here, and an export says so.
  const glow = link(gl, vertex, GLOW_FRAGMENT, GLOW_UNIFORMS);
  const warp = link(gl, vertex, WARP_FRAGMENT, WARP_UNIFORMS);
  const main = link(gl, vertex, FRAGMENT, UNIFORMS);
  if (!glow || !warp || !main) return null;
  gl.bindVertexArray(gl.createVertexArray());
  gl.useProgram(glow.program);
  gl.uniform1i(glow.at.uMap, GLOW_SLOT);
  gl.useProgram(warp.program);
  gl.uniform1i(warp.at.uPicture, WARP_SLOT);
  const { program, at } = main;
  gl.useProgram(program);
  gl.uniform1i(at.uSource, 0);
  gl.uniform1i(at.uCurves, 1);
  gl.uniform1i(at.uLut, 2);
  gl.uniform1i(at.uGlowMap, GLOW_SLOT);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.disable(gl.BLEND);
  gl.activeTexture(gl.TEXTURE0);
  const source = plainTexture(gl, gl.TEXTURE_2D);
  gl.activeTexture(gl.TEXTURE1);
  const curves = plainTexture(gl, gl.TEXTURE_2D);
  // Every sampler has something to read, used or not.
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.activeTexture(gl.TEXTURE2);
  plainTexture(gl, gl.TEXTURE_3D);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 1, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]));
  // The last one made stays in the glow's slot, so that sampler too has something to read.
  gl.activeTexture(gl.TEXTURE0 + GLOW_SLOT);
  const bright = target(gl, true);
  const across = target(gl, false);
  const blurred = target(gl, false);
  if (!bright || !across || !blurred) return null;
  // The tilt's flat picture, in a slot of its own, with smaller copies to read from (made afresh for each picture).
  gl.activeTexture(gl.TEXTURE0 + WARP_SLOT);
  const picture = plainTexture(gl, gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const slanted = gl.getExtension("EXT_texture_filter_anisotropic");
  if (slanted) gl.texParameterf(gl.TEXTURE_2D, slanted.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(WARP_ANISOTROPY, gl.getParameter(slanted.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.useProgram(warp.program);
  gl.uniform1f(warp.at.uWiden, slanted ? 2 : 1);
  gl.useProgram(program);
  gl.activeTexture(gl.TEXTURE0);
  return { canvas, gl, program, at, source, curves, curvesOf: null, luts: new Map(), glow: glow.program, glowAt: glow.at, bright, across, blurred, warp: warp.program, warpAt: warp.at, picture };
}

// A clip painted flat, seen tilted (FinishPass.warp): handed over with its smaller copies, drawn through the tilt's
// program onto the whole canvas, which is then handed back. width, height: the canvas. The main program is put back.
function seenTilted(state: State, source: TexImageSource, width: number, height: number, warp: Mat3): GlCanvas {
  const { gl, warpAt } = state;
  gl.useProgram(state.warp);
  gl.activeTexture(gl.TEXTURE0 + WARP_SLOT);
  gl.bindTexture(gl.TEXTURE_2D, state.picture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, width, height);
  gl.uniform2f(warpAt.uRes, width, height);
  // The card reads a matrix by its columns.
  gl.uniformMatrix3fv(warpAt.uWarp, false, [warp[0], warp[3], warp[6], warp[1], warp[4], warp[7], warp[2], warp[5], warp[8]]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE0);
  gl.useProgram(state.program);
  return state.canvas;
}

// The glow's light for the picture just handed over, left in the glow's slot for the main program to lay on: the
// bright parts gathered into a smaller picture, which is then blurred sideways, and up and down. width, height: the
// canvas. The main program is put back when it is done.
function gatherGlow(state: State, pass: FinishPass, width: number, height: number): void {
  const { gl, glowAt, bright, across, blurred } = state;
  const plan = glowPlan(pass.style.glowSpread, pass.project, pass.scale, { width, height });
  gl.useProgram(state.glow);
  gl.activeTexture(gl.TEXTURE0 + GLOW_SLOT);
  resize(gl, bright, plan.bright);
  resize(gl, across, plan.small);
  resize(gl, blurred, plan.small);
  const draw = (from: WebGLTexture, to: Target) => {
    gl.bindTexture(gl.TEXTURE_2D, from);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame);
    gl.viewport(0, 0, to.width, to.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  gl.uniform1f(glowAt.uMode, 0);
  gl.uniform1f(glowAt.uThreshold, pass.style.glowThreshold);
  gl.uniform2f(glowAt.uStep, plan.gather / bright.width, plan.gather / bright.height);
  draw(state.source, bright);
  // Its smaller copies are made afresh, for the blur to read the one that fits.
  gl.bindTexture(gl.TEXTURE_2D, bright.texture);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniform1f(glowAt.uMode, 1);
  gl.uniform1f(glowAt.uLod, plan.lod);
  gl.uniform2f(glowAt.uStep, 1 / across.width, 0);
  gl.uniform1fv(glowAt.uWeights, gaussWeights(plan.sigma.x));
  draw(bright.texture, across);
  gl.uniform1f(glowAt.uLod, 0);
  gl.uniform2f(glowAt.uStep, 0, 1 / blurred.height);
  gl.uniform1fv(glowAt.uWeights, gaussWeights(plan.sigma.y));
  draw(across.texture, blurred);
  gl.bindTexture(gl.TEXTURE_2D, blurred.texture);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.useProgram(state.program);
}

function lutTexture(state: State, lut: { size: number; data: Uint8Array }): WebGLTexture {
  const { gl, luts } = state;
  const kept = luts.get(lut.data);
  if (kept) {
    gl.bindTexture(gl.TEXTURE_3D, kept);
    return kept;
  }
  if (luts.size >= LUTS_KEPT) {
    const [oldest, texture] = luts.entries().next().value!;
    gl.deleteTexture(texture);
    luts.delete(oldest);
  }
  const texture = plainTexture(gl, gl.TEXTURE_3D);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, lut.size, lut.size, lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lut.data);
  luts.set(lut.data, texture);
  return texture;
}

function defaultCanvas(width: number, height: number): GlCanvas | null {
  return typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(width, height);
}

// A finisher on a canvas of its own. The graphics card is asked for only when the first picture needs it; where it
// says no, every call gives null and the picture is drawn without these effects.
export function createFinisher(makeCanvas: (width: number, height: number) => GlCanvas | null = defaultCanvas): Finisher {
  let state: State | null = null;
  let failed = false;
  return (source, width, height, pass) => {
    if (failed) return null;
    if (state && state.gl.isContextLost()) state = null; // the card was taken away: start again on a new canvas
    if (!state) {
      const canvas = makeCanvas(width, height);
      try {
        state = canvas ? start(canvas) : null;
      } catch {
        state = null;
      }
      if (!state) {
        failed = true;
        return null;
      }
    }
    const { gl, at, canvas } = state;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    // A clip turned in depth is only seen tilted, by a program of its own.
    if (pass.warp) return seenTilted(state, source, width, height, pass.warp);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state.source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    const { style, grade } = pass;
    // A glow's light is worked out first, in small pictures of its own; a picture with no glow skips all of it.
    if (style.glow > 0) gatherGlow(state, pass, width, height);
    gl.viewport(0, 0, width, height);
    if (grade?.curves && grade.curves !== state.curvesOf) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, state.curves);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CURVE_STEPS, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, grade.curves);
      state.curvesOf = grade.curves;
    }
    const lut = grade?.lut && grade.lutAmount > 0 ? grade.lut : null;
    if (lut) {
      gl.activeTexture(gl.TEXTURE2);
      lutTexture(state, lut);
    }

    gl.uniform2f(at.uRes, width, height);
    gl.uniform2f(at.uProject, pass.project.width, pass.project.height);
    gl.uniform1f(at.uScale, pass.scale);
    gl.uniform1f(at.uTime, pass.time);
    gl.uniform1f(at.uTick, Math.floor(pass.time * GLITCH_RATE + 1e-6));
    gl.uniform1f(at.uGrainTick, Math.floor(pass.time * GRAIN_RATE + 1e-6));
    gl.uniform1f(at.uSharpen, style.sharpen);
    gl.uniform1f(at.uGrain, style.grain);
    gl.uniform1f(at.uPixelate, style.pixelate);
    gl.uniform1f(at.uSplit, style.split);
    gl.uniform1f(at.uGlitch, style.glitch);
    gl.uniform1f(at.uVhs, style.vhs);
    const wheels = grade?.wheels ?? null;
    gl.uniform1f(at.uWheels, wheels ? 1 : 0);
    if (wheels) {
      gl.uniform3f(at.uLift, ...wheels.lift);
      gl.uniform3f(at.uGamma, ...wheels.gamma);
      gl.uniform3f(at.uGain, ...wheels.gain);
    }
    gl.uniform1f(at.uHasCurves, grade?.curves ? 1 : 0);
    const bands = grade?.bands ?? null;
    gl.uniform1f(at.uHasBands, bands ? 1 : 0);
    if (bands) gl.uniform3fv(at.uBands, bands);
    gl.uniform1f(at.uLutAmount, lut ? grade!.lutAmount : 0);
    gl.uniform1f(at.uLutSize, lut ? lut.size : 2);
    gl.uniform1f(at.uGlow, style.glow * GLOW_GAIN);
    const [smearX, smearY] = smearVector(style.dirBlur, style.dirBlurAngle, pass.project);
    gl.uniform2f(at.uSmear, smearX, smearY);
    gl.uniform1f(at.uZoom, style.zoomBlur * ZOOM_REACH);
    gl.uniform2f(at.uMiddle, pass.middle?.x ?? 0.5, pass.middle?.y ?? 0.5);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  };
}
