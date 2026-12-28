import { z } from "zod";
import { DEFAULT_REDIRECT_SETTING, parseRedirectSetting } from "./auth/redirect-uris.js";

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const envSchema = z.object({
  API_URL: z.string().url().default("http://localhost:3002"),
  PUBLIC_URL: z.string().url().default("http://localhost:3100"),
  PORT: z.coerce.number().int().positive().default(3100),
  // Primary upstream OIDC provider (self-hosted Keycloak).
  KEYCLOAK_ISSUER: z.string().url(),
  KEYCLOAK_CLIENT_ID: z.string().min(1),
  KEYCLOAK_CLIENT_SECRET: z.string().min(1),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  // The exact callback URLs a sign-in may return to (auth/redirect-uris.ts).
  // The name is from when it held hosts; a bare known host still works.
  ALLOWED_REDIRECT_HOSTS: z
    .string()
    .default(DEFAULT_REDIRECT_SETTING)
    .transform((v, ctx) => {
      const parsed = parseRedirectSetting(v);
      if (parsed.ok) return parsed.value;
      ctx.addIssue({ code: "custom", message: parsed.error });
      return z.NEVER;
    }),
  // Clock time written on notes and log entries (HH:MM). UTC keeps the public
  // shell neutral; a table in one place sets its own zone, e.g. Europe/Stockholm.
  TIME_ZONE: z.string().default("UTC").refine(isTimeZone, { message: "Unknown IANA time zone" }),
});

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }
  return result.data;
}

export const config = loadConfig();
