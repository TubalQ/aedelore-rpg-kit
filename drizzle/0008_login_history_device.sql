ALTER TABLE "login_history" ADD COLUMN "browser" varchar(40);--> statement-breakpoint
ALTER TABLE "login_history" ADD COLUMN "os" varchar(40);--> statement-breakpoint
ALTER TABLE "login_history" ADD COLUMN "device" varchar(16);--> statement-breakpoint
ALTER TABLE "login_history" ADD COLUMN "client" varchar(16);