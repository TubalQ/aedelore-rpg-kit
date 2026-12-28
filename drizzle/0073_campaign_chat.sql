CREATE TABLE "chat_blocks" (
	"blocker_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "chat_blocks_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id"),
	CONSTRAINT "chat_blocks_not_self" CHECK ("chat_blocks"."blocker_id" <> "chat_blocks"."blocked_id")
);
--> statement-breakpoint
CREATE TABLE "chat_conversations" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"kind" text NOT NULL,
	"user_low" uuid,
	"user_high" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "chat_conversations_kind_check" CHECK ("chat_conversations"."kind" IN ('group', 'direct')),
	CONSTRAINT "chat_conversations_people_check" CHECK (("chat_conversations"."kind" = 'group' AND "chat_conversations"."user_low" IS NULL AND "chat_conversations"."user_high" IS NULL) OR ("chat_conversations"."kind" = 'direct' AND "chat_conversations"."user_low" IS NOT NULL AND "chat_conversations"."user_high" IS NOT NULL AND "chat_conversations"."user_low" < "chat_conversations"."user_high"))
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" integer NOT NULL,
	"sender_id" uuid NOT NULL,
	"body" text NOT NULL,
	"client_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp,
	CONSTRAINT "chat_messages_client_unique" UNIQUE("conversation_id","sender_id","client_id"),
	CONSTRAINT "chat_messages_body_size" CHECK (char_length("chat_messages"."body") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE TABLE "chat_reads" (
	"conversation_id" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_id" bigint NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "chat_reads_conversation_id_user_id_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_blocker_id_users_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_blocked_id_users_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_user_low_users_id_fk" FOREIGN KEY ("user_low") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_user_high_users_id_fk" FOREIGN KEY ("user_high") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_conversation_id_chat_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_conversation_id_chat_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_chat_blocks_blocked" ON "chat_blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_chat_conversations_direct" ON "chat_conversations" USING btree ("campaign_id","user_low","user_high") WHERE "chat_conversations"."kind" = 'direct';--> statement-breakpoint
CREATE UNIQUE INDEX "idx_chat_conversations_group" ON "chat_conversations" USING btree ("campaign_id") WHERE "chat_conversations"."kind" = 'group';--> statement-breakpoint
CREATE INDEX "idx_chat_conversations_user_low" ON "chat_conversations" USING btree ("user_low");--> statement-breakpoint
CREATE INDEX "idx_chat_conversations_user_high" ON "chat_conversations" USING btree ("user_high");--> statement-breakpoint
CREATE INDEX "idx_chat_messages_conversation" ON "chat_messages" USING btree ("conversation_id","id");--> statement-breakpoint
CREATE INDEX "idx_chat_messages_sender" ON "chat_messages" USING btree ("sender_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_chat_messages_deleted" ON "chat_messages" USING btree ("deleted_at") WHERE "chat_messages"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_chat_reads_user" ON "chat_reads" USING btree ("user_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION aedelore_notify_chat() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  conv record;
BEGIN
  SELECT campaign_id, kind, user_low, user_high INTO conv FROM chat_conversations WHERE id = NEW.conversation_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM pg_notify('aedelore_chat', json_build_object(
    'c', conv.campaign_id,
    'k', NEW.conversation_id,
    'u', CASE WHEN conv.kind = 'direct' THEN json_build_array(conv.user_low, conv.user_high) ELSE NULL END
  )::text);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER aedelore_notify_chat AFTER INSERT OR UPDATE ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION aedelore_notify_chat();
