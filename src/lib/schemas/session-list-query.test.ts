import { describe, expect, it } from "vitest";
import { SESSION_LIST_MAX_IDS, SessionListQuerySchema } from "./session";

// GET /api/campaigns/:id/sessions: ?ids= names the sessions to answer, so the
// MCP's campaign overview reads only the few it shows in full.
describe("the session list's query", () => {
  it("reads ids as a list without repeats, next to either view", () => {
    expect(SessionListQuerySchema.parse({})).toEqual({ view: "full" });
    expect(SessionListQuerySchema.parse({ ids: "7,3,7" })).toEqual({ view: "full", ids: [7, 3] });
    expect(SessionListQuerySchema.parse({ view: "summary", ids: "12" })).toEqual({ view: "summary", ids: [12] });
  });

  it("refuses ids that are not a comma-separated list of positive ids, or too many", () => {
    const tooMany = Array.from({ length: SESSION_LIST_MAX_IDS + 1 }, (_, i) => i + 1).join(",");
    const most = Array.from({ length: SESSION_LIST_MAX_IDS }, (_, i) => i + 1).join(",");
    for (const ids of ["", "a", "1,,2", "1,", "0", "-3", "1.5", "99999999999", tooMany]) {
      expect(SessionListQuerySchema.safeParse({ ids }).success, ids).toBe(false);
    }
    expect(SessionListQuerySchema.safeParse({ ids: most }).success).toBe(true);
  });
});
