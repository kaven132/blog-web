import { useEffect, useRef, useState } from "react";
import { fetchBoard, submitScore, qualifies, lastName, saveName, type BoardEntry, type RecordDir } from "./records";

/**
 * 内置小游戏公共十佳榜（街机式）—— 结束遮罩里渲染榜单 + 上榜交互：
 * 登录用户（kavenyyds）自动上榜；匿名按当前榜预判能进前十才出名字输入框（记住上次名字）。
 * 挂载即读榜 + 自动提交，提交行在榜单里高亮；路由级细节见 /api/builtin-score。
 */

interface ScoreBoardProps {
  game: string;
  dir: RecordDir;
  value: number; // 本局成绩（0 = 无成绩，只展示榜单）
  label?: string; // 榜名（扫雷传「用时十佳」）
}

export default function ScoreBoard({ game, dir, value, label = "十佳榜" }: ScoreBoardProps) {
  const [list, setList] = useState<BoardEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [myRank, setMyRank] = useState(0);
  const [done, setDone] = useState(false); // 本局已提交完毕（rank 以 myRank 为准）
  const [needName, setNeedName] = useState(false);
  const [input, setInput] = useState("");
  const [notQualified, setNotQualified] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState("");
  const submittedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      let board;
      try {
        board = await fetchBoard(game);
      } catch {
        if (alive) setFailed(true);
        return;
      }
      if (!alive) return;
      setList(board.list);
      setAuthed(board.authed);
      if (value <= 0) return;
      // 登录用户自动上榜（ref 守卫防 dev 下双挂载重复提交）
      if (board.authed && board.name) {
        if (submittedRef.current) return;
        submittedRef.current = true;
        try {
          const rank = await submitScore(game, board.name, value);
          if (!alive) return;
          setMyRank(rank);
          setDone(true);
          setList((await fetchBoard(game)).list);
        } catch {
          if (alive) setErr("自动上榜失败");
        }
        return;
      }
      if (qualifies(value, board.list, dir)) {
        setNeedName(true);
        setInput(lastName());
      } else {
        setNotQualified(true);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doSubmit = async () => {
    const n = input.trim().slice(0, 12) || "匿名";
    setSubmitting(true);
    setErr("");
    try {
      const rank = await submitScore(game, n, value);
      saveName(n);
      setMyRank(rank);
      setDone(true);
      setNeedName(false);
      setAuthed(false);
      setList((await fetchBoard(game)).list);
    } catch {
      setErr("提交失败，请稍后再试");
    } finally {
      setSubmitting(false);
    }
  };

  if (failed) {
    return <p className="mt-2.5 text-center text-[11px] text-[var(--color-text-subtle)]">☁ {label}暂不可用</p>;
  }

  return (
    <div className="mt-2.5 w-full">
      <p className="text-center text-[10px] font-mono tracking-[0.18em] uppercase text-[var(--color-text-subtle)]">☁ {label}</p>

      {list === null ? (
        <p className="mt-1 text-center text-[11px] text-[var(--color-text-subtle)]">读取中…</p>
      ) : list.length === 0 ? (
        <p className="mt-1 text-center text-[11px] text-[var(--color-text-subtle)]">虚位以待 —— 打出成绩即可上榜</p>
      ) : (
        <ol className="mx-auto mt-1 max-w-[240px] max-h-[152px] overflow-y-auto">
          {list.map((e, i) => (
            <li
              key={`${e.t}-${i}`}
              className={`flex items-center justify-between gap-2 px-2.5 py-[2px] rounded ${
                myRank === i + 1
                  ? "bg-[var(--color-accent)]/10 font-semibold text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)]"
              }`}
            >
              <span className="truncate">
                {i + 1}. {e.n}
              </span>
              <span className="tabular-nums flex-shrink-0">{e.s.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}

      {/* 本局结果 / 上榜交互 */}
      {value <= 0 ? (
        <p className="mt-1 text-center text-[11px] text-[var(--color-text-subtle)]">本局无成绩，不入榜</p>
      ) : done ? (
        myRank > 0 ? (
          <p className="mt-1 text-center text-[11px] font-semibold text-[var(--color-accent)]">
            本局 第 {myRank} 名{authed ? "" : " · 已上榜"}
          </p>
        ) : (
          <p className="mt-1 text-center text-[11px] text-[var(--color-text-subtle)]">本局未进前十</p>
        )
      ) : needName ? (
        <div className="mx-auto mt-1.5 flex max-w-[240px] gap-1.5">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={12}
            placeholder="留下你的名字（≤12 字）"
            onKeyDown={(e) => {
              if (e.key === "Enter") doSubmit();
            }}
            className="min-w-0 flex-1 px-2.5 py-1 text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)] focus:border-[var(--color-accent)]/50 outline-none"
          />
          <button
            type="button"
            onClick={doSubmit}
            disabled={submitting || !input.trim()}
            className="px-3 py-1 text-xs font-medium rounded-lg bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50 transition-colors flex-shrink-0"
          >
            {submitting ? "提交中…" : "上榜"}
          </button>
        </div>
      ) : notQualified ? (
        <p className="mt-1 text-center text-[11px] text-[var(--color-text-subtle)]">本局未进前十</p>
      ) : submitting ? (
        <p className="mt-1 text-center text-[11px] text-[var(--color-text-subtle)]">提交中…</p>
      ) : null}

      {err && <p className="mt-1 text-center text-[11px] text-[var(--color-accent)]">{err}</p>}
    </div>
  );
}
