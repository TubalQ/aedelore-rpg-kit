// Requirement: the reverse proxy in front must set (overwrite) X-Real-IP on
// every request it forwards, so a client cannot make it leave the header out,
// and the app's port must be reachable only through that proxy. A request
// without the header then reached the app's port directly: the container's
// health check, any deploy tool or monitor that calls it on the loopback, and
// the MCP server. src/proxy.ts uses the same rule to give the MCP its own
// rate-limit bucket. Without such a proxy in front, every caller counts as
// direct, so a direct caller must get nothing that would matter to anyone else.

/** The header the reverse proxy sets on every request it forwards. */
export const REAL_IP_HEADER = "x-real-ip";

/** Did the request reach the app's port without passing the reverse proxy? */
export function isDirectCaller(headers: Headers): boolean {
  return !headers.get(REAL_IP_HEADER);
}
