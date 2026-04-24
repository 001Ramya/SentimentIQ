import { createFileRoute } from "@tanstack/react-router";

type YouTubeCommentThread = {
  snippet?: {
    topLevelComment?: { snippet?: { textDisplay?: string; textOriginal?: string; publishedAt?: string } };
  };
  replies?: { comments?: Array<{ snippet?: { textDisplay?: string; textOriginal?: string; publishedAt?: string } }> };
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, Accept, Origin",
  "Access-Control-Max-Age": "86400",
};

export const Route = createFileRoute("/api/youtube-comments")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      POST: async ({ request }) => {
        try {
          const apiKey = process.env.YOUTUBE_API_KEY;
          if (!apiKey) return jsonError("YOUTUBE_API_KEY is not configured", 500);

          const body = (await request.json()) as { url?: unknown; limit?: unknown };
          const url = typeof body.url === "string" ? body.url.trim() : "";
          const limit = Math.min(250, Math.max(1, typeof body.limit === "number" ? body.limit : 150));
          const videoId = extractVideoId(url);
          if (!videoId) return jsonError("Please enter a valid YouTube video URL.", 400);

          const encoder = new TextEncoder();
          const stream = new ReadableStream({
            async start(controller) {
              const send = (value: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
              let fetched = 0;
              let pageToken = "";
              let total = limit;

              try {
                send({ type: "meta", videoId, total });
                while (fetched < limit) {
                  const params = new URLSearchParams({
                    key: apiKey,
                    part: "snippet,replies",
                    videoId,
                    maxResults: String(Math.min(100, limit - fetched)),
                    order: "relevance",
                    textFormat: "plainText",
                  });
                  if (pageToken) params.set("pageToken", pageToken);

                  const response = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?${params}`);
                  const data = await response.json() as { error?: { message?: string }; items?: YouTubeCommentThread[]; nextPageToken?: string; pageInfo?: { totalResults?: number } };
                  if (!response.ok) {
                    send({ type: "error", message: data.error?.message ?? `YouTube API failed with status ${response.status}` });
                    break;
                  }

                  total = Math.min(limit, Math.max(total, data.pageInfo?.totalResults ?? 0));
                  for (const item of data.items ?? []) {
                    const top = item.snippet?.topLevelComment?.snippet;
                    if (top?.textOriginal || top?.textDisplay) {
                      fetched += 1;
                      send({ type: "comment", text: cleanText(top.textOriginal ?? top.textDisplay ?? ""), createdAt: top.publishedAt, retrieved: fetched, total });
                    }
                    for (const reply of item.replies?.comments ?? []) {
                      if (fetched >= limit) break;
                      const snippet = reply.snippet;
                      if (snippet?.textOriginal || snippet?.textDisplay) {
                        fetched += 1;
                        send({ type: "comment", text: cleanText(snippet.textOriginal ?? snippet.textDisplay ?? ""), createdAt: snippet.publishedAt, retrieved: fetched, total });
                      }
                    }
                    if (fetched >= limit) break;
                  }

                  pageToken = data.nextPageToken ?? "";
                  send({ type: "progress", retrieved: fetched, total, hasMore: Boolean(pageToken) });
                  if (!pageToken || !data.items?.length) break;
                }
                send({ type: "done", retrieved: fetched, total });
              } catch (error) {
                send({ type: "error", message: error instanceof Error ? error.message : "Unable to fetch YouTube comments." });
              } finally {
                controller.close();
              }
            },
          });

          return new Response(stream, {
            headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders },
          });
        } catch {
          return jsonError("Invalid YouTube comments request.", 400);
        }
      },
    },
  },
});

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: corsHeaders });
}

function extractVideoId(raw: string) {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.replace(/^www\./, "");
    if (host === "youtu.be") return parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    if (!host.endsWith("youtube.com")) return "";
    if (parsed.pathname === "/watch") return parsed.searchParams.get("v") ?? "";
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (["shorts", "live", "embed"].includes(parts[0])) return parts[1] ?? "";
    return "";
  } catch {
    return "";
  }
}

function cleanText(text: string) {
  return text.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}