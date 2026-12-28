CREATE TABLE "campaign_transfers" (
	"campaign_id" integer PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaign_transfers" ADD CONSTRAINT "campaign_transfers_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_transfers" ADD CONSTRAINT "campaign_transfers_member_fk" FOREIGN KEY ("campaign_id","user_id") REFERENCES "public"."campaign_players"("campaign_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_campaign_transfers_user_id" ON "campaign_transfers" USING btree ("user_id");
--> statement-breakpoint
CREATE TRIGGER aedelore_notify AFTER INSERT OR UPDATE OR DELETE ON campaign_transfers
  FOR EACH ROW EXECUTE FUNCTION aedelore_notify_change('campaign_id');
