import type { APIRoute } from "astro";
import { db } from "../../../db";
import { users } from "../../../db/schema";
import { asc, eq, sql } from "drizzle-orm";
import { ACCOUNT_RE, ADMIN_ACCOUNT, AUTH_COOKIE, authState, hashPassword } from "../../../lib/auth";

export const prerender = false;

/**
 * 账户管理（仅超管 kavenyyds）：
 * GET                → 账户列表（不含哈希）
 * POST               → 新建账户 { account, password, canNsfw?, canManage? }
 * PATCH              → 更新 { id, canNsfw?, canManage?, password? }（改密码同时 token_version+1 踢会话）
 * DELETE ?id=        → 删除账户（禁止删超管与自己的登录账户）
 */

const forbidden = () =>
  new Response(JSON.stringify({ error: "仅超级管理员可操作" }), { status: 403, headers: { "Content-Type": "application/json" } });
const bad = (error: string) =>
  new Response(JSON.stringify({ error }), { status: 400, headers: { "Content-Type": "application/json" } });

const asBool = (v: unknown) => v === true || v === 1;
const validPassword = (p: unknown): p is string => typeof p === "string" && p.length >= 6 && p.length <= 64;

export const GET: APIRoute = async ({ cookies }) => {
  if (authState(cookies.get(AUTH_COOKIE)?.value)?.role !== "admin") return forbidden();
  const list = db
    .select({
      id: users.id,
      account: users.account,
      role: users.role,
      canNsfw: users.canNsfw,
      canManage: users.canManage,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(asc(users.id))
    .all();
  return new Response(JSON.stringify({ list }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  if (authState(cookies.get(AUTH_COOKIE)?.value)?.role !== "admin") return forbidden();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  const account = String(body?.account ?? "").trim().toLowerCase();
  if (!ACCOUNT_RE.test(account)) {
    return bad("账号需 2~20 位，小写字母开头，仅字母/数字/下划线/连字符");
  }
  if (!validPassword(body?.password)) {
    return bad("密码长度需在 6~64 位之间");
  }
  if (db.select({ c: sql<number>`count(*)` }).from(users).where(eq(users.account, account)).get()?.c) {
    return bad("该账号已存在");
  }

  db.insert(users)
    .values({
      account,
      passwordHash: hashPassword(body?.password as string),
      role: "user",
      canNsfw: asBool(body?.canNsfw),
      canManage: asBool(body?.canManage),
    })
    .run();
  return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "Content-Type": "application/json" } });
};

export const PATCH: APIRoute = async ({ cookies, request }) => {
  const st = authState(cookies.get(AUTH_COOKIE)?.value);
  if (st?.role !== "admin") return forbidden();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return bad("无效的账户");

  const row = db.select().from(users).where(eq(users.id, id)).get();
  if (!row) return bad("账户不存在");
  if (row.role === "admin") return bad("超管账户不可在此修改");

  const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date().toISOString().slice(0, 19).replace("T", " ") };
  let kick = false;
  if ("canNsfw" in (body ?? {})) patch.canNsfw = asBool(body?.canNsfw);
  if ("canManage" in (body ?? {})) patch.canManage = asBool(body?.canManage);
  if (body?.password !== undefined && body?.password !== null) {
    if (!validPassword(body?.password)) return bad("密码长度需在 6~64 位之间");
    patch.passwordHash = hashPassword(body?.password as string);
    kick = true; // 重置密码后旧会话全部失效
  }
  if (kick) patch.tokenVersion = sql`${users.tokenVersion} + 1` as unknown as number;

  db.update(users).set(patch).where(eq(users.id, id)).run();
  return new Response(JSON.stringify({ ok: true, kicked: kick }), { headers: { "Content-Type": "application/json" } });
};

export const DELETE: APIRoute = async ({ cookies, url }) => {
  const st = authState(cookies.get(AUTH_COOKIE)?.value);
  if (st?.role !== "admin") return forbidden();
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return bad("无效的账户");
  if (id === st.userId) return bad("不能删除自己的登录账户");
  const row = db.select().from(users).where(eq(users.id, id)).get();
  if (!row) return bad("账户不存在");
  if (row.role === "admin" || row.account === ADMIN_ACCOUNT) return bad("超管账户不可删除");

  db.delete(users).where(eq(users.id, id)).run();
  return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
};
