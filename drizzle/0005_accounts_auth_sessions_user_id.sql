CREATE INDEX "idx_accounts_user_id" ON "accounts" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "idx_auth_sessions_user_id" ON "auth_sessions" USING btree ("userId");