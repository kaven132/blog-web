import type { APIRoute } from "astro";
import { db } from "../../db";
import { builtinScores } from "../../db/schema";
import { and, asc, desc, eq, gt, lt, notInArray, sql } from "drizzle-orm";
import { AUTH_COOKIE, isAuthed } from "../../lib/auth";
import { rateLimit } from "../../lib/rate-limit";

export const prerender = false;

/**
 * 内置小游戏公共十佳榜（街机式）：所有访客可读可上榜。
 * GET  /api/builtin-score?game=<id> → { list:[{n,s,t}], authed, name }   公开读
 * POST /api/builtin-score { game, name, score } → { ok, rank }           公开写（IP 频控 6/分钟）
 * 方向：mines 为用时升序（越快越好），其余分数降序。每游戏只保留前十，插入后即修剪，
 * 同分先达成者靠前（score 同向、id 升序）。防刷：IP 频控 + 字段严格校验 + 榜单恒 ≤10 行。
 */

const GAMES: Record<string, { dir: "desc" | "asc"; max: number }> = {
  tetris: { dir: "desc", max: 10_000_000 },
  snake: { dir: "desc", max: 1_000_000 },
  "2048": { dir: "desc", max: 20_000_000 },
  pacman: { dir: "desc", max: 10_000_000 },
  mines: { dir: "asc", max: 359_999 }, // 用时秒，封顶 ~100 小时
};

const orderFor = (game: string) =>
  GAMES[game].dir === "asc" ? asc(builtinScores.score) : desc(builtinScores.score);

function cleanName(raw: unknown): string {
  // 按码点（Array.from）截断：slice 按 UTF-16 码元切会把 emoji/扩展字符拦腰切成乱码
  const chars = Array.from(String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim());
  return chars.slice(0, 12).join("") || "匿名";
}

const top10 = (game: string) =>
  db
    .select({ n: builtinScores.name, s: builtinScores.score, t: builtinScores.createdAt })
    .from(builtinScores)
    .where(eq(builtinScores.game, game))
    .orderBy(orderFor(game), asc(builtinScores.id))
    .limit(10)
    .all();

export const GET: APIRoute = async ({ cookies, url }) => {
  const game = (url.searchParams.get("game") || "").trim();
  if (!GAMES[game]) {
    return new Response(JSON.stringify({ error: "无效的游戏标识" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  let authed = false;
  try {
    authed = isAuthed(cookies.get(AUTH_COOKIE)?.value);
  } catch {
    authed = false;
  }
  return new Response(
    JSON.stringify({ list: top10(game), authed, name: authed ? "kavenyyds" : null }),
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
};

export const POST: APIRoute = async ({ cookies, request, clientAddress }) => {
  void cookies;
  const rl = rateLimit("builtin-score:" + (clientAddress || "unknown"), 6, 60_000);
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "上榜太频繁，请稍后再试" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rl.retryAfterSec) },
    });
  }
  const body = (await request.json().catch(() => null)) as { game?: string; name?: string; score?: number } | null;
  const game = String(body?.game ?? "");
  const conf = GAMES[game];
  if (!conf) {
    return new Response(JSON.stringify({ error: "无效的游戏标识" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  const score = body?.score;
  if (typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > conf.max) {
    return new Response(JSON.stringify({ error: "无效的成绩" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  const name = cleanName(body?.name);

  db.insert(builtinScores).values({ game, name, score }).run();

  // 名次 = 比我好的条数 + 1（升序榜取比我小的；同分先后由展示排序的 id 兜底）
  const cmp = conf.dir === "desc" ? gt(builtinScores.score, score) : lt(builtinScores.score, score);
  const better = db
    .select({ c: sql<number>`count(*)` })
    .from(builtinScores)
    .where(and(eq(builtinScores.game, game), cmp))
    .get();
  const rank = (better?.c ?? 0) + 1;

  // 修剪：只留前十（keep 恒 ≤10；同分先达成者优先，notInArray 空数组在 drizzle 会炸，恒非空但仍旧守）
  const keepIds = db
    .select({ id: builtinScores.id })
    .from(builtinScores)
    .where(eq(builtinScores.game, game))
    .orderBy(orderFor(game), asc(builtinScores.id))
    .limit(10)
    .all()
    .map((r) => r.id);
  if (keepIds.length > 0) {
    db.delete(builtinScores)
      .where(and(eq(builtinScores.game, game), notInArray(builtinScores.id, keepIds)))
      .run();
  }

  return new Response(JSON.stringify({ ok: true, rank: rank <= 10 ? rank : 0 }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
};
