import type { APIRoute } from "astro";
import { db } from "../../../db";
import { users } from "../../../db/schema";
import { eq } from "drizzle-orm";
import { AUTH_COOKIE, authState } from "../../../lib/auth";
import { rateLimit } from "../../../lib/rate-limit";
import sharp from "sharp";

export const prerender = false;

/**
 * POST /api/account/avatar —— 修改「自己」的头像（所有登录账户；站点公开形象 avatar 仍属超管）。
 * 入参 { data: dataURL }（AvatarCropModal 裁切产物，≤2MB base64）；服务端统一整成
 * 256×256 WebP dataURL（~10KB 级）再落 users.avatar，避免原始大图灌库。
 */
const DATA_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/;
const MAX_RAW = 2 * 1024 * 1024; // 裁切产物 base64 上限

export const POST: APIRoute = async ({ cookies, request, clientAddress }) => {
  const rl = rateLimit("account-avatar:" + (clientAddress || "unknown"), 10, 60_000);
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "操作太频繁，请稍后再试" }), { status: 429, headers: { "Content-Type": "application/json" } });
  }
  const st = authState(cookies.get(AUTH_COOKIE)?.value);
  if (!st) {
    return new Response(JSON.stringify({ error: "请先登录" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }

  const body = (await request.json().catch(() => null)) as { data?: string } | null;
  const data = typeof body?.data === "string" ? body.data : "";
  if (!DATA_RE.test(data) || data.length > MAX_RAW) {
    return new Response(JSON.stringify({ error: "头像数据无效或过大" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  const base64Part = data.slice(data.indexOf(",") + 1);

  try {
    const raw = Buffer.from(base64Part, "base64");
    if (raw.length < 8) return new Response(JSON.stringify({ error: "头像数据无效" }), { status: 400, headers: { "Content-Type": "application/json" } });
    const webp = await sharp(raw)
      .resize(256, 256, { fit: "cover" })
      .webp({ quality: 82 })
      .toBuffer();
    const avatar = `data:image/webp;base64,${webp.toString("base64")}`;

    db.update(users)
      .set({ avatar, updatedAt: new Date().toISOString().slice(0, 19).replace("T", " ") })
      .where(eq(users.id, st.userId))
      .run();

    return new Response(JSON.stringify({ ok: true, avatar }), { headers: { "Content-Type": "application/json" } });
  } catch {
    return new Response(JSON.stringify({ error: "头像处理失败" }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
};
