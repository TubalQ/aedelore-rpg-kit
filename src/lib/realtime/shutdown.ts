import http from "node:http";
import { subscribe } from "node:diagnostics_channel";

// ---------------------------------------------------------------------------
// The app's part of a graceful stop. On SIGTERM Next stops
// listening, waits until every open connection has ended, and then exits with
// 143 (next/dist/server/lib/start-server.js, deploy/README.md). Two kinds of
// connection never end by themselves: a live stream (the hub ends those, see
// changes.ts), and a keep-alive connection that Traefik keeps reusing for the
// next request. Then podman's stop timeout ran out and ended in SIGKILL.
//
// So on the same signal this runs the onShutdown callbacks, answers every
// request after it with "Connection: close", and closes connections as soon
// as they are idle. It never exits the process: Next's own handler does that
// once its drain is done, and a handler that exits would skip the drain.
// ---------------------------------------------------------------------------

interface ShutdownState {
  closing: boolean;
  subscribed: boolean;
  signalled: boolean;
  callbacks: Set<() => void>;
  servers: Set<http.Server>;
}

// One per process, also across dev reloads and route bundles.
const globalState = globalThis as typeof globalThis & { __aedeloreShutdown?: ShutdownState };
const state: ShutdownState = (globalState.__aedeloreShutdown ??= {
  closing: false,
  subscribed: false,
  signalled: false,
  callbacks: new Set(),
  servers: new Set(),
});

const SIGNALS = ["SIGTERM", "SIGINT"] as const;
// How often idle connections are closed while the app stops.
const IDLE_SWEEP_MS = 250;

/** True once the app has been told to stop. */
export function isShuttingDown(): boolean {
  return state.closing;
}

/** Runs `fn` once when the app is told to stop. Returns the unregister. */
export function onShutdown(fn: () => void): () => void {
  watch();
  state.callbacks.add(fn);
  return () => {
    state.callbacks.delete(fn);
  };
}

function onRequestStart(message: unknown): void {
  if (typeof message !== "object" || message === null) return;
  if ("server" in message && message.server instanceof http.Server) state.servers.add(message.server);
  if (state.closing && "response" in message && message.response instanceof http.ServerResponse) {
    message.response.setHeader("Connection", "close");
  }
}

function watch(): void {
  if (!state.subscribed) {
    state.subscribed = true;
    subscribe("http.server.request.start", onRequestStart);
  }
  // Only next to Next's own handler (next start, next dev). Alone, a listener
  // would keep the signal from ending the process, in a build worker or a test.
  if (!state.signalled && process.listenerCount("SIGTERM") > 0) {
    state.signalled = true;
    for (const signal of SIGNALS) process.once(signal, beginShutdown);
  }
}

/** What the signal does; exported for the tests. Safe to call more than once. */
export function beginShutdown(): void {
  if (state.closing) return;
  state.closing = true;
  for (const fn of state.callbacks) {
    try {
      fn();
    } catch (err) {
      console.error("[shutdown] a close step failed", err);
    }
  }
  // Idle now, or idle after the answer it was sending: closed, so the server
  // is done as soon as the requests in flight are.
  const sweep = setInterval(() => {
    for (const server of state.servers) server.closeIdleConnections();
  }, IDLE_SWEEP_MS);
  sweep.unref();
}
