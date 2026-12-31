import { useState, useCallback, useEffect, useRef } from "react";

interface SearchBarProps {
  placeholder?: string;
  /** 预填关键词（搜索结果页回显当前搜索词） */
  defaultValue?: string;
  /** 提交目标路径（参数名统一为 search），默认文章页 */
  action?: string;
  /** 即时模式：本页结果容器 id —— 输入防抖后 fetch 整页并仅替换该容器，不再整页刷新；
   *  不传则保持旧行为（回车跳转到 action 页）。 */
  targetId?: string;
}

export default function SearchBar({ placeholder = "搜索文章...", defaultValue = "", action = "/posts", targetId }: SearchBarProps) {
  const [query, setQuery] = useState(defaultValue);
  const [focused, setFocused] = useState(false);
  const ctrlRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const seqRef = useRef(0);
  const cacheRef = useRef<Map<string, string>>(new Map());

  // 即时搜索核心：防抖 250ms → fetch 整页 → DOMParser 抽出容器 → 原地替换 → replaceState。
  // 保留当前页其它参数（视图/分类筛选），仅增删 search，并清掉分页；AbortController + 序号双重防竞态。
  const runFetch = useCallback(
    async (q: string) => {
      const targetIdStr = targetId;
      const target = targetIdStr ? document.getElementById(targetIdStr) : null;
      if (!target) return;
      const u = new URL(location.href);
      u.searchParams.delete("page"); // 搜索词变化回到第一页
      if (q) u.searchParams.set("search", q);
      else u.searchParams.delete("search");
      const url = u.pathname + u.search;
      if (ctrlRef.current) ctrlRef.current.abort();
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      const my = ++seqRef.current;
      target.style.opacity = "0.55";
      try {
        let html = cacheRef.current.get(url);
        if (html === undefined) {
          const res = await fetch(url, { signal: ctrl.signal });
          if (!res.ok || my !== seqRef.current) return;
          html = await res.text();
          if (cacheRef.current.size >= 40) cacheRef.current.clear();
          cacheRef.current.set(url, html);
        }
        if (my !== seqRef.current) return;
        const doc = new DOMParser().parseFromString(html, "text/html");
        const fresh = doc.getElementById(targetIdStr!);
        const cur = document.getElementById(targetIdStr!);
        if (fresh && cur) {
          document.dispatchEvent(new CustomEvent("instant:before-swap")); // 让页面脚本收尾（如停掉悬浮预览）
          cur.replaceWith(fresh);
          history.replaceState(null, "", url);
          document.dispatchEvent(new CustomEvent("instant:swap")); // 让页面脚本重绑新元素
        }
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") console.warn("[instant-search]", e);
      } finally {
        if (my === seqRef.current) {
          const t = document.getElementById(targetIdStr!);
          if (t) t.style.opacity = "";
        }
      }
    },
    [targetId]
  );

  const search = useCallback(
    (q: string, immediate = false) => {
      if (!targetId) {
        // 无容器（首页/侧栏入口）：保持跳转语义
        if (q.trim()) window.location.href = `${action}?search=${encodeURIComponent(q.trim())}`;
        return;
      }
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (immediate) runFetch(q.trim());
      else timerRef.current = window.setTimeout(() => runFetch(q.trim()), 250);
    },
    [targetId, action, runFetch]
  );

  // 卸载时清定时器 + 取消在途请求
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      ctrlRef.current?.abort();
    },
    []
  );

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      search(query, true); // 回车立即执行（跳过防抖等待）
    },
    [search, query]
  );

  return (
    <form onSubmit={handleSubmit} className="relative w-full max-w-xl">
      {/* Search icon */}
      <svg
        className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors duration-300 ${
          focused ? "text-[var(--color-accent)]" : "text-[var(--color-text-subtle)]"
        }`}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.5}
          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
        />
      </svg>

      <input
        type="search"
        value={query}
        onChange={(e) => {
          const v = e.target.value;
          setQuery(v);
          search(v); // 输入即防抖搜索
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border bg-[var(--color-surface)] text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)]/50 transition-all duration-300 ease-out"
        style={{
          borderColor: focused ? "var(--color-accent)" : "var(--color-border)",
          boxShadow: focused ? "0 0 0 3px var(--color-accent-muted)" : "none",
        }}
      />

      {/* Clear button */}
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            search(""); // 清空也即时恢复全量列表
          }}
          className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors"
        >
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </form>
  );
}
