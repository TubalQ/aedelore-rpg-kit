import { NextRequest } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { canFollowCampaign, readCampaignLiveState } from "@/lib/db/queries/campaign-live";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";
import { loggableError } from "@/lib/db/loggable-error";
import { claimStream, subscribeCampaign, type CampaignEvent } from "@/lib/realtime/changes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const HEARTBEAT_MS = 25_000;

// A stream ends by itself after 8 to 9 minutes, cleanly, and the page connects
// again at once and catches up with "ready". A proxy on the way may cut a
// longer response instead, as an error in the console: Traefik, for one, does
// at its writeTimeout (600 s in a common setup).
export const STREAM_LIFETIME_MS = { min: 8 * 60_000, spread: 60_000 } as const;
const streamLifetimeMs = (): number => STREAM_LIFETIME_MS.min + Math.floor(Math.random() * STREAM_LIFETIME_MS.spread);

// When the app stops, every page connects again. The browser waits this long
// first, spread over 5 to 15 s so the pages do not all come back at once.
const restartRetryMs = (): number => 5_000 + Math.floor(Math.random() * 10_000);

/**
 * Live updates for a campaign, as server-sent events. Each event says
 * only which table changed and its version ({"t": "characters", "v": "…"});
 * the page refetches what it shows. "ready" carries every table's version,
 * so that a page that connects again refetches only what changed
 * meanwhile. The event "chat" ({"k": conversation id}) says that a conversation
 * of the campaign chat the user is in has a new or removed message. Its DM and its players may follow it; the stream ends when a player
 * is removed or the campaign goes to the trash, and when the app stops. An
 * account holds at most STREAM_CAPS.perUser streams (429), the app
 * STREAM_CAPS.total (503). A stream lasts STREAM_LIFETIME_MS at most.
 */
export const GET = withApi(async (req: NextRequest, { params }: Params): Promise<Response> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }
  const userId = session.user.id;
  const { id } = await params;
  const campaignId = parseId(id);
  if (!(await canFollowCampaign(campaignId, userId))) {
    return codedError(404, "campaignNotFound");
  }

  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;
  let unsubscribe = (): void => {};
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let lifetime: ReturnType<typeof setTimeout> | undefined;

  const send = (text: string): void => {
    if (closed || !controller) return;
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      close();
    }
  };
  const close = (): void => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    unsubscribe();
    release();
    try {
      controller?.close();
    } catch {
      // already closed by the client
    }
  };
  // Throws 429 or 503 when there are too many. If the app stops, the stream
  // ends at once, so that Next's graceful stop is not held up by it.
  const release = claimStream(userId, () => {
    send(`retry: ${restartRetryMs()}\n\n`);
    close();
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      controller = c;
      // Until "ready" is sent, what the hub hands over waits here.
      let waiting: (() => void)[] | null = [];
      const whenReady = (run: () => void): void => {
        if (waiting) waiting.push(run);
        else run();
      };
      let unsubscribeNow: () => void;
      try {
        unsubscribeNow = await subscribeCampaign(campaignId, {
          userId,
          change: (event: CampaignEvent) => whenReady(() => send(`data: ${JSON.stringify(event)}\n\n`)),
          // A conversation the user is in changed: its id, never its text.
          chat: (conversationId: number) => whenReady(() => send(`event: chat\ndata: ${JSON.stringify({ k: conversationId })}\n\n`)),
          gone: () =>
            whenReady(() => {
              send(`event: gone\ndata: {}\n\n`);
              close();
            }),
          // The hub has logged why.
          failed: close,
        });
      } catch (err) {
        console.error(`[live] could not follow campaign ${campaignId}`, loggableError(err));
        close();
        return;
      }
      // Closed while it subscribed (the client left, or the app stops).
      if (closed) {
        unsubscribeNow();
        return;
      }
      unsubscribe = unsubscribeNow;

      // Read after subscribing: a change from before is in the versions, and
      // one from after comes as an event. The user is asked again too, so that
      // a removal between the check above and the subscription is not missed.
      let state: Awaited<ReturnType<typeof readCampaignLiveState>>;
      try {
        state = await readCampaignLiveState(campaignId, userId);
      } catch (err) {
        console.error(`[live] could not read campaign ${campaignId}`, loggableError(err));
        close();
        return;
      }
      if (closed) return;
      if (!state.follows) {
        send(`event: gone\ndata: {}\n\n`);
        close();
        return;
      }
      heartbeat = setInterval(() => send(`: ping\n\n`), HEARTBEAT_MS);
      lifetime = setTimeout(() => {
        send(`retry: 1000\n\n`);
        close();
      }, streamLifetimeMs());

      // Reconnect after 5 s if the connection drops; "ready" with the
      // versions tells the page what to refetch for the time it was not
      // listening. The comment right after is a second write: in a proxy's
      // access log a stream that got that far is longer than the preamble
      // alone.
      send(`retry: 5000\nevent: ready\ndata: ${JSON.stringify({ v: state.versions })}\n\n`);
      send(`: ok\n\n`);
      const queued = waiting;
      waiting = null;
      for (const run of queued) run();
    },
    cancel() {
      close();
    },
  });
  if (req.signal.aborted) close();
  else req.signal.addEventListener("abort", close, { once: true });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}, { gameData: false });
