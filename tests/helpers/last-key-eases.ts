// A keyframe's ease or curve shapes the travel from it to the next one (keyframes.ts valueAt and the mix's envelope
// both read the earlier keyframe's), so one on the last keyframe of a list does nothing. An example that puts its ease
// there runs its move evenly while its words call it eased.

// Every keyframe list inside a value (an op, a list of ops, a clip or a keyframes object) whose last keyframe has an
// ease or a curve, as "<where>.<property>". A keyframe list is an array of objects that each have a number `at`.
export function lastKeyEases(value: unknown, where = ""): string[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    const keys = value.length > 0 && value.every((k) => k && typeof k === "object" && typeof (k as { at?: unknown }).at === "number");
    if (keys) {
      const last = value[value.length - 1] as { ease?: unknown; curve?: unknown };
      return last.ease !== undefined || last.curve !== undefined ? [where] : [];
    }
    return value.flatMap((item, i) => lastKeyEases(item, `${where}[${i}]`));
  }
  return Object.entries(value).flatMap(([key, inner]) => lastKeyEases(inner, `${where}.${key}`));
}
