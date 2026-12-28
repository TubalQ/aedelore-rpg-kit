import { z } from "zod";

// Runs in the browser before hydration, before any page module builds a schema
// (Next's instrumentation-client convention). Zod 4 compiles object schemas with
// `new Function` and probes for it first; the CSP has no 'unsafe-eval' outside
// `next dev` (src/lib/csp/policy.ts), so each probe and compile would be a
// violation, and a flood of reports from the character sheet. Jitless mode
// skips both and parses the same way.
z.config({ jitless: true });
