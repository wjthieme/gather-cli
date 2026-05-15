/**
 * Cycles Gather custom status: random verb + noun (+ optional tag), then repeats
 * **DOT_PATTERN_CYCLES** times: each second append up to **DOT_STEPS** dots, reset
 * base between repeats; then a new line is chosen.
 */
import WebSocket from "ws";
import { ensureLoggedIn, type GatherCredentials } from "../utility/auth.js";
import { createGatherConnection, sendSetCustomStatus, sendClearStatus, validateAccountMatch } from "../utility/gather-ws.js";
import { debug } from "../utility/debug.js";

/** Custom status text cap (emoji is separate in Gather). */
const STATUS_TEXT_MAX_LEN = 40;
const DOT_STEPS = 4;
/** Leave room for `.` × DOT_STEPS after the base line. */
const STATUS_BASE_MAX_LEN = STATUS_TEXT_MAX_LEN - DOT_STEPS;

function truncateStatus(text: string, maxLen: number): string {
  const t = text.trim();
  const chars = Array.from(t);
  if (chars.length <= maxLen) return t;
  return chars.slice(0, maxLen).join("");
}

/** One picked per status cycle (base + dot ticks share it). */
const STATUS_EMOJIS = [
  "💻",
  "🐛",
  "🔥",
  "📦",
  "⚡",
  "🧠",
  "🤖",
  "🦆",
  "🔧",
  "🪄",
  "📊",
  "🧪",
  "🗂️",
  "🧩",
  "🪛",
  "⚙️",
  "🧑‍💻",
  "🫠",
  "😅",
  "🤝",
  "🎯",
  "🚀",
  "🪟",
  "📈",
  "🔮",
  "🧱",
  "🐙",
  "🦀",
  "☕",
  "🍕",
  "🎧",
  "📎",
  "🧯",
  "⏱️",
  "🌀",
  "✨",
  "🫡",
  "🤔",
  "👀",
  "🙏",
] as const;

const DOT_TICK_MS = 1000;
/** How many times to run base → `.` → `..` → `...` before picking a new line. */
const DOT_PATTERN_CYCLES = 5;
/** Chance a random **TAGS** suffix is appended (otherwise verb + noun only). */
const TAG_CHANCE = 0.25;

/** Single-word verbs (gerunds / dev verbs). */
const VERBS = [
  "Shipping",
  "Debugging",
  "Merging",
  "Rebasing",
  "Linting",
  "Deploying",
  "Caching",
  "Fetching",
  "Stashing",
  "Panicking",
  "Blaming",
  "Squinting",
  "Googling",
  "Awaiting",
  "Profiling",
  "Scaling",
  "Refactoring",
  "Containerizing",
  "Terraforming",
  "Rubberducking",
  "Hotfixing",
  "Reverting",
  "Cherrypicking",
  "Forcepushing",
  "Gaslighting",
  "Manifesting",
  "Estimating",
  "Delegating",
  "Procrastinating",
  "Multithreading",
  "Deadlocking",
  "Segfaulting",
  "LGTMing",
  "Zooming",
  "Slacking",
  "JIRAfying",
  "Notioning",
  "Yoloing",
  "Vibecoding",
  "Pairing",
  "Benchpressing",
  "Rubbernecking",
  "Whiteboarding",
  "Brainstorming",
  "Rubberstamping",
  "Rubberbanding",
  "Overthinking",
  "Underdocumenting",
  "Precommitting",
  "Postmorteming",
  "Stackoverflowing",
] as const;

/** Single-word nouns (dev / office lore). */
const NOUNS = [
  "prod",
  "webpack",
  "kubernetes",
  "yaml",
  "regex",
  "slack",
  "jira",
  "backlog",
  "cache",
  "docker",
  "npm",
  "bugs",
  "debt",
  "scope",
  "sprint",
  "branch",
  "staging",
  "legacy",
  "logs",
  "pods",
  "lambda",
  "gist",
  "terraform",
  "mainline",
  "monorepo",
  "standup",
  "calendar",
  "inbox",
  "pager",
  "incident",
  "retro",
  "OKRs",
  "types",
  "runtime",
  "heap",
  "mutex",
  "quorum",
  "shard",
  "replica",
  "pipeline",
  "artifact",
  "build",
  "flake",
  "blocker",
  "velocity",
  "tickets",
  "meetings",
  "mute",
  "camera",
  "wifi",
  "VPN",
  "DNS",
  "TLS",
  "JWT",
  "JSON",
  "SQL",
  "CPU",
  "RAM",
  "SSD",
  "S3",
] as const;

/** Optional suffixes (include leading space). */
const TAGS = [
  " tbh",
  " fr",
  " (tm)",
  " obv",
  " /s",
  " srsly",
  " allegedly",
  " probably",
  " sadly",
  " honestly",
  " in prod",
  " on main",
  " no cap",
  " for real",
  " (ISO)",
  " — lore",
  " (citation needed)",
  " (trust)",
  " (oops)",
  " (again)",
  " (still)",
] as const;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

function randomStatusLine(): string {
  const v = pick(VERBS);
  const n = pick(NOUNS);
  const tag = Math.random() < TAG_CHANCE ? pick(TAGS) : "";
  return truncateStatus(`${v} ${n}${tag}`, STATUS_BASE_MAX_LEN);
}

function randomStatusEmoji(): string {
  return STATUS_EMOJIS[Math.floor(Math.random() * STATUS_EMOJIS.length)]!;
}

function getSpaceUserIdFromState(creds: GatherCredentials): string | null {
  return creds.spaceUserId ?? null;
}

async function ensureCredentials(): Promise<GatherCredentials> {
  const creds = await ensureLoggedIn();
  if (!creds.spaceId || !creds.authUserId) {
    console.error("Missing spaceId or authUserId. Run: yarn start login");
    process.exit(1);
  }
  return creds;
}

export async function runStatus(): Promise<void> {
  const creds = await ensureCredentials();
  const spaceUserId = getSpaceUserIdFromState(creds);
  if (!spaceUserId) {
    console.error("Missing spaceUserId. Run: yarn start login (after setting/clearing status in the space).");
    process.exit(1);
  }

  const connection: { current: WebSocket | null } = { current: null };

  const ensureOpen = async (): Promise<WebSocket> => {
    if (!connection.current || connection.current.readyState !== WebSocket.OPEN) {
      debug("ws: connecting...");
      connection.current?.terminate();
      connection.current = await createGatherConnection(creds, () => {
        connection.current = null;
      });
    }
    return connection.current;
  };

  const cleanup = async () => {
    try {
      const w = connection.current;
      if (w?.readyState === WebSocket.OPEN && spaceUserId) {
        sendClearStatus(w, spaceUserId);
        await sleep(300);
      }
    } catch {
      /* ignore */
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", () => {
    void cleanup();
  });

  while (true) {
    try {
      await validateAccountMatch(creds);
      const socket = await ensureOpen();
      const base = randomStatusLine();
      const emoji = randomStatusEmoji();
      debug("status:", base, emoji);
      for (let cycle = 0; cycle < DOT_PATTERN_CYCLES; cycle++) {
        sendSetCustomStatus(socket, spaceUserId, base, emoji);
        for (let d = 1; d <= DOT_STEPS; d++) {
          await sleep(DOT_TICK_MS);
          const dotted = base + ".".repeat(d);
          sendSetCustomStatus(socket, spaceUserId, dotted, emoji);
        }
      }
    } catch (err) {
      console.warn("Status loop error:", err);
      connection.current?.terminate();
      connection.current = null;
      await sleep(2000);
    }
  }
}
