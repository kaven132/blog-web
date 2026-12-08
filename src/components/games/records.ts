/**
 * 内置小游戏「十佳榜」—— 每局结束把成绩上报云端（复用 /api/game-save，键名 builtin-<游戏id>，
 * data 为 JSON base64），每人每游戏只保留前十名，入榜即挤掉原第十。
 * 未登录 / 离线时回落 localStorage 本地榜（同样的前十规则），联网后下局上报时云端与本地
 * 缓存按 (s,t) 去重合并，离线期的成绩随之补同步——不会丢。
 * 方向两类：分数类降序（tetris/snake/2048/pacman），扫雷用时升序（仅胜利上榜，mines）。
 * 调用方：结束时 submitRecord(...).then(setRecord)，遮罩里按返回值显示名次。
 */

export interface RecordEntry {
  s: number; // 成绩（分数类为分数；mines 为用时秒）
  t: number; // 结束时间戳 ms（同分时先达成者靠前）
}
export type RecordDir = "desc" | "asc";
export interface RecordResult {
  rank: number; // 1-based；0 = 未进前十
  cloud: boolean; // true = 已同步云端（登录且上报成功）；false = 本地榜口径
}

const sortList = (list: RecordEntry[], dir: RecordDir): RecordEntry[] =>
  list.sort((a, b) => (dir === "desc" ? b.s - a.s || a.t - b.t : a.s - b.s || a.t - b.t));

const b64encode = (s: string) => btoa(unescape(encodeURIComponent(s)));
const b64decode = (s: string) => decodeURIComponent(escape(atob(s)));

function parseList(raw: string): RecordEntry[] {
  try {
    const arr: unknown = JSON.parse(b64decode(raw));
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((e): e is { s: number; t: number } => {
        if (typeof e !== "object" || e === null) return false;
        const o = e as Record<string, unknown>;
        return Number.isFinite(o.s) && Number.isFinite(o.t);
      })
      .map((e) => ({ s: e.s, t: e.t }));
  } catch {
    return [];
  }
}

const localKey = (game: string) => `builtin-records-${game}`;
const readLocal = (game: string): RecordEntry[] => {
  try {
    const raw = localStorage.getItem(localKey(game));
    return raw ? parseList(raw) : [];
  } catch {
    return [];
  }
};
const writeLocal = (game: string, list: RecordEntry[]) => {
  try {
    localStorage.setItem(localKey(game), JSON.stringify(list));
  } catch {
    /* 隐私模式等拿不到就算了 */
  }
};

/** 结束一局时上报：返回本次名次（榜 = 云端(或本地) ∪ 新成绩，排序后前十） */
export async function submitRecord(game: string, dir: RecordDir, value: number): Promise<RecordResult> {
  let cloud = false;
  let list: RecordEntry[] = [];
  try {
    const r = await fetch(`/api/game-save?game=builtin-${game}`, { headers: { Accept: "application/json" } });
    if (r.ok) {
      const j = (await r.json()) as { data?: string | null };
      const remote = j?.data ? parseList(j.data) : [];
      // 与本地缓存合并（键 s:t 去重）——捞回离线期只落了本地的成绩
      const byKey = new Map<string, RecordEntry>();
      for (const e of [...remote, ...readLocal(game)]) byKey.set(`${e.s}:${e.t}`, e);
      list = sortList([...byKey.values()], dir);
      cloud = true;
    }
  } catch {
    /* 离线/未登录 → 本地榜 */
  }
  if (!cloud) list = sortList(readLocal(game), dir);

  const entry: RecordEntry = { s: value, t: Date.now() };
  const merged = sortList([...list, entry], dir);
  const idx = merged.indexOf(entry);
  const top = merged.slice(0, 10);
  const rank = idx >= 0 && idx < 10 ? idx + 1 : 0;

  writeLocal(game, top);
  if (cloud) {
    try {
      const r = await fetch("/api/game-save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game: `builtin-${game}`, data: b64encode(JSON.stringify(top)) }),
      });
      if (!r.ok) cloud = false; // 推送失败按本地榜口径显示（成绩仍在本地缓存，下局上报自愈）
    } catch {
      cloud = false;
    }
  }
  return { rank, cloud };
}
