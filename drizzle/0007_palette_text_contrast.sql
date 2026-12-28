-- Raises the text and accent colours of the palettes to a readable contrast
-- where they still have the colours they were seeded with; a colour an admin
-- changed stays. The kit keeps the statements for the example system's
-- palettes and leaves out those for the palettes of the game this kit's
-- platform was built for, which the kit does not ship.
UPDATE "system_data" SET "data" = jsonb_set("data", '{dark-glass,colors,text-faint}', '"#8c8c92"') WHERE "kind" = 'palettes' AND "data" #>> '{dark-glass,colors,text-faint}' = '#83838a';
--> statement-breakpoint
UPDATE "system_data" SET "data" = jsonb_set("data", '{dark-glass,colors,accent-purple}', '"#997fd2"') WHERE "kind" = 'palettes' AND "data" #>> '{dark-glass,colors,accent-purple}' = '#8a6ccb';
--> statement-breakpoint
UPDATE "system_data" SET "data" = jsonb_set("data", '{midnight,colors,text-faint}', '"#7e8697"') WHERE "kind" = 'palettes' AND "data" #>> '{midnight,colors,text-faint}' = '#778092';
--> statement-breakpoint
UPDATE "system_data" SET "data" = jsonb_set("data", '{midnight,colors,accent-purple}', '"#6886c2"') WHERE "kind" = 'palettes' AND "data" #>> '{midnight,colors,accent-purple}' = '#5b7bbd';
--> statement-breakpoint
UPDATE "system_data" SET "data" = jsonb_set("data", '{ember,colors,text-faint}', '"#958071"') WHERE "kind" = 'palettes' AND "data" #>> '{ember,colors,text-faint}' = '#907a6b';
--> statement-breakpoint
UPDATE "system_data" SET "data" = jsonb_set("data", '{ember,colors,accent-purple}', '"#c86a4c"') WHERE "kind" = 'palettes' AND "data" #>> '{ember,colors,accent-purple}' = '#bf5b3b';
--> statement-breakpoint
UPDATE "system_data" SET "data" = jsonb_set("data", '{forest,colors,text-faint}', '"#6c8d75"') WHERE "kind" = 'palettes' AND "data" #>> '{forest,colors,text-faint}' = '#688770';
