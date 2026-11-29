CREATE TABLE "asset_analysis" (
	"asset_id" text PRIMARY KEY NOT NULL,
	"space_id" text NOT NULL,
	"version" integer NOT NULL,
	"analysis" jsonb,
	"sheet" "bytea",
	"failure" text,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "asset_analysis_outcome_check" CHECK (("asset_analysis"."analysis" is null) <> ("asset_analysis"."failure" is null))
);
--> statement-breakpoint
ALTER TABLE "asset_analysis" ADD CONSTRAINT "asset_analysis_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_analysis" ADD CONSTRAINT "asset_analysis_space_id_organization_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_analysis_space_id_idx" ON "asset_analysis" USING btree ("space_id");