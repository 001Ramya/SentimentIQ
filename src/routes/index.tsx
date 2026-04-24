/* eslint-disable prettier/prettier */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

type Platform = "Instagram" | "YouTube" | "LinkedIn" | "Twitter/X";
type Sentiment = "good" | "average" | "worst";

type CommentRecord = {
  id: string;
  text: string;
  platform: Platform;
  sentiment: Sentiment;
  score: number;
  createdAt: string;
  source: string;
};

type YouTubeStreamEvent =
  | { type: "meta"; total: number }
  | { type: "comment"; text: string; createdAt?: string; retrieved: number; total: number }
  | { type: "progress"; retrieved: number; total: number; hasMore: boolean }
  | { type: "done"; retrieved: number; total: number }
  | { type: "error"; message: string };

type SentimentResult = { sentiment: Sentiment; score: number; model: "vader" | "ai-thanglish" };

const platforms: Platform[] = ["Instagram", "YouTube", "LinkedIn", "Twitter/X"];
const positiveWords = new Set(["love", "great", "excellent", "amazing", "best", "helpful", "fast", "clear", "awesome", "perfect", "happy", "recommend", "smooth", "good", "fantastic", "brilliant", "valuable", "strong", "easy", "win"]);
const negativeWords = new Set(["bad", "worst", "hate", "slow", "broken", "confusing", "poor", "angry", "awful", "terrible", "bug", "issue", "problem", "disappointed", "hard", "fail", "fake", "boring", "expensive", "weak"]);
const intensifiers = new Set(["very", "really", "super", "extremely", "too", "so"]);
const negators = new Set(["not", "never", "no", "without", "barely"]);
const thanglishSignals = ["da", "dei", "machan", "machi", "semma", "vera", "level", "mass", "mokka", "nalla", "romba", "super ah", "pudikala", "pidikala", "kashtam", "sari illa", "therila", "venam", "nanba", "thala", "anna", "bro", "pa", "nu"];

const commentSeeds = [
  "Love how clear this update is, the new workflow feels amazing.",
  "This is good but I still need more examples before I decide.",
  "Not bad overall, average experience and the video was useful.",
  "Worst support thread I have seen, the answer was confusing and slow.",
  "Great explanation, very helpful for teams comparing options.",
  "The post is okay, nothing special but the idea is clear.",
  "I hate the new pricing, it feels expensive and weak.",
  "Excellent launch, smooth onboarding and a fantastic result.",
  "Average content, the comments are mixed and I expected more.",
  "This feature is broken for me and I am disappointed.",
  "Really good demo, I would recommend it to my team.",
  "No clear value here, the message is boring and hard to follow.",
  "Helpful breakdown and the examples are strong.",
  "It works fine, not amazing, not terrible.",
  "Awful quality today, too many bugs in the experience.",
  "Perfect timing, this solves a real problem for creators.",
  "The idea is interesting but execution feels average.",
  "Super fast results and a brilliant dashboard layout.",
];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "SentimentIQ Analytics" },
      { name: "description", content: "Analyze social media comment sentiment from URLs and single comments with VADER-style scoring." },
      { property: "og:title", content: "SentimentIQ Analytics" },
      { property: "og:description", content: "Bulk social media comment sentiment dashboard for good, average, and worst comment percentages." },
    ],
  }),
  component: Index,
});

function scoreComment(text: string): SentimentResult {
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  let score = 0;
  words.forEach((word, index) => {
    let delta = positiveWords.has(word) ? 1 : negativeWords.has(word) ? -1 : 0;
    if (delta !== 0 && intensifiers.has(words[index - 1] ?? "")) delta *= 1.5;
    if (delta !== 0 && negators.has(words[index - 1] ?? "")) delta *= -0.85;
    score += delta;
  });
  const normalized = Math.max(-1, Math.min(1, score / Math.max(3, Math.sqrt(words.length) * 1.7)));
  const sentiment: Sentiment = normalized >= 0.18 ? "good" : normalized <= -0.18 ? "worst" : "average";
  return { score: Number(normalized.toFixed(2)), sentiment, model: "vader" };
}

