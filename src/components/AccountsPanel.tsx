import { useCallback, useEffect, useState } from "react";

/**
 * 账户管理面板（仅超管）：列表 + 新建 + 双权限开关 + 重置密码 + 删除。
 * 权限语义：canNsfw = 能否访问 NSFW 区（还需个人设置里开 NSFW 开关）；canManage = 能否上传/编辑内容。
 * 重置密码会同时踢掉该账户的现有会话（token_version +1）。
 */

interface AccountRow {
  id: number;
  account: string;
  role: "admin" | "user";
  canNsfw: boolean;
  canManage: boolean;
  createdAt: string;
}

const cardClass = "bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-5 sm:p-6";
const inputClass =
  "w-full px-3 py-2 text-sm rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)]/40 focus:outline-none focus:border-[var(--color-accent)] transition-all";
const toggleClass =
  "relative inline-flex h-5.5 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors h-[22px]";

function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`${toggleClass} ${on ? "bg-[var(--color-accent)]" : "bg-[var(--color-border)]"} disabled:opacity-40`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${on ? "translate-x-[22px]" : "translate-x-[3px]"}`}
      />
    </button>
  );
}

export default function AccountsPanel() {
  const [list, setList] = useState<AccountRow[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // ── 新建表单 ──
  const [nf, setNf] = useState({ account: "", password: "", canNsfw: false, canManage: false });
  const [creating, setCreating] = useState(false);

  // ── 每行编辑态：新密码（空=不改） ──
  const [pwDraft, setPwDraft] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/accounts");
      if (!res.ok) throw 0;
      const data = await res.json();
      setList(data.list ?? []);
    } catch {
      setMsg({ ok: false, text: "账户列表加载失败，请刷新重试" });
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const create = useCallback(async () => {
    setCreating(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nf),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({ ok: true, text: `账户 ${nf.account} 已创建` });
        setNf({ account: "", password: "", canNsfw: false, canManage: false });
        await reload();
      } else {
        setMsg({ ok: false, text: data.error || "创建失败" });
      }
    } catch {
      setMsg({ ok: false, text: "创建失败，请稍后再试" });
    } finally {
      setCreating(false);
    }
  }, [nf, reload]);

  const patch = useCallback(
    async (id: number, body: Record<string, unknown>, okText: string) => {
      setBusyId(id);
      setMsg(null);
      try {
        const res = await fetch("/api/admin/accounts", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...body }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setMsg({ ok: true, text: data.kicked ? `${okText}，该账户现有会话已全部踢下线` : okText });
          await reload();
        } else {
          setMsg({ ok: false, text: data.error || "操作失败" });
        }
      } catch {
        setMsg({ ok: false, text: "操作失败，请稍后再试" });
      } finally {
        setBusyId(null);
      }
    },
    [reload]
  );

  const remove = useCallback(
    async (id: number) => {
      setBusyId(id);
      setMsg(null);
      try {
        const res = await fetch(`/api/admin/accounts?id=${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setMsg({ ok: true, text: "账户已删除" });
          setConfirmDelete(null);
          await reload();
        } else {
          setMsg({ ok: false, text: data.error || "删除失败" });
        }
      } catch {
        setMsg({ ok: false, text: "删除失败，请稍后再试" });
      } finally {
        setBusyId(null);
      }
    },
    [reload]
  );

  return (
    <div className="max-w-3xl space-y-5">
      {/* ── 新建账户 ── */}
      <div className={cardClass}>
        <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-[var(--color-text-subtle)] mb-4">新建账户</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-medium text-[var(--color-text-subtle)] block mb-1">账号（2~20 位，字母开头）</label>
            <input
              value={nf.account}
              maxLength={20}
              placeholder="如：xiaoming"
              onChange={(e) => setNf({ ...nf, account: e.target.value.toLowerCase() })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-[var(--color-text-subtle)] block mb-1">初始密码（6~64 位）</label>
            <input
              value={nf.password}
              maxLength={64}
              placeholder="登录密码"
              onChange={(e) => setNf({ ...nf, password: e.target.value })}
              className={inputClass}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
          <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] cursor-pointer">
            <Toggle on={nf.canNsfw} onChange={(v) => setNf({ ...nf, canNsfw: v })} />
            允许访问 NSFW 区
          </label>
          <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] cursor-pointer">
            <Toggle on={nf.canManage} onChange={(v) => setNf({ ...nf, canManage: v })} />
            允许上传/编辑内容
          </label>
          <button
            onClick={create}
            disabled={creating || !nf.account.trim() || !nf.password}
            className="ml-auto px-4 py-1.5 text-sm font-semibold rounded-lg bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] transition-colors disabled:opacity-50"
          >
            {creating ? "创建中…" : "创建账户"}
          </button>
        </div>
      </div>

      {msg && (
        <p className={`text-xs ${msg.ok ? "text-[var(--color-accent)] font-medium" : "text-red-500"}`}>{msg.text}</p>
      )}

      {/* ── 账户列表 ── */}
      <div className={cardClass}>
        <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-[var(--color-text-subtle)] mb-4">账户列表</p>
        {list === null ? (
          <p className="text-xs text-[var(--color-text-subtle)]">读取中…</p>
        ) : (
          <div className="space-y-3">
            {list.map((u) => (
              <div
                key={u.id}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3.5"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="text-sm font-bold text-[var(--color-text)]">{u.account}</span>
                  {u.role === "admin" ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--color-accent)] text-white">超级管理员</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--color-border)] text-[var(--color-text-subtle)]">
                      {u.createdAt?.slice(0, 10)} 创建
                    </span>
                  )}
                  <span className="flex-1" />
                  <button
                    onClick={() => {
                      const p = pwDraft[u.id] ?? "";
                      if (p) patch(u.id, { password: p }, "密码已重置").then(() => setPwDraft({ ...pwDraft, [u.id]: "" }));
                      else setMsg({ ok: false, text: "先在右侧输入新密码（6~64 位）再重置" });
                    }}
                    disabled={busyId === u.id || u.role === "admin"}
                    className="px-3 py-1 text-[11px] font-medium rounded-lg border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] disabled:opacity-40 transition-all"
                    title={u.role === "admin" ? "超管密码请在账户设置页修改" : "重置后该账户会被踢下线"}
                  >
                    重置密码
                  </button>
                  <input
                    value={pwDraft[u.id] ?? ""}
                    maxLength={64}
                    placeholder="新密码"
                    onChange={(e) => setPwDraft({ ...pwDraft, [u.id]: e.target.value })}
                    className="w-32 px-2 py-1 text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                  />
                </div>
                {u.role !== "admin" && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-6 gap-y-2">
                    <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] cursor-pointer">
                      <Toggle
                        on={u.canNsfw}
                        disabled={busyId === u.id}
                        onChange={(v) => patch(u.id, { canNsfw: v }, `已${v ? "允许" : "禁止"} ${u.account} 访问 NSFW 区`)}
                      />
                      可访问 NSFW 区
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] cursor-pointer">
                      <Toggle
                        on={u.canManage}
                        disabled={busyId === u.id}
                        onChange={(v) => patch(u.id, { canManage: v }, `已${v ? "允许" : "禁止"} ${u.account} 编辑内容`)}
                      />
                      可上传/编辑内容
                    </label>
                    <span className="flex-1" />
                    {confirmDelete === u.id ? (
                      <span className="flex items-center gap-2 text-[11px] text-red-500">
                        确认删除？
                        <button onClick={() => remove(u.id)} disabled={busyId === u.id} className="px-2 py-0.5 rounded-md bg-red-500 text-white text-[11px] font-medium disabled:opacity-50">
                          删除
                        </button>
                        <button onClick={() => setConfirmDelete(null)} className="px-2 py-0.5 rounded-md border border-[var(--color-border)] text-[var(--color-text-muted)] text-[11px]">
                          取消
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setConfirmDelete(u.id)}
                        disabled={busyId === u.id}
                        className="px-3 py-1 text-[11px] font-medium rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-40 transition-colors"
                      >
                        删除账户
                      </button>
                    )}
                  </div>
                )}
                {u.role === "admin" && (
                  <p className="mt-2 text-[11px] text-[var(--color-text-subtle)]">超管拥有全部权限，密码在「账户设置」页修改</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
