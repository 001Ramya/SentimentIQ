import { createFileRoute } from "@tanstack/react-router";

type Sentiment = "good" | "average" | "worst";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, Accept, Origin",
  "Access-Control-Max-Age": "86400",
};

export const Route = createFileRoute("/api/analyze-sentiment")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      POST: async ({ request }) => {
        try {
          const apiKey = process.env.LOVABLE_API_KEY;
          if (!apiKey) return jsonError("AI sentiment model is not configured.", 500);

          const body = (await request.json()) as { comment?: unknown };
          const comment = typeof body.comment === "string" ? body.comment.trim().slice(0, 800) : "";
          if (!comment) return jsonError("Comment is required.", 400);

          const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "google/gemini-3-flash-preview",
              messages: [
                {
                  role: "system",
                  content: "Classify social media comment sentiment, including Thanglish/Tanglish Tamil written in English letters. Return only JSON with sentiment as good, average, or worst, and score from -1 to 1.",
                },
                { role: "user", content: comment },
              ],
              response_format: { type: "json_object" },
            }),
          });

          if (!response.ok) return jsonError("AI sentiment analysis failed.", response.status);
          const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const parsed = parseAiJson(data.choices?.[0]?.message?.content ?? "");
          return Response.json(parsed, { headers: corsHeaders });
        } catch {
          return jsonError("Unable to analyze sentiment with AI.", 500);
        }
      },
    },
  },
});

function parseAiJson(content: string): { sentiment: Sentiment; score: number } {
  try {
    const raw = JSON.parse(content.replace(/^```json\s*/i, "").replace(/```$/i, "")) as { sentiment?: string; score?: number };
    const sentiment: Sentiment = raw.sentiment === "good" || raw.sentiment === "worst" ? raw.sentiment : "average";
    const score = Math.max(-1, Math.min(1, typeof raw.score === "number" ? raw.score : sentiment === "good" ? 0.45 : sentiment === "worst" ? -0.45 : 0));
    return { sentiment, score: Number(score.toFixed(2)) };
  } catch {
    return { sentiment: "average", score: 0 };
  }
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: corsHeaders });
}