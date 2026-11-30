import { sql } from "drizzle-orm";
import { bigint, boolean, check, customType, index, integer, jsonb, pgTable, primaryKey, real, serial, text, timestamp, unique, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { MediaAnalysis } from "@/lib/analysis/types";
import type { AgentKind } from "@/lib/connector/agents";
import type { PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import type { ReferenceAnalysis, StyleProfile } from "@/lib/style/types";
import type { CaptionWord, FormatId, Op, TimelineDoc } from "@/lib/timeline";
import { organization, user } from "./auth-schema";

export * from "./auth-schema";

export const allowlist = pgTable(
  "allowlist",
  {
    email: text("email").primaryKey(),
    role: text("role", { enum: ["admin", "editor", "viewer"] }).notNull(),
    invitedBy: text("invited_by"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("allowlist_role_check", sql`${t.role} in ('admin', 'editor', 'viewer')`),
    check("allowlist_email_normalized", sql`${t.email} = lower(trim(${t.email}))`),
  ],
);

// The space every project, folder and upload belongs to.
const spaceId = () =>
  text("space_id")
    .notNull()
    .references(() => organization.id);

// One level deep, in one space. Names are unique within a space regardless of case.
export const folders = pgTable(
  "folders",
  {
    id: text("id").primaryKey(),
    spaceId: spaceId(),
    name: text("name").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("folders_space_name_lower_unique").on(t.spaceId, sql`lower("name")`), index("folders_space_id_idx").on(t.spaceId)],
);

// drizzle 0.45 has no bytea(). PGlite reads a Uint8Array and neon-http a Buffer; hex text ("\x…") is decoded too,
// should a driver hand bytea over as text. Every read is copied into a fresh Uint8Array<ArrayBuffer>, which a
// Response body accepts.
const bytea = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Uint8Array | string }>({
  dataType: () => "bytea",
  fromDriver: (value) => (typeof value === "string" ? fromHex(value) : Uint8Array.from(value)),
});

function fromHex(text: string): Uint8Array<ArrayBuffer> {
  const hex = text.startsWith("\\x") ? text.slice(2) : text;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

export const projects = pgTable(
  "projects",
  {
    id: text("id").primaryKey(),
    spaceId: spaceId(),
    name: text("name").notNull(),
    format: text("format").$type<FormatId>().notNull(),
    doc: jsonb("doc").$type<TimelineDoc>().notNull(),
    version: integer("version").notNull().default(0),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    // Set when the project is deleted; a deleted project is hidden from every read and write.
    deletedAt: timestamp("deleted_at"),
    // Deleting a folder leaves its projects in no folder.
    folderId: text("folder_id").references(() => folders.id, { onDelete: "set null" }),
    // Kept in step with the doc; empty on rows old code wrote, so readers fall back to the doc.
    width: integer("width"),
    height: integer("height"),
    // The dashboard card's JPEG; only readThumbnail selects it.
    thumbnail: bytea("thumbnail"),
    // The project version the picture was drawn from.
    thumbnailVersion: integer("thumbnail_version"),
    // The version the last move to another space landed at.
    movedAtVersion: integer("moved_at_version"),
    // The contact sheet an AI agent can look at: a JPEG of small frames; only readPreviewSheet selects it.
    previewSheet: bytea("preview_sheet"),
    // The project version the sheet was drawn from.
    previewSheetVersion: integer("preview_sheet_version"),
    // Which frames the sheet shows, and how they are laid out.
    previewSheetFrames: jsonb("preview_sheet_frames").$type<PreviewSheetPlan>(),
  },
  (t) => [index("projects_space_id_idx").on(t.spaceId), index("projects_created_by_created_at_idx").on(t.createdBy, t.createdAt)],
);

// When each person last opened each project, for their Recent list.
export const projectOpens = pgTable(
  "project_opens",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    openedAt: timestamp("opened_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.projectId] })],
);

// The projects a space keeps pinned in its sidebar. A pin is the space's, not one person's: everyone in it sees the
// same list, oldest pin first.
export const projectPins = pgTable(
  "project_pins",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    pinnedBy: text("pinned_by").notNull(),
    pinnedAt: timestamp("pinned_at").notNull().defaultNow(),
  },
  (t) => [index("project_pins_space_id_idx").on(t.spaceId)],
);

// What each open editor tab has selected, so teammates in the same project see it. One row per tab, written by the
// tab's check for changes. A closing tab marks its row as left. A row not written for LIMITS.presenceTtlMs is left out
// of every read, and rows older than LIMITS.presenceKeepMs are deleted by anyone's check.
export const projectPresence = pgTable(
  "project_presence",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tabId: text("tab_id").notNull(),
    clipIds: jsonb("clip_ids").$type<string[]>().notNull(),
    trackId: text("track_id"),
    changedAt: timestamp("changed_at").notNull().defaultNow(), // when this tab's selection last changed: a person's latest tab wins
    seenAt: timestamp("seen_at").notNull().defaultNow(), // the database's clock, never the browser's
    leftAt: timestamp("left_at"), // set when the tab said it was closing; a late check from that tab then writes nothing
  },
  // No timestamp is indexed, so a refresh can be a heap-only update.
  (t) => [primaryKey({ columns: [t.projectId, t.userId, t.tabId] })],
);

export const projectOps = pgTable(
  "project_ops",
  {
    id: serial("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    ops: jsonb("ops").$type<Op[]>().notNull(),
    // Null on rows written before inverses were stored.
    inverse: jsonb("inverse").$type<Op[]>(),
    actor: text("actor").notNull(),
    // Set by a client that may retry a write; a request id is applied at most once per project.
    requestId: text("request_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("project_ops_project_id_version_unique").on(t.projectId, t.version),
    uniqueIndex("project_ops_project_id_request_id_unique").on(t.projectId, t.requestId),
    index("project_ops_actor_created_at_idx").on(t.actor, t.createdAt),
  ],
);

// One move of a project from a space to another. It stays unfinished (no finishedAt, no abandonedAt) while its
// copies of the project's media are being made.
export const projectMove = pgTable(
  "project_move",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    fromSpaceId: text("from_space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    toSpaceId: text("to_space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    startedBy: text("started_by").notNull(), // a user id
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
    abandonedAt: timestamp("abandoned_at"),
  },
  (t) => [index("project_move_project_id_idx").on(t.projectId), index("project_move_started_by_idx").on(t.startedBy), index("project_move_to_space_id_started_at_idx").on(t.toSpaceId, t.startedAt)],
);

export const assets = pgTable(
  "assets",
  {
    id: text("id").primaryKey(),
    spaceId: spaceId(),
    kind: text("kind", { enum: ["video", "image", "audio"] }).notNull(),
    name: text("name").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    lastModifiedMs: bigint("last_modified_ms", { mode: "number" }).notNull(),
    status: text("status", { enum: ["uploading", "ready"] }).notNull().default("uploading"),
    driveFileId: text("drive_file_id"),
    uploadUrl: text("upload_url"), // the session address; a secret; cleared when the upload completes
    durationMs: integer("duration_ms"),
    width: integer("width"), // as shown, after rotation
    height: integer("height"),
    fps: real("fps"),
    hasAudio: boolean("has_audio").notNull().default(false),
    videoCodec: text("video_codec"),
    previewStatus: text("preview_status", { enum: ["none", "pending", "ready", "failed"] }).notNull().default("none"),
    previewFileId: text("preview_file_id"),
    posterFileId: text("poster_file_id"),
    pendingPreviewFileId: text("pending_preview_file_id"), // chosen when that upload was opened; moved over when it completes
    pendingPosterFileId: text("pending_poster_file_id"),
    event: text("event"),
    uploadedBy: text("uploaded_by").notNull(), // a user id
    createdAt: timestamp("created_at").notNull().defaultNow(),
    readyAt: timestamp("ready_at"),
    removedAt: timestamp("removed_at"),
    removedBy: text("removed_by"),
    // Set while the asset is a copy made by an unfinished move; finishing the move clears it. Copies are not in the library.
    moveId: text("move_id").references(() => projectMove.id, { onDelete: "set null" }),
    // The asset this one was copied from. Kept after the move, as a record.
    copiedFrom: text("copied_from"),
  },
  (t) => [
    check("assets_kind_check", sql`${t.kind} in ('video', 'image', 'audio')`),
    check("assets_status_check", sql`${t.status} in ('uploading', 'ready')`),
    check("assets_preview_status_check", sql`${t.previewStatus} in ('none', 'pending', 'ready', 'failed')`),
    // One unfinished upload per member and file: choosing the same file again finds it. A move's unfinished copies are
    // held to this too: the index stays as it was so older code keeps working against this database (docs/deploy.md).
    uniqueIndex("assets_unfinished_upload_unique").on(t.spaceId, t.uploadedBy, t.fileName, t.sizeBytes, t.lastModifiedMs).where(sql`${t.status} = 'uploading'`),
    index("assets_created_at_idx").on(t.createdAt),
    index("assets_space_id_idx").on(t.spaceId),
    index("assets_uploaded_by_created_at_idx").on(t.uploadedBy, t.createdAt),
  ],
);

// A person's connected Google account. The refresh token is kept encrypted and never leaves the server.
export const driveConnection = pgTable(
  "drive_connection",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    googleSub: text("google_sub").notNull(), // Google's account id
    email: text("email").notNull(), // shown in settings
    refreshTokenEnc: text("refresh_token_enc").notNull(),
    scopes: text("scopes").notNull(), // space-separated, as Google granted
    brokenAt: timestamp("broken_at"),
    brokenReason: text("broken_reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("drive_connection_user_sub_unique").on(t.userId, t.googleSub)],
);

// Where a space keeps its media. Every space has one row once it is set up.
export const spaceStorage = pgTable(
  "space_storage",
  {
    spaceId: text("space_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["shared_folder", "google_account"] }).notNull(),
    connectionId: text("connection_id").references(() => driveConnection.id, { onDelete: "restrict" }), // null for shared_folder
    rootFolderId: text("root_folder_id"), // null for shared_folder: use DRIVE_FOLDER_ID
    folderName: text("folder_name"),
    readerEmail: text("reader_email"), // no longer used (teams had reader service accounts until 0019); kept, not dropped
    googleSub: text("google_sub"), // the Google account of a google_account space; one account backs one space
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("space_storage_kind_check", sql`${t.kind} in ('shared_folder', 'google_account')`),
    check(
      "space_storage_shape_check",
      sql`(${t.kind} = 'shared_folder' and ${t.connectionId} is null) or (${t.kind} = 'google_account' and ${t.connectionId} is not null and ${t.rootFolderId} is not null)`,
    ),
    uniqueIndex("space_storage_google_sub_unique").on(t.googleSub).where(sql`google_sub is not null`),
  ],
);

// A space's brand kit: the fonts its titles, subtitles and body text start in, its colors and its logos (images of
// the space's own media, in the order shown). No row is the default kit (src/lib/brand/service.ts).
export const brandKit = pgTable("brand_kit", {
  spaceId: text("space_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  titleFont: text("title_font").notNull(),
  subtitleFont: text("subtitle_font").notNull(),
  bodyFont: text("body_font").notNull(),
  colors: jsonb("colors").$type<string[]>().notNull().default([]),
  logoAssetIds: jsonb("logo_asset_ids").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  updatedBy: text("updated_by"), // an actor id: a person's, or an agent's acting for them
});

// The space each person opened last, so /dashboard takes them back to it.
export const spaceVisits = pgTable("space_visits", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  spaceId: text("space_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  visitedAt: timestamp("visited_at").notNull().defaultNow(),
});

// Who has seen the intro tutorial, so the welcome dialog opens once per account and not once per browser.
export const tutorialViews = pgTable("tutorial_views", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  seenAt: timestamp("seen_at").notNull().defaultNow(),
});

// Who has finished the first-visit flow. The migration that made this table marks every account that already existed.
export const onboarding = pgTable("onboarding", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  finishedAt: timestamp("finished_at").notNull().defaultNow(),
});

// A member's personal access token for an AI agent that cannot sign in through a browser and sends a header instead.
// Only the sha256 of the token is kept; the token itself is shown once, when it is made. The agent kinds are listed
// here as in AGENT_KINDS (src/lib/connector/agents.ts): adding a kind there needs a migration that widens the check.
export const agentToken = pgTable(
  "agent_token",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    agent: text("agent").$type<AgentKind>().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    // The token's last 4 characters, so the member can tell their tokens apart.
    preview: text("preview").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at"),
    expiresAt: timestamp("expires_at"),
  },
  (t) => [
    check(
      "agent_token_agent_check",
      sql`${t.agent} in ('claude', 'chatgpt', 'claude-code', 'cursor', 'vscode', 'codex', 'gemini-cli', 'openai-api', 'other')`,
    ),
    index("agent_token_user_id_idx").on(t.userId),
  ],
);

// A template: a project's doc with its slot clips emptied, kept by a space so new projects can start from it. The
// built-in starters are not rows (src/lib/templates/starters.ts).
export const templates = pgTable(
  "templates",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    instructions: text("instructions").notNull().default(""),
    format: text("format").$type<FormatId>().notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    doc: jsonb("doc").$type<TimelineDoc>().notNull(),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("templates_space_name_idx").on(t.spaceId, sql`lower(${t.name})`)],
);

// The social channel a space posts its videos to: one per space and platform, connected by an admin of the space.
// The refresh token is kept encrypted and never leaves the server.
export const socialConnection = pgTable(
  "social_connection",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    platform: text("platform", { enum: ["youtube"] }).notNull(),
    connectedBy: text("connected_by").notNull(), // a user id
    googleSub: text("google_sub").notNull(), // Google's account id
    email: text("email").notNull(), // the Google account's, shown when the channel's name is not known
    channelId: text("channel_id"), // null when the person did not let EasyEdit read the channel
    channelTitle: text("channel_title"),
    refreshTokenEnc: text("refresh_token_enc").notNull(),
    scopes: text("scopes").notNull(), // space-separated, as Google granted
    brokenAt: timestamp("broken_at"),
    brokenReason: text("broken_reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("social_connection_platform_check", sql`${t.platform} in ('youtube')`),
    uniqueIndex("social_connection_space_platform_unique").on(t.spaceId, t.platform),
  ],
);

// One video a person posted, or started posting, from a space to its channel. The upload address is the permission
// to send that one video, so it is kept encrypted and dropped once the post has ended.
export const socialPost = pgTable(
  "social_post",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    platform: text("platform", { enum: ["youtube"] }).notNull(),
    postedBy: text("posted_by").notNull(), // a user id
    title: text("title").notNull(),
    visibility: text("visibility", { enum: ["private", "unlisted", "public"] }).notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    status: text("status", { enum: ["uploading", "posted", "failed", "canceled"] }).notNull().default("uploading"),
    uploadUrlEnc: text("upload_url_enc"), // null once the post has ended
    videoId: text("video_id"), // the platform's id of the posted video
    createdAt: timestamp("created_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [
    check("social_post_platform_check", sql`${t.platform} in ('youtube')`),
    check("social_post_visibility_check", sql`${t.visibility} in ('private', 'unlisted', 'public')`),
    check("social_post_status_check", sql`${t.status} in ('uploading', 'posted', 'failed', 'canceled')`),
    index("social_post_space_created_at_idx").on(t.spaceId, t.createdAt),
  ],
);

// The words speech recognition found in one media file, kept so a file is transcribed once and every project in the
// space can caption from it. One row per file; it goes when the file does.
export const assetTranscripts = pgTable(
  "asset_transcripts",
  {
    assetId: text("asset_id")
      .primaryKey()
      .references(() => assets.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    words: jsonb("words").$type<CaptionWord[]>().notNull(),
    model: text("model").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("asset_transcripts_space_id_idx").on(t.spaceId)],
);

// Review comments: notes left at a moment (a frame) of a project by the people of its space. A reply names the
// comment it answers (one level deep) and goes when that comment does. Only a thread's first comment is resolved.
export const projectComments = pgTable(
  "project_comments",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    author: text("author").notNull(), // a user id
    frame: integer("frame").notNull(),
    body: text("body").notNull(),
    parentId: text("parent_id").references((): AnyPgColumn => projectComments.id, { onDelete: "cascade" }),
    resolvedAt: timestamp("resolved_at"),
    resolvedBy: text("resolved_by"), // a user id
    createdAt: timestamp("created_at").notNull().defaultNow(),
    editedAt: timestamp("edited_at"),
  },
  (t) => [index("project_comments_project_id_frame_idx").on(t.projectId, t.frame), check("project_comments_frame_check", sql`${t.frame} >= 0`)],
);

// Named versions of a project: its timeline as it was when someone kept it under a name. `version` is the project
// version the timeline was copied at.
export const projectVersions = pgTable(
  "project_versions",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    doc: jsonb("doc").$type<TimelineDoc>().notNull(),
    version: integer("version").notNull(),
    createdBy: text("created_by").notNull(), // a user id
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("project_versions_project_id_created_at_idx").on(t.projectId, t.createdAt)],
);

// A space's style: how its videos look and feel, filled in by its people or by agents acting for them, and read by
// agents before they edit. No row is a style nobody has filled in (src/lib/style/service.ts).
export const spaceStyle = pgTable("space_style", {
  spaceId: text("space_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  profile: jsonb("profile").$type<StyleProfile>().notNull().default({}),
  notes: text("notes").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  updatedBy: text("updated_by"), // an actor id: a person's, or an agent's acting for them
});

// What a space's style learns from: one of its videos (analyzed later in a browser, so it waits as pending), a public
// link (its site's public facts only, never the video), or one of its past projects (counted when added). Each is
// added once per space, and goes when its video or project does.
export const styleReference = pgTable(
  "style_reference",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["video", "link", "project"] }).notNull(),
    title: text("title").notNull(),
    assetId: text("asset_id").references(() => assets.id, { onDelete: "cascade" }), // kind video
    projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }), // kind project
    url: text("url"), // kind link: the video's one address on its site
    provider: text("provider", { enum: ["youtube", "vimeo", "tiktok", "channel"] }), // kind link; "channel" is from the space's connected channel
    author: text("author"),
    thumbnailUrl: text("thumbnail_url"), // only on the video sites' own image servers
    status: text("status", { enum: ["pending", "ready", "failed"] }).notNull().default("ready"),
    failure: text("failure"), // why a failed video's analysis failed, in plain words
    analysis: jsonb("analysis").$type<ReferenceAnalysis | Record<string, never>>().notNull().default({}),
    sheet: bytea("sheet"), // kind video: its strip of frames, a JPEG; only referenceSheet and styleForAgents select it
    fetchedAt: timestamp("fetched_at"), // when a link's facts were read; a channel's are trimmed after 30 days
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("style_reference_kind_check", sql`${t.kind} in ('video', 'link', 'project')`),
    check("style_reference_status_check", sql`${t.status} in ('pending', 'ready', 'failed')`),
    check("style_reference_provider_check", sql`${t.provider} is null or ${t.provider} in ('youtube', 'vimeo', 'tiktok', 'channel')`),
    check(
      "style_reference_source_check",
      sql`(${t.kind} = 'video' and ${t.assetId} is not null) or (${t.kind} = 'link' and ${t.url} is not null) or (${t.kind} = 'project' and ${t.projectId} is not null)`,
    ),
    index("style_reference_space_id_idx").on(t.spaceId),
    uniqueIndex("style_reference_space_asset_unique").on(t.spaceId, t.assetId),
    uniqueIndex("style_reference_space_project_unique").on(t.spaceId, t.projectId),
    uniqueIndex("style_reference_space_url_unique").on(t.spaceId, t.url),
  ],
);

// What a browser measured in a file of the media library, for agents: its shots and a sheet of its frames, how its
// sound runs, and a song's beat (src/lib/analysis). One row a file. A file that couldn't be measured keeps why in
// `failure`, with no analysis, so browsers don't try it again and again; `version` is the measuring's version, and a
// file measured by an older one is measured again.
export const assetAnalysis = pgTable(
  "asset_analysis",
  {
    assetId: text("asset_id")
      .primaryKey()
      .references(() => assets.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    analysis: jsonb("analysis").$type<MediaAnalysis>(),
    sheet: bytea("sheet"), // a video's sheet of frames, a JPEG; only the agents' read selects it
    failure: text("failure"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("asset_analysis_space_id_idx").on(t.spaceId), check("asset_analysis_outcome_check", sql`(${t.analysis} is null) <> (${t.failure} is null)`)],
);
