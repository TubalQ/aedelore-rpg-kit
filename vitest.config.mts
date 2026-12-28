import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

// Postgres' notice for each table a TRUNCATE ... CASCADE also empties, as
// postgres.js logs it. The *.db.test.ts files empty their tables before every
// test, which buried the rest of the log under tens of thousands of lines.
// Vitest hands over a test's buffered console output in one piece, so a piece
// is left out only when nothing but these notices is in it.
const TRUNCATE_CASCADE_NOTICE = /\{\s*severity_local: 'NOTICE',[^{}]*routine: 'ExecuteTruncateGuts'\s*\}/g;
const onlyTruncateNotices = (log: string): boolean => log.replace(TRUNCATE_CASCADE_NOTICE, "").trim() === "";

// Unit tests (domain and schemas are plain TS, no Next runtime). Run with `npm test`.
export default defineConfig({
  test: {
    environment: "node",
    // scripts/: the tests of the repo's own scripts.
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "scripts/**/*.test.ts"],
    // Tests run as server code, which plays on the bundled seed until a live
    // system is set (src/systems/runtime.ts). The browser holds no seed.
    setupFiles: ["src/systems/server-seed.ts"],
    onConsoleLog: (log) => !onlyTruncateNotices(log),
    // An error outside any test (an unhandled rejection, an uncaught
    // exception, a worker that died) fails the run with "Errors 1 error" even
    // when every test passed. The summary prints it last, where a long log
    // can hide it: print it here too, the moment it comes, with the file and
    // the test it came from. Returns nothing, so the run still fails.
    onUnhandledError: (error) => {
      const file = "VITEST_TEST_PATH" in error ? String(error.VITEST_TEST_PATH) : "(no test file)";
      const test = "VITEST_TEST_NAME" in error && error.VITEST_TEST_NAME ? String(error.VITEST_TEST_NAME) : "(outside a test)";
      process.stderr.write(
        `\n!! unhandled error (${error.type}) in ${file}, ${test}:\n${error.stack ?? `${error.name ?? "Error"}: ${error.message}`}\n\n`,
      );
    },
  },
  resolve: {
    alias: { "@": resolve(import.meta.dirname, "src") },
  },
});
