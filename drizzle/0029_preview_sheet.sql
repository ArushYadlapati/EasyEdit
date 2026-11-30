ALTER TABLE "projects" ADD COLUMN "preview_sheet" "bytea";--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "preview_sheet_version" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "preview_sheet_frames" jsonb;