CREATE TABLE "system_data_translations" (
	"system" text NOT NULL,
	"kind" text NOT NULL,
	"locale" text NOT NULL,
	"texts" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "system_data_translations_system_kind_locale_pk" PRIMARY KEY("system","kind","locale"),
	CONSTRAINT "system_data_translations_locale_check" CHECK ("system_data_translations"."locale" IN ('es')),
	CONSTRAINT "system_data_translations_texts_check" CHECK (jsonb_typeof("system_data_translations"."texts") = 'object'),
	CONSTRAINT "system_data_translations_texts_size" CHECK (octet_length("system_data_translations"."texts"::text) <= 4194304)
);
