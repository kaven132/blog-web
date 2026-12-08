import type { APIRoute } from "astro";
import { db } from "../../db";
import { gameSaves } from "../../db/schema";
import { eq } from "drizzle-orm";
import { AUTH_COOKIE, isAuthed } from "../../lib/auth";

export const prerender = false;

/**
 * 网页游戏云端存档接口。
 * GET  /api/game-save?game=<id>          → { data: base64|null, size, updatedAt }
 * POST /api/game-save { game, data }     → 覆盖保存
 * 仅登录用户（单管理员体系，user_id 恒为 1）。数据上限 200KB base64 防滥用。
 * 两种载荷：
 * - 常规键（Flash .sol）：base64 字节，粗校验 \x00\xbf 头 + TCSO 魔数
 * - builtin-* 键（内置小游戏十佳榜）：base64(JSON)，[{s:number, t:number}] ≤10 条
 */

const GAME_ID = /^[a-z0-9_-]{1,40}$/i;
const BUILTIN_ID = /^builtin-[a-z0-9_-]{1,34}$/i;
const MAX_B64_LEN = 200_000;
const B64 = /^[A-Za-z0-9+/=\r\n]+$/;

/** builtin-* 战绩榜载荷结构校验：[{s, t}]，均为有限数字，至多 10 条 */
function isRecordList(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.length <= 10 &&
    v.every((e) => {
      if (typeof e !== "object" || e === null) return false;
      const o = e as Record<string, unknown>;
      return Number.isFinite(o.s) && Number.isFinite(o.t);
    })
  );
}
/** 单管理员：credentials 恒一行（id=1），isAuthed 通过即为本人 */
const USER_ID = 1;

export const GET: APIRoute = async ({ cookies, url }) => {
  if (!isAuthed(cookies.get(AUTH_COOKIE)?.value)) {
    return new Response(JSON.stringify({ error: "请先登录" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }
  const game = (url.searchParams.get("game") || "").trim();
  if (!GAME_ID.test(game)) {
    return new Response(JSON.stringify({ error: "无效的游戏标识" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  const row = db.select().from(gameSaves).where(eq(gameSaves.game, game)).get();
  return new Response(
    JSON.stringify({ data: row?.data ?? null, size: row?.size ?? 0, updatedAt: row?.updatedAt ?? null }),
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
};

export const POST: APIRoute = async ({ cookies, request }) => {
  if (!isAuthed(cookies.get(AUTH_COOKIE)?.value)) {
    return new Response(JSON.stringify({ error: "请先登录" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }
  const body = (await request.json().catch(() => null)) as { game?: string; data?: string } | null;
  const game = (body?.game || "").trim();
  const data = typeof body?.data === "string" ? body.data : "";
  if (!GAME_ID.test(game) || !data || data.length > MAX_B64_LEN || !B64.test(data)) {
    return new Response(JSON.stringify({ error: "无效的存档数据" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  // 载荷校验分两路：builtin-* 战绩榜验 JSON 结构，其余键按 Flash .sol 粗校验魔数
  if (BUILTIN_ID.test(game)) {
    let list: unknown;
    try {
      list = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
    } catch {
      return new Response(JSON.stringify({ error: "战绩数据解码失败" }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
    if (!isRecordList(list)) {
      return new Response(JSON.stringify({ error: "无效的战绩数据" }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
  } else {
    // 粗校验 sol 头：Ruffle/Flash 的 .sol 都是 \x00\xbf 开头 + TCSO 魔数（放宽到前 16 字节内找 TCSO）
    let head = "";
    try {
      head = Buffer.from(data, "base64").subarray(0, 16).toString("latin1");
    } catch {
      return new Response(JSON.stringify({ error: "存档解码失败" }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
    if (!head.includes("TCSO")) {
      return new Response(JSON.stringify({ error: "不是有效的 .sol 存档" }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
  }

  const size = Math.floor((data.length * 3) / 4);
  db.insert(gameSaves)
    .values({ userId: USER_ID, game, data, size })
    .onConflictDoUpdate({
      target: [gameSaves.userId, gameSaves.game],
      set: { data, size, updatedAt: new Date().toISOString().slice(0, 19).replace("T", " ") },
    })
    .run();

  return new Response(JSON.stringify({ ok: true, size }), { headers: { "Content-Type": "application/json" } });
};
