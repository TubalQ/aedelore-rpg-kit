import { afterAll, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { beginShutdown, isShuttingDown, onShutdown } from "./shutdown";

// On SIGTERM Next's server.close() waits for every connection.
// A live stream and a keep-alive connection that keeps getting requests never
// end by themselves, so the stop ran into podman's timeout and SIGKILL.
// Signals are not sent here: beginShutdown is what the signal runs.

describe("graceful stop", () => {
  const streams = new Set<http.ServerResponse>();
  const server = http.createServer((req, res) => {
    if (req.url === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: ready\ndata: {}\n\n");
      streams.add(res);
      return;
    }
    res.end("ok");
  });
  const agent = new http.Agent({ keepAlive: true });
  afterAll(() => {
    agent.destroy();
    server.closeAllConnections();
  });

  const get = (path: string): Promise<http.IncomingMessage> =>
    new Promise((resolve, reject) => {
      const port = (server.address() as AddressInfo).port;
      http.get({ port, path, agent }, resolve).on("error", reject);
    });

  it("ends the streams and the busy keep-alive connections, so the server closes", async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    let ended = 0;
    onShutdown(() => {
      for (const res of streams) res.end();
      ended = streams.size;
    });
    const live = await get("/events");
    live.resume();
    const before = await get("/x");
    before.resume();
    expect(before.headers.connection).toBe("keep-alive");

    // Traefik keeps one connection busy: a request every 100 ms.
    const answers: (string | undefined)[] = [];
    const busy = setInterval(() => {
      get("/x").then(
        (res) => {
          answers.push(res.headers.connection);
          res.resume();
        },
        () => answers.push("refused"),
      );
    }, 100);

    const started = Date.now();
    const closed = new Promise<void>((r) => server.close(() => r()));
    beginShutdown();
    expect(isShuttingDown()).toBe(true);
    expect(ended).toBe(1);
    await closed;
    clearInterval(busy);
    // Without the drain this never closes while the requests keep coming.
    expect(Date.now() - started).toBeLessThan(2000);
    expect(answers.filter((a) => a === "keep-alive")).toEqual([]);
  });
});
