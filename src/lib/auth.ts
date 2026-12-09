import { createHmac, timingSafeEqual, scryptSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { db } from "../db";
import { users } from "../db/schema";
import { eq, sql } from "drizzle-orm";

// astro preview 与生产 node 入口都不会把 .env 注入 process.env，这里显式加载一次
// （仅补齐 process.env 里缺失的键，外部注入的环境变量优先；.env 已被 .gitignore 排除）
try {
  for (const line of readFileSync(".env", "utf-8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {
  /* 无 .env 文件时使用外部注入的环境变量 */
}

export const AUTH_COOKIE = "auth";

/** NSFW 开关（TopNav 显示设置下拉切换）：cookie 存在且为 1；可见还要求账户有 canNsfw 权限 */
export const NSFW_COOKIE = "nsfw";

/** 账号名规则：2~20 位小写字母/数字/下划线/连字符，字母开头 */
export const ACCOUNT_RE = /^[a-z][a-z0-9_-]{1,19}$/;

export interface AuthState {
  userId: number;
  account: string;
  role: "admin" | "user";
  canNsfw: boolean;
  canManage: boolean;
  avatar: string;
}

/**
 * 账号密码与签名密钥：ADMIN_PASSWORD / AUTH_SECRET 必须由 .env 或部署环境变量提供。
 * ADMIN_ACCOUNT（缺省 kavenyyds）是唯一超管：users 表建表时播种，role='admin'。
 * 旧版在源码里内置默认密码回退——仓库公开，等于把备用钥匙贴在大门上；现在缺配置直接拒绝启动（fail-fast）。
 */
export const ADMIN_ACCOUNT = (process.env.ADMIN_ACCOUNT || "kavenyyds").toLowerCase();
const ADMIN_PASSWORD_ENV = process.env.ADMIN_PASSWORD;
const AUTH_SECRET_ENV = process.env.AUTH_SECRET;
if (!ADMIN_PASSWORD_ENV || !AUTH_SECRET_ENV) {
  throw new Error(
    "[auth] 缺少 ADMIN_PASSWORD / AUTH_SECRET 配置：请在项目根 .env 或部署环境变量中提供后再启动。",
  );
}
export const ADMIN_PASSWORD = ADMIN_PASSWORD_ENV;

/** 签名密钥：AUTH_SECRET 必填（独立于密码） */
const SECRET = AUTH_SECRET_ENV;

/**
 * 会话版本号：参与令牌 HMAC 输入。确定性令牌无过期——版本号是全局吊销手段
 * （怀疑泄漏时 +1 重启即踢全员）；单账号吊销用 users.token_version（重置密码/踢下线时 +1）。
 */
const SESSION_VERSION = process.env.SESSION_VERSION || "1";

/** 超管播种：users 表为空时补建 kavenyyds（首次启动 / 老库迁移兜底，已存在则跳过） */
function ensureAdminSeeded(): void {
  try {
    const row = db.select({ c: sql<number>`count(*)` }).from(users).get();
    if ((row?.c ?? 0) > 0) return;
    db.insert(users)
      .values({
        account: ADMIN_ACCOUNT,
        passwordHash: hashPassword(ADMIN_PASSWORD),
        role: "admin",
        canNsfw: true,
        canManage: true,
      })
      .run();
    console.log(`[auth] users 表为空，已播种超管 ${ADMIN_ACCOUNT}`);
  } catch (err) {
    console.error("[auth] 播种超管失败（users 表未建？）:", err instanceof Error ? err.message : err);
  }
}

function accountToken(account: string, tokenVersion: number): string {
  const sig = createHmac("sha256", SECRET)
    .update(`auth-v2:${SESSION_VERSION}:${account}:${tokenVersion}`)
    .digest("hex");
  // 自描述令牌：签名.账号 —— 校验按账号查行重算，O(1) 且能解出身份
  return `${sig}.${account}`;
}

/** 恒定时间比较，长度不一致直接 false（timingSafeEqual 遇到不等长会抛异常） */
function equalHex(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

const getUserByAccount = (account: string) =>
  db.select().from(users).where(eq(users.account, account)).get();

/** 登录用：按账号取账户行（含 tokenVersion 供签发令牌） */
export function getUserForLogin(account: string) {
  return getUserByAccount(account.toLowerCase()) ?? null;
}

/** 校验令牌并解出当前账户身份；无效/被踢（token_version 变更）/非登录态一律 null */
export function authState(token: string | undefined): AuthState | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const sig = token.slice(0, dot);
  const account = token.slice(dot + 1);
  if (!/^[a-z][a-z0-9_-]{1,19}$/.test(account)) return null;
  const row = getUserByAccount(account);
  if (!row) return null;
  const expected = createHmac("sha256", SECRET)
    .update(`auth-v2:${SESSION_VERSION}:${account}:${row.tokenVersion}`)
    .digest("hex");
  if (!equalHex(sig, expected)) return null;
  return {
    userId: row.id,
    account: row.account,
    role: row.role as "admin" | "user",
    canNsfw: row.role === "admin" || Boolean(row.canNsfw),
    canManage: row.role === "admin" || Boolean(row.canManage),
    avatar: row.avatar ?? "",
  };
}

/** 兼容旧调用形态：只判登录与否 */
export function isAuthed(token: string | undefined): boolean {
  return authState(token) !== null;
}

/** 内容管理权限（上传/编辑文章、相册、视频、资讯）：超管恒真 */
export function canManage(token: string | undefined): boolean {
  return Boolean(authState(token)?.canManage);
}

/** 超管（唯一 kavenyyds）：账户管理、站点形象等最高权限 */
export function isAdmin(token: string | undefined): boolean {
  return authState(token)?.role === "admin";
}

/**
 * NSFW 可见性（相册/视频隐私项、Flash/RPG 游戏区）：
 * 账户有 canNsfw 权限（超管恒有）且设置里开关打开。匿名 / 无权限账户一律不可见。
 */
export function nsfwOpen(cookies: { get(name: string): { value: string | undefined } | undefined }): boolean {
  const st = authState(cookies.get(AUTH_COOKIE)?.value);
  return Boolean(st?.canNsfw) && cookies.get(NSFW_COOKIE)?.value === "1";
}

// ── 密码（每账户独立 scrypt 凭证；「账户设置」页改自己的，「账户管理」页超管改任意） ──

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyHash(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = scryptSync(password, salt, 64);
  const orig = Buffer.from(hash, "hex");
  return orig.length === test.length && timingSafeEqual(orig, test);
}

// 未知账号也走一次哑哈希比对，抹平「账号不存在」与「密码错误」的响应时序差
const DUMMY_HASH = hashPassword("__dummy__");

/**
 * 按账号校验密码。只认 users 表内 scrypt 凭证；未知账号用哑哈希走同样路径后拒绝。
 */
export function verifyPassword(account: string, password: string): boolean {
  try {
    const row = getUserByAccount(account.toLowerCase());
    const stored = row?.passwordHash ?? DUMMY_HASH;
    const ok = verifyHash(password, stored);
    return Boolean(row) && ok;
  } catch {
    return false;
  }
}

/** 落库指定账号的新密码（调用方自行完成权限校验） */
export function savePassword(account: string, password: string): void {
  db.update(users)
    .set({ passwordHash: hashPassword(password), updatedAt: new Date().toISOString().slice(0, 19).replace("T", " ") })
    .where(eq(users.account, account))
    .run();
}

/** 登录成功后要种下的 Cookie 值（自描述 v2 令牌） */
export function makeAuthToken(account: string, tokenVersion: number): string {
  return accountToken(account.toLowerCase(), tokenVersion);
}

// 模块加载时兜底播种（users 表空才写；表未建时仅打日志不炸启动）
ensureAdminSeeded();
