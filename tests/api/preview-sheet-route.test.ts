import { describe, expect, it, vi } from "vitest";
import { user } from "@/db/schema";
import type { CurrentUser } from "@/lib/access-rules";
import { makePreviewSheetHandlers } from "@/lib/projects/preview-sheet-handlers";
import type { PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import { readPreviewSheet, savePreviewSheet } from "@/lib/projects/preview-sheets";
import { applyProjectOps, createProject, deleteProject } from "@/lib/projects/service";
import { joinSpace, testActor } from "../helpers/actor";
import { makeTestDb } from "../helpers/db";

const EDITOR = testActor({ role: "editor" });

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PLAN: PreviewSheetPlan = { fps: 30, columns: 2, frames: [0, 15, 45], markers: [45] };

function userWith(role: NonNullable<CurrentUser["allowlistRole"]>): CurrentUser {
  return { id: "u1", email: "u1@gmail.com", name: "U1", image: null, allowlistRole: role };
}

async function setup(role: NonNullable<CurrentUser["allowlistRole"]>) {
  const db = await makeTestDb();
  await db.insert(user).values({ id: "u1", name: "U1", email: "u1@gmail.com" });
  await joinSpace(db, { id: "u1" }, role);
  const auth = vi.fn<(req: Request) => Promise<CurrentUser | Response>>(async () => userWith(role));
  const { id } = await createProject(db, EDITOR, { name: "P", format: "short_9x16" });
  return { db, auth, id, sheets: makePreviewSheetHandlers({ db: () => db, auth }) };
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

// In place of a plan: the address names none.
const NO_PLAN = Symbol("no plan");

const address = (id: string, v: number | string | null, plan: unknown) => {
  const query = new URLSearchParams();
  if (v !== null) query.set("v", String(v));
  if (plan !== NO_PLAN) query.set("plan", typeof plan === "string" ? plan : JSON.stringify(plan));
  return `http://x/api/projects/${id}/preview-sheet?${query}`;
};

const put = (id: string, v: number | string | null, bytes: Uint8Array<ArrayBuffer>, plan: unknown = PLAN, headers?: Record<string, string>) =>
  new Request(address(id, v, plan), { method: "PUT", body: bytes, headers: { "content-type": "image/jpeg", ...headers } });

const get = (id: string) => new Request(`http://x/api/projects/${id}/preview-sheet`);

// Starts FF D8 FF, so only its size is wrong.
function oversized(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(256_001);
  bytes.set([0xff, 0xd8, 0xff]);
  return bytes;
}

const bytesOf = async (res: Response) => [...new Uint8Array(await res.arrayBuffer())];

describe("the contact sheet route", () => {
  it("an editor's PUT keeps the sheet and its plan and answers JSON; GET serves the picture, never cached", async () => {
    const { db, sheets, auth, id } = await setup("editor");
    const saved = await sheets.put(put(id, 0, JPEG_BYTES), ctx(id));
    expect(saved.status).toBe(200);
    expect(saved.headers.get("content-type")).toContain("application/json");
    expect(await saved.json()).toEqual({ saved: true });
    expect(await readPreviewSheet(db, EDITOR, id)).toMatchObject({ version: 0, plan: PLAN });

    const res = await sheets.get(get(id), ctx(id));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await bytesOf(res)).toEqual([...JPEG_BYTES]);
    expect(auth).toHaveBeenCalledWith(expect.any(Request));
  });

  it("the same version again answers saved false", async () => {
    const { sheets, id } = await setup("editor");
    await sheets.put(put(id, 0, JPEG_BYTES), ctx(id));
    const again = await sheets.put(put(id, 0, JPEG_BYTES), ctx(id));
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ saved: false });
  });

  it("a viewer reads the sheet but cannot store one, and is refused before the body is read", async () => {
    const { db, sheets, id } = await setup("editor");
    expect(await (await sheets.put(put(id, 0, JPEG_BYTES), ctx(id))).json()).toEqual({ saved: true });

    await joinSpace(db, { id: "u1" }, "viewer");
    const req = put(id, 0, oversized());
    const refused = await sheets.put(req, ctx(id));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ code: "FORBIDDEN", message: "Your role doesn't allow this." });
    expect(req.bodyUsed).toBe(false);

    const res = await sheets.get(get(id), ctx(id));
    expect(res.status).toBe(200);
    expect(await bytesOf(res)).toEqual([...JPEG_BYTES]);
  });

  it("a signed-out request is refused, a PUT before its body is read", async () => {
    const { sheets, auth, id } = await setup("editor");
    await sheets.put(put(id, 0, JPEG_BYTES), ctx(id));
    auth.mockResolvedValue(new Response(null, { status: 401 }));
    const res = await sheets.get(get(id), ctx(id));
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).not.toBe("image/jpeg");
    const req = put(id, 0, JPEG_BYTES);
    expect((await sheets.put(req, ctx(id))).status).toBe(401);
    expect(req.bodyUsed).toBe(false);
  });

  it("someone outside the project's space is answered as for an unknown project", async () => {
    const { db, sheets, auth, id } = await setup("editor");
    await sheets.put(put(id, 0, JPEG_BYTES), ctx(id));
    await db.insert(user).values({ id: "u9", name: "U9", email: "u9@gmail.com" });
    auth.mockResolvedValue({ id: "u9", email: "u9@gmail.com", name: "U9", image: null, allowlistRole: "editor" });
    for (const res of [await sheets.get(get(id), ctx(id)), await sheets.put(put(id, 0, JPEG_BYTES), ctx(id))]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ code: "NOT_FOUND", message: `Project "${id}" not found` });
    }
  });

  it("GET answers 404 for a project with no sheet, an unknown one and a deleted one", async () => {
    const { db, sheets, id } = await setup("editor");
    const { id: deleted } = await createProject(db, EDITOR, { name: "Gone", format: "short_9x16" });
    await sheets.put(put(deleted, 0, JPEG_BYTES), ctx(deleted));
    await deleteProject(db, EDITOR, deleted);

    for (const missing of [id, "nope", deleted]) {
      const res = await sheets.get(get(missing), ctx(missing));
      expect(res.status, missing).toBe(404);
      expect(await res.json()).toEqual({ code: "NOT_FOUND", message: `Project "${missing}" not found` });
      expect(res.headers.get("cache-control")).toBeNull();
    }
  });

  it("PUT refuses a bad version, a bad or missing plan, a body that is not a JPEG, and one over 250 KB", async () => {
    const { sheets, id } = await setup("editor");
    for (const v of ["x", "-1", "1.5", "2147483648", null]) {
      const res = await sheets.put(put(id, v, JPEG_BYTES), ctx(id));
      expect(res.status, String(v)).toBe(400);
      expect(await res.json()).toEqual({ code: "INVALID", message: "v must be a non-negative integer" });
    }

    const plans = [NO_PLAN, "{", "[]", '"plan"', "null", { ...PLAN, frames: [45, 15, 0] }, { ...PLAN, markers: [7] }, { ...PLAN, more: true }];
    for (const plan of plans) {
      const req = put(id, 0, JPEG_BYTES, plan);
      const res = await sheets.put(req, ctx(id));
      expect(res.status, String(typeof plan === "object" ? JSON.stringify(plan) : String(plan))).toBe(400);
      expect(await res.json()).toEqual({
        code: "INVALID",
        message: "A contact sheet needs its plan: the frame rate, the columns, the frames in time order and which are at markers.",
      });
      expect(req.bodyUsed).toBe(false);
    }

    const png = await sheets.put(put(id, 0, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), ctx(id));
    expect(png.status).toBe(400);
    expect(await png.json()).toEqual({ code: "INVALID", message: "A contact sheet must be a JPEG." });

    const big = put(id, 0, oversized());
    expect(big.headers.get("content-length")).toBeNull();
    const tooBig = await sheets.put(big, ctx(id));
    expect(tooBig.status).toBe(400);
    expect(await tooBig.json()).toEqual({ code: "LIMIT_EXCEEDED", message: "A contact sheet can be at most 250 KB." });

    expect((await sheets.get(get(id), ctx(id))).status).toBe(404);
  });

  it("a declared length over 250 KB is refused before the body is read", async () => {
    const { sheets, id } = await setup("editor");
    const req = put(id, 0, JPEG_BYTES, PLAN, { "content-length": "300000" });
    const res = await sheets.put(req, ctx(id));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: "LIMIT_EXCEEDED", message: "A contact sheet can be at most 250 KB." });
    expect(req.bodyUsed).toBe(false);
    expect((await sheets.get(get(id), ctx(id))).status).toBe(404);
  });

  it("GET /version answers which version the stored sheet shows, null for none, and none of its bytes", async () => {
    const { db, sheets, id } = await setup("viewer");
    const version = (projectId: string) => sheets.version(new Request(`http://x/api/projects/${projectId}/preview-sheet/version`), ctx(projectId));

    const none = await version(id);
    expect(none.status).toBe(200);
    expect(none.headers.get("cache-control")).toBe("private, no-cache");
    expect(await none.json()).toEqual({ version: null });

    await applyProjectOps(db, EDITOR, { projectId: id, baseVersion: 0, ops: [{ op: "add_marker", marker: { at: 0, name: "look" } }] });
    await savePreviewSheet(db, EDITOR, id, 1, JPEG_BYTES, PLAN);
    expect(await (await version(id)).json()).toEqual({ version: 1 });

    const { id: deleted } = await createProject(db, EDITOR, { name: "Gone", format: "short_9x16" });
    await deleteProject(db, EDITOR, deleted);
    for (const missing of ["nope", deleted]) {
      const res = await version(missing);
      expect(res.status, missing).toBe(404);
      expect(await res.json()).toEqual({ code: "NOT_FOUND", message: `Project "${missing}" not found` });
    }
  });

  it("GET /version answers someone outside the project's space as for an unknown project, and a signed-out request is refused", async () => {
    const { db, sheets, auth, id } = await setup("editor");
    const version = () => sheets.version(new Request(`http://x/api/projects/${id}/preview-sheet/version`), ctx(id));
    await db.insert(user).values({ id: "u9", name: "U9", email: "u9@gmail.com" });
    auth.mockResolvedValueOnce({ id: "u9", email: "u9@gmail.com", name: "U9", image: null, allowlistRole: "editor" });
    const outside = await version();
    expect(outside.status).toBe(404);
    expect(await outside.json()).toEqual({ code: "NOT_FOUND", message: `Project "${id}" not found` });
    auth.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await version()).status).toBe(401);
  });

  it("a PUT from another site is refused", async () => {
    const { sheets, id } = await setup("editor");
    const res = await sheets.put(put(id, 0, JPEG_BYTES, PLAN, { origin: "https://elsewhere.test", host: "x" }), ctx(id));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN", message: "This request came from another site." });
    expect((await sheets.get(get(id), ctx(id))).status).toBe(404);
  });
});
