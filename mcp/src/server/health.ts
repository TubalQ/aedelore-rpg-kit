/**
 * What /health says. The MCP serves even when its copy of the app's contract
 * has drifted (the tools then may send or expect values the app does not
 * know), so the answer stays 200 for the container's health check, and any
 * deploy tool or monitor that calls it on the loopback; the status says
 * "drift" and names the lists, so a look at /health shows it instead of a
 * plain "ok".
 */
export type Health = {
  status: "ok" | "drift";
  sessions: number;
  uptime: number;
  gameDataAgeMs: number;
  contractDrift: string[];
};

export function healthBody(input: Omit<Health, "status">): Health {
  return { status: input.contractDrift.length > 0 ? "drift" : "ok", ...input };
}