function shouldUseAiSentiment(text: string) {
  const lower = text.toLowerCase();
  return thanglishSignals.some((signal) => lower.includes(signal)) || (/^[a-z0-9\s.,!?'-]+$/i.test(text) && scoreComment(text).score === 0 && text.trim().split(/\s+/).length > 3);
}

async function scoreCommentSmart(text: string): Promise<SentimentResult> {
  const vader = scoreComment(text);
  if (!shouldUseAiSentiment(text)) return vader;
  const response = await fetch("/api/analyze-sentiment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ comment: text }),
  });
  if (!response.ok) return vader;
  const ai = (await response.json()) as { sentiment?: Sentiment; score?: number };
  return { sentiment: ai.sentiment ?? vader.sentiment, score: typeof ai.score === "number" ? ai.score : vader.score, model: "ai-thanglish" };
}

function percent(part: number, total: number) {
  return total ? Math.round((part / total) * 100) : 0;
}

function inferPlatform(url: string): Platform {
  const lower = url.toLowerCase();
  if (lower.includes("youtube") || lower.includes("youtu.be")) return "YouTube";
  if (lower.includes("linkedin")) return "LinkedIn";
  if (lower.includes("twitter") || lower.includes("x.com")) return "Twitter/X";
  return "Instagram";
}

function createBulkComments(url: string) {
  const platform = inferPlatform(url);
  const offset = [...url].reduce((sum, char) => sum + char.charCodeAt(0), 0) % commentSeeds.length;
  return Array.from({ length: 18 }, (_, index) => {
    const text = commentSeeds[(index + offset) % commentSeeds.length];
    const result = scoreComment(text);
    return {
      id: crypto.randomUUID(),
      text,
      platform,
      sentiment: result.sentiment,
      score: result.score,
      createdAt: new Date(Date.now() - (18 - index) * 3600000).toISOString(),
      source: url,
    } satisfies CommentRecord;
  });
}

function Index() {
  const [isAuthed, setIsAuthed] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [platform, setPlatform] = useState<Platform>("Instagram");
  const [url, setUrl] = useState("");
  const [single, setSingle] = useState("");
  const [records, setRecords] = useState<CommentRecord[]>([]);
  const [filter, setFilter] = useState<Sentiment | "all">("all");
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [fetchStatus, setFetchStatus] = useState("Ready");
  const [fetchError, setFetchError] = useState("");
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("sentimentiq-records");
    const session = localStorage.getItem("sentimentiq-session");
    if (saved) setRecords(JSON.parse(saved) as CommentRecord[]);
    if (session) {
      setEmail(session);
      setIsAuthed(true);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    const move = (event: PointerEvent) => {
      document.body.style.setProperty("--mx", `${Math.round((event.clientX / window.innerWidth) * 100)}%`);
      document.body.style.setProperty("--my", `${Math.round((event.clientY / window.innerHeight) * 100)}%`);
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [dark]);

  useEffect(() => {
    localStorage.setItem("sentimentiq-records", JSON.stringify(records));
  }, [records]);

  const stats = useMemo(() => {
    const good = records.filter((r) => r.sentiment === "good").length;
    const average = records.filter((r) => r.sentiment === "average").length;
    const worst = records.filter((r) => r.sentiment === "worst").length;
    return { total: records.length, good, average, worst };
  }, [records]);

  const visible = filter === "all" ? records : records.filter((r) => r.sentiment === filter);
  const latestInsight = stats.total
    ? `${percent(stats.good, stats.total)}% good, ${percent(stats.average, stats.total)}% average, and ${percent(stats.worst, stats.total)}% worst across ${stats.total} comments.`
    : "AI insight will appear here after your first analysis.";

  function doLogin() {
    setLoginError("");
    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 6) {
      setLoginError("Enter a valid email and a password with at least 6 characters.");
      return;
    }
    localStorage.setItem("sentimentiq-session", email);
    setIsAuthed(true);
  }

  function signOut() {
    localStorage.removeItem("sentimentiq-session");
    setIsAuthed(false);
  }

  async function analyzeSingle() {
    if (!single.trim()) return;
    setLoading(true);
    setFetchStatus("Analyzing comment sentiment…");
    const commentText = single.trim();
    const result = await scoreCommentSmart(commentText);
    setRecords((prev) => [{ id: crypto.randomUUID(), text: commentText, platform, sentiment: result.sentiment, score: result.score, createdAt: new Date().toISOString(), source: result.model === "ai-thanglish" ? "Single comment · AI Thanglish" : "Single comment" }, ...prev]);
    setSingle("");
    setFetchStatus(result.model === "ai-thanglish" ? "AI analyzed Thanglish comment." : "Comment analyzed.");
    setLoading(false);
  }

  async function analyzeUrl() {
    if (!/^https?:\/\/.+\..+/.test(url.trim())) return;
    const sourceUrl = url.trim();
    const detectedPlatform = inferPlatform(sourceUrl);
    setPlatform(detectedPlatform);
    setFetchError("");
    if (detectedPlatform !== "YouTube") {
      setProgress(0);
      setFetchStatus(`${detectedPlatform} live comment fetching needs its own API credentials.`);
      return;
    }

    setLoading(true);
    setProgress(0);
    setFetchStatus("Connecting to YouTube API…");

    try {
      const response = await fetch("/api/youtube-comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sourceUrl, limit: 150 }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: "Unable to fetch YouTube comments." }));
        throw new Error(error.error ?? "Unable to fetch YouTube comments.");
      }
      if (!response.body) throw new Error("Streaming is not available in this browser.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let received = 0;

      const handleEvent = async (event: YouTubeStreamEvent) => {
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "meta") setFetchStatus("Retrieving comments from YouTube…");
        if (event.type === "comment") {
          const result = await scoreCommentSmart(event.text);
          const record: CommentRecord = { id: crypto.randomUUID(), text: event.text, platform: "YouTube", sentiment: result.sentiment, score: result.score, createdAt: event.createdAt ?? new Date().toISOString(), source: sourceUrl };
          received = event.retrieved;
          setRecords((prev) => [record, ...prev]);
          setProgress(Math.min(99, Math.round((event.retrieved / Math.max(event.total, 1)) * 100)));
          setFetchStatus(result.model === "ai-thanglish" ? `Retrieved ${event.retrieved} comments · AI analyzed Thanglish…` : `Retrieved and analyzed ${event.retrieved} comments…`);
        }
        if (event.type === "progress") setProgress(Math.min(99, Math.round((event.retrieved / Math.max(event.total, 1)) * 100)));
        if (event.type === "done") {
          setProgress(100);
          setFetchStatus(event.retrieved ? `Finished analyzing ${event.retrieved} YouTube comments.` : "No public comments were found for this video.");
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) if (line.trim()) await handleEvent(JSON.parse(line) as YouTubeStreamEvent);
        if (done) break;
      }
      if (buffer.trim()) await handleEvent(JSON.parse(buffer) as YouTubeStreamEvent);
      if (!received) setProgress(100);
    } catch (error) {
      setFetchError(error instanceof Error ? error.message : "Unable to fetch YouTube comments.");
      setFetchStatus("Fetch failed");
    } finally {
      setLoading(false);
    }
  }

  function exportCsv() {
    const header = "platform,sentiment,score,source,comment\n";
    const rows = records.map((r) => [r.platform, r.sentiment, r.score, r.source, r.text].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "sentimentiq-comments.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function copyGood() {
    void navigator.clipboard.writeText(records.filter((r) => r.sentiment === "good").map((r) => r.text).join("\n"));
  }

  if (!isAuthed) {
    return (
      <main className="app-shell flex items-center justify-center">
        <section className="glass-card animate-rise w-full max-w-md p-8">
          <div className="mb-8 flex items-center gap-3">
            <div className="brand-gradient flex size-11 items-center justify-center rounded-xl text-primary-foreground">◒</div>
            <div>
              <p className="font-semibold tracking-tight">SentimentIQ</p>
              <p className="text-sm text-muted-foreground">Bulk social media comment analysis</p>
            </div>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-1 text-sm text-muted-foreground">Sign in to analyze thousands of comments instantly</p>
          <div className="mt-7 space-y-4">
            <label className="block text-sm font-medium">Email address<input value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 h-11 w-full rounded-lg border bg-card px-3 text-card-foreground" placeholder="you@example.com" /></label>
            <label className="block text-sm font-medium">Password<input value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doLogin()} className="mt-2 h-11 w-full rounded-lg border bg-card px-3 text-card-foreground" type="password" placeholder="••••••••" /></label>
            {loginError && <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{loginError}</p>}
            <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" className="accent-primary" /> Remember me for 30 days</label>
            <button onClick={doLogin} className="btn-primary h-11 w-full rounded-lg font-semibold">Sign in</button>
            <p className="border-t pt-5 text-center text-sm text-muted-foreground">Don't have an account? <span className="font-medium text-primary">Create one</span></p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="brand-gradient animate-rise flex flex-wrap items-center gap-4 rounded-2xl p-4 text-primary-foreground shadow-soft">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary-foreground/20 text-xl">◒</div>
          <div className="mr-auto">
            <h1 className="text-xl font-semibold tracking-tight">SentimentIQ</h1>
            <p className="text-sm opacity-80">Bulk comment analysis · Instagram · YouTube · LinkedIn · Twitter/X</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-full border border-primary-foreground/40 bg-primary-foreground/20 text-sm font-semibold">{email.slice(0, 2).toUpperCase()}</div>
            <button onClick={signOut} className="rounded-lg border border-primary-foreground/35 px-3 py-2 text-sm">Sign out</button>
            <button onClick={() => setDark((v) => !v)} className="rounded-lg border border-primary-foreground/35 px-3 py-2" aria-label="Toggle theme">{dark ? "☀️" : "🌙"}</button>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Total analyzed" value={stats.total} sub="comments" />
          <Metric label="😊 Good" value={stats.good} sub={`${percent(stats.good, stats.total)}%`} tone="good" onClick={() => setFilter("good")} />
          <Metric label="😐 Average" value={stats.average} sub={`${percent(stats.average, stats.total)}%`} tone="average" onClick={() => setFilter("average")} />
          <Metric label="😡 Worst" value={stats.worst} sub={`${percent(stats.worst, stats.total)}%`} tone="worst" onClick={() => setFilter("worst")} />
        </section>

        <section className="grid gap-5 lg:grid-cols-2">
          <Panel className="lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">🔗 Bulk URL Analysis</h2><span className="rounded-full bg-brand-soft px-2 py-1 text-xs font-semibold text-primary">VADER + AI THANGLISH</span></div>
            <p className="mb-4 text-sm text-muted-foreground">Paste a post/video URL to run sentiment scoring over detected comments, including Thanglish text.</p>
            <PlatformTabs active={inferPlatform(url) || platform} onSelect={setPlatform} />
            <div className="flex flex-col gap-3 sm:flex-row">
              <input value={url} onChange={(e) => setUrl(e.target.value)} className="mono h-11 flex-1 rounded-lg border bg-card px-3 text-sm" placeholder="https://www.instagram.com/p/example" />
              <button onClick={analyzeUrl} disabled={loading} className="btn-primary h-11 rounded-lg px-6 font-semibold disabled:opacity-50">{loading ? "Fetching…" : "Analyze URL"}</button>
            </div>
            <div className="mt-4">
              <div className="mb-2 flex justify-between text-sm text-muted-foreground"><span>{fetchStatus}</span><span className="mono">{progress}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} /></div>
              {fetchError && <p className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{fetchError}</p>}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Pill tone="good" label={`${stats.good} Good`} /><Pill tone="average" label={`${stats.average} Average`} /><Pill tone="worst" label={`${stats.worst} Worst`} />
              <button onClick={exportCsv} className="btn-subtle rounded-lg px-3 py-2 text-sm">⬇ Export CSV</button>
              <button onClick={copyGood} className="btn-subtle rounded-lg px-3 py-2 text-sm">📋 Copy Good Comments</button>
            </div>
          </Panel>

          <Panel>
            <h2 className="mb-4 text-lg font-semibold">Single comment</h2>
            <PlatformTabs active={platform} onSelect={setPlatform} />
            <textarea value={single} onChange={(e) => setSingle(e.target.value)} className="min-h-28 w-full resize-none rounded-lg border bg-card p-3" placeholder="Paste English or Thanglish comment to analyze..." />
            <button onClick={analyzeSingle} disabled={loading} className="btn-primary mt-3 h-11 w-full rounded-lg font-semibold disabled:opacity-50">{loading ? "Analyzing…" : "Analyze comment"}</button>
          </Panel>

          <Panel>
            <h2 className="mb-4 text-lg font-semibold">Sentiment breakdown</h2>
            <Donut good={stats.good} average={stats.average} worst={stats.worst} />
          </Panel>

          <Panel>
            <h2 className="mb-4 text-lg font-semibold">Comment trends over time</h2>
            <Trend label="Good" count={stats.good} total={stats.total} tone="good" />
            <Trend label="Average" count={stats.average} total={stats.total} tone="average" />
            <Trend label="Worst" count={stats.worst} total={stats.total} tone="worst" />
          </Panel>

          <Panel>
            <h2 className="mb-4 text-lg font-semibold">AI Insight</h2>
            <p className="rounded-xl border bg-secondary p-4 text-sm leading-6 text-secondary-foreground">{latestInsight}</p>
          </Panel>

          <Panel className="lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Comment history</h2>
              <div className="flex flex-wrap gap-2">
                {(["all", "good", "average", "worst"] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1.5 text-sm ${filter === f ? "chip-active" : "chip"}`}>{f === "all" ? "All" : f}</button>)}
                <button onClick={() => setRecords([])} className="chip rounded-full px-3 py-1.5 text-sm">🗑 Clear</button>
              </div>
            </div>
            <div className="scroll-soft max-h-80 space-y-2 overflow-auto">
              {visible.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No comments analyzed yet. Paste a URL above or type a comment.</p> : visible.map((record) => <CommentRow key={record.id} record={record} />)}
            </div>
          </Panel>
        </section>
      </div>
    </main>
  );
}

function Metric({ label, value, sub, tone, onClick }: { label: string; value: number; sub: string; tone?: Sentiment; onClick?: () => void }) {
  return <button onClick={onClick} className={`glass-card metric-card p-4 text-left ${tone ? `sentiment-${tone}` : ""}`}><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-3xl font-semibold">{value}</p><p className="mono mt-1 text-xs opacity-70">{sub}</p></button>;
}
function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) { return <section className={`glass-card animate-rise p-5 ${className}`}>{children}</section>; }
function PlatformTabs({ active, onSelect }: { active: Platform; onSelect: (p: Platform) => void }) { return <div className="mb-3 flex flex-wrap gap-2">{platforms.map((p) => <button key={p} onClick={() => onSelect(p)} className={`rounded-full px-3 py-1.5 text-sm ${active === p ? "chip-active" : "chip"}`}>{p}</button>)}</div>; }
function Pill({ tone, label }: { tone: Sentiment; label: string }) { return <span className={`sentiment-${tone} rounded-full border px-4 py-2 text-sm font-semibold`}>{label}</span>; }
function Donut({ good, average, worst }: { good: number; average: number; worst: number }) {
  const total = good + average + worst;
  const g = percent(good, total), a = percent(average, total);
  return <div className="flex items-center justify-center gap-6"><div className="grid size-40 place-items-center rounded-full" style={{ background: `conic-gradient(var(--positive) 0 ${g}%, var(--neutral) ${g}% ${g + a}%, var(--negative) ${g + a}% 100%)` }}><div className="grid size-24 place-items-center rounded-full bg-card"><span className="text-2xl font-semibold">{total}</span></div></div><div className="space-y-3 text-sm text-muted-foreground"><Legend color="positive" label="Good" /><Legend color="neutral" label="Average" /><Legend color="negative" label="Worst" /></div></div>;
}
function Legend({ color, label }: { color: string; label: string }) { return <div className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: `var(--${color})` }} />{label}</div>; }
function Trend({ label, count, total, tone }: { label: string; count: number; total: number; tone: Sentiment }) { return <div className="mb-4 grid grid-cols-[80px_1fr_42px] items-center gap-3 text-sm"><span className="text-muted-foreground">{label}</span><div className="h-2 rounded-full bg-secondary"><div className={`h-full rounded-full bg-${tone === "good" ? "positive" : tone === "average" ? "neutral" : "negative"}`} style={{ width: `${percent(count, total)}%` }} /></div><span className="mono text-right text-muted-foreground">{count}</span></div>; }
function CommentRow({ record }: { record: CommentRecord }) { return <article className="flex gap-3 rounded-xl border bg-secondary/60 p-3"><span className={`sentiment-${record.sentiment} h-fit rounded-full border px-2 py-1 text-xs font-semibold`}>{record.sentiment}</span><div className="min-w-0 flex-1"><p className="text-sm leading-6">{record.text}</p><p className="mono mt-1 text-xs text-muted-foreground">{record.platform} · score {record.score} · {new Date(record.createdAt).toLocaleString()}</p></div></article>; }
