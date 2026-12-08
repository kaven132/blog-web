/**
 * 内置小游戏公共十佳榜（街机式）客户端助手 —— 配合 /api/builtin-score 使用。
 * 榜单全局共享：所有访客可读；上榜时匿名填名字（记住上次名字），登录则用 kavenyyds 自动上榜。
 * 扫雷用时升序且仅胜利局上榜，其余分数降序。UI 渲染在 ScoreBoard.tsx。
 */

export interface BoardEntry {
  n: string; // 名字（≤12 字）
  s: number; // 成绩（mines 为用时秒）
  t: string; // 入榜时间（"YYYY-MM-DD HH:MM:SS"）
}
export type RecordDir = "desc" | "asc";

export interface BoardState {
  list: BoardEntry[];
  authed: boolean;
  name: string | null;
}

/** 读上一次用过的名字（匿名上榜输入框预填） */
export function lastName(): string {
  try {
    return localStorage.getItem("builtin-name") || "";
  } catch {
    return "";
  }
}
export function saveName(name: string) {
  try {
    localStorage.setItem("builtin-name", name);
  } catch {
    /* ignore */
  }
}

export async function fetchBoard(game: string): Promise<BoardState> {
  const r = await fetch(`/api/builtin-score?game=${encodeURIComponent(game)}`, {
    headers: { Accept: "application/json" },
  });
  if (!r.ok) throw new Error("board-unavailable");
  const j = (await r.json()) as { list?: BoardEntry[]; authed?: boolean; name?: string | null };
  return { list: Array.isArray(j.list) ? j.list : [], authed: Boolean(j.authed), name: j.name ?? null };
}

/** 上榜（提交后服务端修剪到前十）；rank = 1-based，0 = 未进前十 */
export async function submitScore(game: string, name: string, score: number): Promise<number> {
  const r = await fetch("/api/builtin-score", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game, name, score }),
  });
  if (!r.ok) throw new Error("submit-failed");
  const j = (await r.json()) as { rank?: number };
  return j.rank ?? 0;
}

/** 客户端预判：本局成绩按当前榜单能否进前十（提交与否以此决定是否给匿名出输入框） */
export function qualifies(value: number, list: BoardEntry[], dir: RecordDir): boolean {
  if (dir === "asc") {
    const worst = list.length < 10 ? Infinity : Math.max(...list.map((e) => e.s));
    return value < worst;
  }
  const worst = list.length < 10 ? -Infinity : Math.min(...list.map((e) => e.s));
  return value > worst;
}
