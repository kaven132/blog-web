import type { APIRoute } from "astro";
import { AUTH_COOKIE, authState } from "../../../lib/auth";

/** 当前登录态：登录时附带账号与权限（导航栏/账户页展示，客户端据此分流功能入口） */
export const GET: APIRoute = async ({ cookies }) => {
  const st = authState(cookies.get(AUTH_COOKIE)?.value);
  return new Response(
    JSON.stringify(
      st
        ? { loggedIn: true, account: st.account, role: st.role, canNsfw: st.canNsfw, canManage: st.canManage }
        : { loggedIn: false },
    ),
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
};
