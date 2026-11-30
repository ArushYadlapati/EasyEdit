import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DB } from "@/db";
import { PICTURE_CURSOR } from "@/lib/mcp/picture";
import { savePreviewSheet } from "@/lib/projects/preview-sheets";
import { testActor } from "../helpers/actor";
import { startConnectorApp, type ConnectorApp } from "../helpers/connector";

let testDb: DB;
vi.mock("@/db", async (original) => ({ ...(await original<typeof import("@/db")>()), getDb: () => testDb }));

let app: ConnectorApp;
beforeAll(async () => {
  app = await startConnectorApp();
  testDb = app.db;
});
afterAll(() => app.stop());

type Part = { type: string; text?: string; data?: string; mimeType?: string };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);

describe("an agent looks at a project through the connector", () => {
  it("asks with get_project's own cursor, as a number its unchanged input takes, and gets the sheet as a picture after the text", async () => {
    const c = await app.connect("ada@gmail.com");
    const client = await app.mcpClient(c.accessToken);
    try {
      const { tools } = await client.listTools();
      // The input is the one it always was: a whole number from 0 up. The word "picture" would not pass it.
      expect(tools.find((t) => t.name === "get_project")?.inputSchema.properties?.cursor).toMatchObject({ type: "integer", minimum: 0 });

      const created = await client.callTool({ name: "create_project", arguments: { name: "Trailer", format: "long_16x9", space: "personal" } });
      const id = /\(id ([^)]+)\)/.exec((created.content as Part[])[0].text!)![1];

      const read = await client.callTool({ name: "get_project", arguments: { project_id: id } });
      expect((read.content as Part[])[0].text!.split("\n").at(-1)).toBe(`Picture: none drawn yet. get_project with project_id "${id}" and cursor ${PICTURE_CURSOR} says how to get one.`);

      const none = await client.callTool({ name: "get_project", arguments: { project_id: id, cursor: PICTURE_CURSOR } });
      expect(none.isError).not.toBe(true);
      expect((none.content as Part[]).map((part) => part.type)).toEqual(["text"]);
      expect((none.content as Part[])[0].text).toContain(`No picture of project "Trailer" (id ${id}) yet.`);

      // An editor's browser draws and stores the sheet; here the service is called as that route calls it.
      const spaceId = (await app.db.query.projects.findFirst({ columns: { spaceId: true }, where: (p, { eq }) => eq(p.id, id) }))!.spaceId;
      const person = testActor({ userId: c.userId, email: "ada@gmail.com", role: "admin", spaceId });
      expect(await savePreviewSheet(app.db, person, id, 0, JPEG, { fps: 30, columns: 1, frames: [0], markers: [] })).toEqual({ saved: true });

      const seen = await client.callTool({ name: "get_project", arguments: { project_id: id, cursor: PICTURE_CURSOR } });
      expect(seen.isError).not.toBe(true);
      const parts = seen.content as Part[];
      expect(parts.map((part) => part.type)).toEqual(["text", "image"]);
      expect(parts[0].text).toContain("drawn by the editor at version 0.");
      expect(parts[0].text).toContain("1. 0.00s (frame 0)");
      expect(parts[1].mimeType).toBe("image/jpeg");
      expect([...Buffer.from(parts[1].data!, "base64")]).toEqual([...JPEG]);
    } finally {
      await client.close();
    }
  });

  it("the word picture as the cursor is refused by the tool's input, which is why the picture has a number", async () => {
    const c = await app.connect("grace@gmail.com");
    const client = await app.mcpClient(c.accessToken);
    try {
      const created = await client.callTool({ name: "create_project", arguments: { name: "Trailer", format: "long_16x9", space: "personal" } });
      const id = /\(id ([^)]+)\)/.exec((created.content as Part[])[0].text!)![1];
      const refused = await client.callTool({ name: "get_project", arguments: { project_id: id, cursor: "picture" } }).then(
        (result) => result.isError === true,
        () => true,
      );
      expect(refused).toBe(true);
    } finally {
      await client.close();
    }
  });
});
