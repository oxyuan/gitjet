import { useEffect, useMemo, useRef, useState } from "react";
import { Git } from "./mygo";
import type { Commit, CommitDetail, CommitFile, LogResult } from "./mygo";
import { hasSignature, signatureKey, signatureTone } from "./signature";
import { computeGraph, graphWidth } from "./graph";
import { commitSpeedMatch } from "./logSpeed";
import { FileIcon, Icon } from "./icons";
import { useT } from "./i18n";
import { count } from "./i18n";
import {
  Checkbox,
  ContextMenu,
  cx,
  formatStamp,
  IconButton,
  RefChip,
  Spinner,
  StatusMark,
  useDismiss,
  useStoredState,
  type ContextItem,
} from "./ui";
import { AuthorPicker, type AuthorOption } from "./AuthorPicker";
import { FileTree, type ChangeView } from "./FileTree";

/** Widths of the fixed columns of the history list, in pixels. */
interface LogColumns {
  hash: number;
  author: number;
  time: number;
}

const DEFAULT_COLUMNS: LogColumns = { hash: 58, author: 92, time: 116 };
// Branch chips take the width their names need, up to a share of the row; a
// resizable column of their own only ever squeezed the subject.
const COLUMN_LIMITS: Record<keyof LogColumns, [number, number]> = {
  hash: [40, 140],
  author: [50, 220],
  time: [70, 220],
};

function clampColumn(key: keyof LogColumns, value: number): number {
  const [min, max] = COLUMN_LIMITS[key];
  return Math.round(Math.min(max, Math.max(min, value)));
}

const T = {
  en: {
    title: "History",
    refresh: "Refresh",
    fetchAll: "Fetch all remotes",
    searchCommits: "Search commits",
    clearSearch: "Clear search",
    loadMoreCommits: "Load more commits",
    noCommits: "No commits",
    noMatch: "No commit matches “{search}”.",
    loadingCommits: "Loading commits",
    selectCommit: "Select a commit to see its details",
    useRegex: "Match the search as a regular expression",
    annotateRevision: "Annotate this revision",
    browseRevision: "Browse the repository at this commit",
    markCherry: "Mark commits that exist elsewhere by patch",
    cherryPicked: "A patch-equivalent commit exists on another branch",
    goToParent: "Go to the parent commit",
    goToChild: "Go to the child commit",
    inTagsOne: "In {n} tag",
    inTagsOther: "In {n} tags",
    caseSensitive: "Match case",
    filters: "Date filters",
    since: "From",
    until: "To",
    clearDates: "Clear dates",
    today: "Today",
    authored: "authored {date}",
    committedBy: "committed by {name} {date}",
    copyHash: "Copy hash",
    filesChangedOne: "1 file changed",
    filesChangedOther: "{n} files changed",
    stepFiles: "↑ ↓ switch files",
    openSource: "Open source at this commit",
    showHistory: "Show file history",
    checkoutRevision: "Checkout Revision",
    newBranchHere: "New Branch from Here…",
    newTag: "New Tag…",
    cherryPick: "Cherry-Pick",
    revertCommit: "Revert Commit",
    pushCommits: "Push Commits up to Here…",
    fixupCommit: "Create Fixup Commit",
    squashCommit: "Create Squash Commit",
    squashCommits: "Squash Commits…",
    rewordCommit: "Edit Commit Message…",
    amendSpecific: "Amend Staged Changes into This Commit…",
    fixupBySubject: "Create Fixup Commit by Subject",
    filterBranches: "Filter branches and tags",
    allRefs: "All branches and tags",
    showCommand: "Show Git Command",
    commandTitle: "History command",
    copyCommand: "Copy command",
    closeCommand: "Close",
    resetSoft: "Reset Current Branch to Here — Soft",
    resetMixed: "Reset Current Branch to Here — Mixed",
    resetHard: "Reset Current Branch to Here — Hard",
    copyRevision: "Copy Revision Number",
    copyMessage: "Copy Commit Message",
    checkedCount: "{n} selected",
    clearChecked: "Clear selection",
    rewriteHistory: "Edit History…",
    rewriteNeedsRange: "Select one commit, or a run of consecutive commits",
    cherryPickMany: "Cherry-Pick {n} Commits",
    revertMany: "Revert {n} Commits",
    scope: "History of {branch}",
    pathScope: "File · {path}",
    clearPathScope: "Stop filtering by this file or line",
    clearScope: "Show the checked out branch instead",
    signatureGood: "Signed",
    signatureBad: "Bad signature",
    signatureUntrusted: "Signed, untrusted key",
    signatureExpired: "Signature expired",
    signatureExpiredKey: "Signing key expired",
    signatureRevoked: "Signing key revoked",
    signatureUnknown: "Signature cannot be checked",
    signatureKey: "Key {key}",
    inBranchesOne: "In 1 branch",
    inBranchesOther: "In {n} branches",
    resizeLogWidth: "Drag to resize the history and the commit details",
    columns: "Columns",
    colHash: "Commit Hash",
    colAuthor: "Author",
    colTime: "Date",
    mergeParents: "Merge",
    collapsePanel: "Hide the history panel",
    expandPanel: "Show the history panel",
    viewTree: "Group by folder",
    viewFlat: "Plain file list",
    moreRefs: "Also: {names}",
    resizeColumn: "Drag to resize this column",
    compareVersions: "Compare Versions",
    compareWithLocal: "Compare with Local",
  },
  zh: {
    title: "历史",
    refresh: "刷新",
    fetchAll: "Fetch 所有远程仓库",
    searchCommits: "搜索提交",
    clearSearch: "清除搜索",
    loadMoreCommits: "加载更多提交",
    noCommits: "没有提交",
    noMatch: "没有匹配“{search}”的提交。",
    loadingCommits: "正在加载提交",
    selectCommit: "选择一个提交以查看详情",
    useRegex: "按正则表达式匹配",
    annotateRevision: "标注此版本",
    browseRevision: "浏览此提交处的仓库",
    markCherry: "标记已在别处存在的提交",
    cherryPicked: "其他分支已有等价补丁的提交",
    goToParent: "转到父提交",
    goToChild: "转到子提交",
    inTagsOne: "位于 {n} 个标签",
    inTagsOther: "位于 {n} 个标签",
    caseSensitive: "区分大小写",
    filters: "日期筛选",
    since: "从",
    until: "到",
    clearDates: "清除日期",
    today: "今天",
    authored: "作者提交于 {date}",
    committedBy: "由 {name} 提交于 {date}",
    copyHash: "复制提交哈希",
    filesChangedOne: "1 个文件已更改",
    filesChangedOther: "{n} 个文件已更改",
    stepFiles: "↑ ↓ 切换文件",
    openSource: "打开该提交下的源文件",
    showHistory: "查看文件历史",
    checkoutRevision: "Checkout 此提交",
    newBranchHere: "从此处新建分支…",
    newTag: "新建标签…",
    cherryPick: "Cherry-pick 提交",
    revertCommit: "Revert 提交",
    pushCommits: "推送提交到此为止…",
    fixupCommit: "创建 Fixup 提交",
    squashCommit: "创建 Squash 提交",
    squashCommits: "压缩提交…",
    rewordCommit: "编辑提交信息…",
    amendSpecific: "将暂存更改并入此提交…",
    fixupBySubject: "按提交信息创建 Fixup 提交",
    filterBranches: "按分支和标签过滤",
    allRefs: "所有分支和标签",
    showCommand: "显示 Git 命令",
    commandTitle: "历史命令",
    copyCommand: "复制命令",
    closeCommand: "关闭",
    resetSoft: "将当前分支 Reset 到此处 — Soft",
    resetMixed: "将当前分支 Reset 到此处 — Mixed",
    resetHard: "将当前分支 Reset 到此处 — Hard",
    copyRevision: "复制提交哈希",
    copyMessage: "复制提交信息",
    checkedCount: "已选 {n} 个提交",
    clearChecked: "取消选择",
    rewriteHistory: "编辑历史…",
    rewriteNeedsRange: "请选择一个提交，或一段连续的提交",
    cherryPickMany: "Cherry-pick {n} 个提交",
    revertMany: "Revert {n} 个提交",
    scope: "历史：{branch}",
    pathScope: "文件 · {path}",
    clearPathScope: "取消按此文件或行过滤",
    clearScope: "回到当前分支",
    signatureGood: "签名已验证",
    signatureBad: "签名无效",
    signatureUntrusted: "签名可用，但密钥未受信任",
    signatureExpired: "签名已过期",
    signatureExpiredKey: "签名密钥已过期",
    signatureRevoked: "签名密钥已吊销",
    signatureUnknown: "无法校验签名",
    signatureKey: "密钥 {key}",
    inBranchesOne: "在 1 个分支中",
    inBranchesOther: "在 {n} 个分支中",
    resizeLogWidth: "拖动可调整历史与提交详情的宽度",
    columns: "列",
    colHash: "提交哈希",
    colAuthor: "作者",
    colTime: "日期",
    mergeParents: "Merge",
    collapsePanel: "收起历史面板",
    expandPanel: "展开历史面板",
    viewTree: "按目录分组",
    viewFlat: "平铺文件列表",
    moreRefs: "另有：{names}",
    resizeColumn: "拖动调整列宽",
    compareVersions: "比较所选版本",
    compareWithLocal: "与工作区比较",
  },
} as const;

const ROW = 26;
const MID = 13;

export interface LogFilters {
  since: string;
  until: string;
  regex: boolean;
  caseSensitive: boolean;
}

/** Commit history on the left and the selected commit on the right. */
export function LogDock({
  result,
  detail,
  loading,
  selected,
  selectedFile,
  search,
  author,
  authors,
  filters,
  onFilters,
  refs,
  onRefs,
  pathScope,
  onClearScope,
  onClearPathScope,
  height,
  onResize,
  collapsed,
  onToggleCollapsed,
  viewMode,
  onViewMode,
  onSelect,
  onOpenCommit,
  onSelectFile,
  onStepFile,
  onSearch,
  onAuthor,
  onRefresh,
  onFetch,
  onLoadMore,
  onCopy,
  onOpenSource,
  onAnnotateRevision,
  onShowHistory,
  onCheckout,
  onCompareVersions,
  onCompareWithLocal,
  onNewBranch,
  onNewTag,
  onCherryPick,
  onRevert,
  onFixupCommit,
  onSquashCommit,
  onSquashCommits,
  onRewordCommit,
  onAmendCommit,
  onFixupBySubject,
  onPushCommits,
  onBrowseRevision,
  onRewrite,
  onReset,
}: {
  result: LogResult | null;
  detail: CommitDetail | null;
  loading: boolean;
  selected: string | null;
  selectedFile: string | null;
  search: string;
  author: string;
  authors: AuthorOption[];
  filters: LogFilters;
  onFilters: (next: LogFilters) => void;
  /** Branches or tags whose history is listed; empty means all. */
  refs: string[];
  onRefs: (refs: string[]) => void;
  pathScope: string;
  onClearScope: () => void;
  onClearPathScope: () => void;
  height: number;
  onResize: (h: number) => void;
  /** The panel folds to its toolbar so the editor gets the whole window. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** How the changed files of the commit are listed. */
  viewMode: ChangeView;
  onViewMode: (view: ChangeView) => void;
  onSelect: (commit: Commit) => void;
  onOpenCommit: (hash: string) => void;
  onSelectFile: (file: CommitFile) => void;
  onStepFile: (delta: number) => void;
  onSearch: (s: string) => void;
  onAuthor: (name: string) => void;
  onRefresh: () => void;
  onFetch: () => void;
  onLoadMore: () => void;
  onCopy: (text: string) => void;
  onOpenSource: (path: string, revision: string) => void;
  onAnnotateRevision: (path: string, revision: string) => void;
  onShowHistory: (path: string) => void;
  onCheckout: (ref: string) => void;
  /** IDEA's "Compare Versions": two commits, oldest first. */
  onCompareVersions: (from: string, to: string) => void;
  /** IDEA's "Compare with Local": one commit against the working tree. */
  onCompareWithLocal: (hash: string) => void;
  onNewBranch: (start: string) => void;
  onNewTag: (start: string) => void;
  onCherryPick: (hashes: string[]) => void;
  onRevert: (hashes: string[]) => void;
  onFixupCommit: (hash: string) => void;
  onSquashCommit: (hash: string) => void;
  /** IDEA's Squash Commits: fold a run of commits into the oldest one. */
  onSquashCommits: (commits: Commit[]) => void;
  /** IDEA's Reword: edit a commit's message, not only the tip's. */
  onRewordCommit: (commit: Commit) => void;
  onAmendCommit: (hash: string) => void;
  onFixupBySubject: (subject: string) => void;
  onPushCommits: (hash: string) => void;
  onBrowseRevision: (hash: string) => void;
  onRewrite: (oldest: Commit) => void;
  onReset: (hash: string, mode: "soft" | "mixed" | "hard") => void;
}) {
  const t = useT(T);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextItem[] } | null>(null);

  const [showFilters, setShowFilters] = useState(false);
  const [showRefs, setShowRefs] = useState(false);
  const filtersRef = useRef<HTMLDivElement | null>(null);
  const refsRef = useRef<HTMLDivElement | null>(null);
  useDismiss(showFilters, filtersRef, () => setShowFilters(false));
  useDismiss(showRefs, refsRef, () => setShowRefs(false));
  const [showCommand, setShowCommand] = useState(false);
  // The commit details' share of the dock; the edge between the history and
  // the details sets it and the dock keeps it across sessions.
  const [detailRatio, setDetailRatio] = useStoredState<number>("gitjet.logDetailRatio", 0.4);
  const ratio = Math.min(0.75, Math.max(0.2, detailRatio));
  const [markCherry, setMarkCherry] = useState(false);
  const [cherry, setCherry] = useState<Set<string>>(new Set());
  // Letters typed into the table jump the selection, as IDEA's table speed
  // search does; the buffer shows over the list and clears when typing stops.
  const [speed, setSpeed] = useState("");
  const speedBuffer = useRef("");
  const speedTimer = useRef<number | null>(null);
  // A commit row can be part of a multi-commit selection, which the context
  // menu then acts on as a whole, like a table of commits.
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const fileRowRef = useRef<HTMLDivElement>(null);
  // Rows are focused one at a time while the arrows walk the history, so the
  // table keeps the keyboard and the details pane is read-only.
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const searchRef = useRef<HTMLInputElement>(null);
  const [fileDirs, setFileDirs] = useState<Set<string>>(new Set());
  const [storedCols, setStoredCols] = useStoredState<LogColumns>("gitjet.logColumns", DEFAULT_COLUMNS);
  // IDEA's table hides columns on request; the subject always stays.
  const [hiddenCols, setHiddenCols] = useStoredState<string[]>("gitjet.logColumnsHidden", []);
  const [colMenu, setColMenu] = useState<{ x: number; y: number } | null>(null);
  const shows = (key: string) => !hiddenCols.includes(key);
  // Widths saved by an older build may sit outside today's limits.
  const merged = { ...DEFAULT_COLUMNS, ...storedCols };
  const cols: LogColumns = {
    hash: clampColumn("hash", merged.hash),
    author: clampColumn("author", merged.author),
    time: clampColumn("time", merged.time),
  };


  // Directories of the changed files start collapsed for every commit.
  useEffect(() => {
    setFileDirs(new Set());
  }, [detail?.hash]);

  // Keep the highlighted file visible while the arrow keys walk the list.
  useEffect(() => {
    fileRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedFile]);
  const commits = result?.commits ?? [];
  const graph = useMemo(() => computeGraph(commits), [commits]);
  const width = useMemo(() => graphWidth(graph), [graph]);

  // Rows selected as a group. The detail pane follows the row last clicked,
  // so a selection and the commit being read do not fight each other.
  const indexOf = useMemo(() => new Map(commits.map((c, i) => [c.hash, i])), [commits]);
  const chosen = useMemo(() => commits.filter((c) => checked.has(c.hash)), [commits, checked]);
  const chosenOldestFirst = useMemo(() => [...chosen].reverse(), [chosen]);
  const isContiguous = useMemo(() => {
    if (chosen.length === 0) return false;
    const idx = chosen.map((c) => indexOf.get(c.hash) ?? -1);
    const min = Math.min(...idx);
    const max = Math.max(...idx);
    return max - min + 1 === idx.length;
  }, [chosen, indexOf]);

  const pickRow = (commit: Commit, e: React.MouseEvent | React.KeyboardEvent) => {
    if (e.shiftKey && anchor.current) {
      const from = indexOf.get(anchor.current);
      const to = indexOf.get(commit.hash);
      if (from !== undefined && to !== undefined) {
        const next = new Set(checked);
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(commits[i]!.hash);
        setChecked(next);
        onSelect(commit);
        return;
      }
    }
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(checked);
      if (next.has(commit.hash)) next.delete(commit.hash);
      else next.add(commit.hash);
      anchor.current = commit.hash;
      setChecked(next);
      onSelect(commit);
      return;
    }
    anchor.current = commit.hash;
    setChecked(new Set([commit.hash]));
    onSelect(commit);
  };

  /** Moves the history's keyboard cursor, keeping the row focused so the
   *  arrows can be used again; shift and the command key extend or toggle the
   *  checked set exactly as the mouse does. */
  const moveTo = (index: number, e: React.KeyboardEvent) => {
    const commit = commits[index];
    if (!commit) return;
    pickRow(commit, e);
    requestAnimationFrame(() => {
      const row = rowRefs.current.get(commit.hash);
      if (!row) return;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
    });
  };

  const stepHistory = (e: React.KeyboardEvent) => {
    const current = selected ? indexOf.get(selected) : undefined;
    const last = commits.length - 1;
    let next: number | undefined;
    switch (e.key) {
      case "ArrowDown":
        next = current === undefined ? 0 : Math.min(last, current + 1);
        break;
      case "ArrowUp":
        next = current === undefined ? last : Math.max(0, current - 1);
        break;
      case "PageDown":
        next = current === undefined ? 0 : Math.min(last, current + 10);
        break;
      case "PageUp":
        next = current === undefined ? last : Math.max(0, current - 10);
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = last;
        break;
      case "ArrowLeft": {
        // IDEA's "Go to Parent": the first parent's row, when it is loaded.
        const parent = selected ? commits[current ?? -1]?.parents[0] : undefined;
        const at = parent === undefined ? undefined : indexOf.get(parent);
        if (at === undefined) return;
        e.preventDefault();
        moveTo(at, e);
        return;
      }
      case "ArrowRight": {
        // IDEA's "Go to Child": only the loaded rows can name one.
        const at = child === undefined ? undefined : indexOf.get(child.hash);
        if (at === undefined) return;
        e.preventDefault();
        moveTo(at, e);
        return;
      }
      case "a":
      case "A":
        if (e.metaKey || e.ctrlKey) {
          // The whole loaded page of commits, as a table's Select All.
          e.preventDefault();
          setChecked(new Set(commits.map((c) => c.hash)));
          return;
        }
        break;
      case "Enter":
        // The details are already open; Enter reads the first changed file,
        // the next step after picking a commit.
        if (detail && detail.hash === selected && detail.files[0]) {
          e.preventDefault();
          onSelectFile(detail.files[0]);
        }
        return;
      case "Escape":
        if (checked.size > 1) {
          e.preventDefault();
          setChecked(new Set(selected ? [selected] : []));
        }
        return;
      case "d":
      case "D":
        if (e.metaKey || e.ctrlKey) {
          if (chosenOldestFirst.length === 2) {
            e.preventDefault();
            onCompareVersions(chosenOldestFirst[0]!.hash, chosenOldestFirst[1]!.hash);
          }
          return;
        }
        // A plain "d" is speed-search text, not the compare chord.
        break;
      default:
        break;
    }
    if (commits.length === 0) return;
    if (next === undefined) {
      // A printable key starts (or extends) the speed-search buffer. Modifier
      // chords are commands, not search text, and the search field keeps
      // whatever the reader types into it.
      if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return;
      speedBuffer.current += e.key;
      if (speedTimer.current !== null) window.clearTimeout(speedTimer.current);
      speedTimer.current = window.setTimeout(() => {
        speedBuffer.current = "";
        setSpeed("");
      }, 1200);
      setSpeed(speedBuffer.current);
      const found = commitSpeedMatch(commits, speedBuffer.current, (current ?? -1) + 1);
      if (found < 0) return;
      e.preventDefault();
      moveTo(found, e);
      return;
    }
    e.preventDefault();
    moveTo(next, e);
  };

  // Dragging a column edge resizes the column to its left; the columns to the
  // right of the message are laid out from the end, so they grow leftwards.
  const startColumn = (key: keyof LogColumns, direction: 1 | -1) => (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = cols[key];
    const move = (ev: MouseEvent) => {
      setStoredCols({ ...cols, [key]: clampColumn(key, startWidth + (ev.clientX - startX) * direction) });
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("col-resizing");
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    document.body.classList.add("col-resizing");
  };

  const startResize = (e: React.MouseEvent) => {
    // A divider drag is not a text selection, as on every other resizer.
    e.preventDefault();
    drag.current = { y: e.clientY, h: height };
    const move = (ev: MouseEvent) => {
      if (!drag.current) return;
      const next = Math.max(160, Math.min(window.innerHeight - 260, drag.current.h - (ev.clientY - drag.current.y)));
      onResize(next);
    };
    const up = () => {
      drag.current = null;
      document.body.classList.remove("resizing-row");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    document.body.classList.add("resizing-row");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Dragging the edge between the history and the details re-balances the
  // dock; the details keep at least 280 px, the history at least 320 px.
  const startDetailResize = (e: React.MouseEvent) => {
    const pane = bodyRef.current?.getBoundingClientRect().width ?? 0;
    if (pane <= 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = pane * ratio;
    const move = (ev: MouseEvent) => {
      const width = startWidth - (ev.clientX - startX);
      const min = 280;
      const max = Math.max(min, pane - 320);
      setDetailRatio(Math.round((Math.min(max, Math.max(min, width)) / pane) * 1000) / 1000);
    };
    const up = () => {
      document.body.classList.remove("col-resizing");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    document.body.classList.add("col-resizing");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // A commit's child among the loaded rows: the graph only knows the
  // commits that are on screen, which is what "go to child" can mean.
  const child = detail ? commits.find((c) => c.parents.includes(detail.hash)) : undefined;

  useEffect(() => {
    if (!markCherry) {
      setCherry(new Set());
      return;
    }
    let alive = true;
    const hashes = (result?.commits ?? []).map((c) => c.hash);
    Git.cherryPicked(hashes)
      .then((marked) => {
        if (alive) setCherry(new Set(marked));
      })
      .catch(() => {
        if (alive) setCherry(new Set());
      });
    return () => {
      alive = false;
    };
  }, [markCherry, result?.commits]);

  const commitMenu = (commit: Commit, x: number, y: number) => {
    // chosenOldestFirst is oldest first, so target[0] is the commit a rewrite
    // starts above and the last one is the commit "push commits" names.
    const target = checked.has(commit.hash) && chosenOldestFirst.length > 1 ? chosenOldestFirst : [commit];
    const hashes = target.map((c) => c.hash);
    const oldest = target[0]!;
    const newest = target[target.length - 1]!;
    const canRewrite = target.length === 1 || (checked.has(commit.hash) && isContiguous);
    let items: ContextItem[];
    if (target.length > 1) {
      items = [
        { label: t("cherryPickMany", { n: target.length }), icon: "cherry", onClick: () => onCherryPick(hashes) },
        { label: t("pushCommits"), icon: "push", onClick: () => onPushCommits(newest.hash) },
        { label: t("revertMany", { n: target.length }), icon: "revert", onClick: () => onRevert(hashes) },
        {
          label: t("compareVersions"),
          icon: "diff",
          disabled: target.length !== 2,
          onClick: () => onCompareVersions(hashes[0]!, hashes[1]!),
        },
        { separator: true },
        ...(canRewrite
          ? [
              { label: t("squashCommits"), icon: "commit", onClick: () => onSquashCommits(target) },
              { label: t("rewriteHistory"), icon: "commit", onClick: () => onRewrite(oldest) },
            ]
          : [{ label: t("rewriteNeedsRange"), disabled: true, onClick: () => {} }]),
        { separator: true },
        { label: t("copyRevision"), icon: "copy", onClick: () => onCopy(hashes.join("\n")) },
      ];
    } else {
      items = [
        { label: t("checkoutRevision"), icon: "branch", onClick: () => onCheckout(commit.hash) },
        { label: t("newBranchHere"), icon: "plus", onClick: () => onNewBranch(commit.hash) },
        { label: t("newTag"), icon: "tag", onClick: () => onNewTag(commit.hash) },
        { separator: true },
        { label: t("cherryPick"), icon: "cherry", onClick: () => onCherryPick(hashes) },
        { label: t("revertCommit"), icon: "revert", onClick: () => onRevert(hashes) },
        { label: t("pushCommits"), icon: "push", onClick: () => onPushCommits(commit.hash) },
        { label: t("fixupCommit"), icon: "commit", onClick: () => onFixupCommit(hashes[0]!) },
        { label: t("squashCommit"), icon: "commit", onClick: () => onSquashCommit(hashes[0]!) },
        { label: t("rewordCommit"), icon: "commit", onClick: () => onRewordCommit(commit) },
        { label: t("amendSpecific"), icon: "commit", onClick: () => onAmendCommit(commit.hash) },
        { label: t("fixupBySubject"), icon: "commit", onClick: () => onFixupBySubject(commit.subject) },
        { separator: true },
        { label: t("rewriteHistory"), icon: "commit", onClick: () => onRewrite(oldest) },
        { separator: true },
        { label: t("resetSoft"), icon: "reset", onClick: () => onReset(commit.hash, "soft") },
        { label: t("resetMixed"), icon: "reset", onClick: () => onReset(commit.hash, "mixed") },
        { label: t("resetHard"), icon: "reset", danger: true, onClick: () => onReset(commit.hash, "hard") },
        { separator: true },
        { label: t("compareWithLocal"), icon: "diff", onClick: () => onCompareWithLocal(commit.hash) },
        { separator: true },
        { label: t("copyRevision"), icon: "copy", onClick: () => onCopy(commit.hash) },
        { label: t("copyMessage"), icon: "copy", onClick: () => onCopy(commit.message) },
      ];
    }
    setMenu({ x, y, items });
  };

  const step = (e: React.KeyboardEvent) => {
    if (!detail) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      onStepFile(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      onStepFile(-1);
    } else if (e.key === "Enter") {
      // Enter reads the file the arrows landed on, the same step as a click.
      const file = detail.files.find((f) => f.path === selectedFile);
      if (!file) return;
      e.preventDefault();
      onSelectFile(file);
    }
  };

  return (
    <section
      className={cx("log-dock", collapsed && "collapsed")}
      style={{ height: collapsed ? undefined : height }}
      onKeyDown={(e) => {
        // IDEA's log focuses its text filter on Find. The dock is visible on
        // every page, so the chord is scoped to it: the editor owns Find in
        // its own pane, and nothing app-wide should steal it.
        if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
        if (e.key !== "f" && e.key !== "F") return;
        if (collapsed) return;
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }}
    >
      {collapsed && (
        <div className="log-dock-head" onClick={onToggleCollapsed} title={t("expandPanel")}>
          <button className="log-collapse" aria-expanded={false}>
            <Icon name="chevronUp" size={12} />
          </button>
          <span className="log-title">{t("title")}</span>
          {detail && (
            <span className="log-dock-head-sub">
              <code>{detail.short}</code>
              <span>{detail.subject}</span>
            </span>
          )}
        </div>
      )}
      {!collapsed && <div className="log-dock-resizer" onMouseDown={startResize} />}
      <div className="log-dock-body" ref={bodyRef} hidden={collapsed}>
        <div className="log-history">
          <div className="panel-toolbar">
            <button
              className="log-collapse"
              title={t("collapsePanel")}
              aria-expanded
              onClick={onToggleCollapsed}
            >
              <Icon name="chevronDown" size={12} />
            </button>
            <span className="log-title">{t("title")}</span>
            {checked.size > 1 && (
              <button className="log-scope" title={t("clearChecked")} onClick={() => setChecked(new Set())}>
                <span>{t("checkedCount", { n: checked.size })}</span>
                <Icon name="close" size={11} />
              </button>
            )}
            <IconButton icon="refresh" title={t("refresh")} onClick={onRefresh} spinner={loading} />
            <IconButton icon="fetch" title={t("fetchAll")} onClick={onFetch} />
            <span className="toolbar-sep" />
            <div className="search-field log-search">
              <Icon name="search" size={13} />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder={t("searchCommits")}
                aria-label={t("searchCommits")}
                onKeyDown={(e) => {
                  // Down leaves the field for the table, as a table's search
                  // box does; Escape empties the search first. An IME owns
                  // Enter and the arrows while composing.
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "ArrowDown" || e.key === "Enter") {
                    const target = commits.find((c) => c.hash === selected) ?? commits[0];
                    if (!target) return;
                    e.preventDefault();
                    if (target.hash !== selected) pickRow(target, e);
                    requestAnimationFrame(() => {
                      rowRefs.current.get(target.hash)?.focus();
                    });
                  } else if (e.key === "Escape") {
                    // The first Escape clears the filter, the next one hands
                    // the keyboard back to the table it was filtering.
                    e.preventDefault();
                    if (search !== "") onSearch("");
                    else if (selected) rowRefs.current.get(selected)?.focus();
                  }
                }}
              />
              {search && (
                <button className="search-clear" onClick={() => onSearch("")} aria-label={t("clearSearch")}>
                  <Icon name="close" size={11} />
                </button>
              )}
            </div>
            <button
              className={cx("log-filter-toggle", filters.regex && "active")}
              title={t("useRegex")}
              onClick={() => onFilters({ ...filters, regex: !filters.regex })}
            >
              .*
            </button>
            <button
              className={cx("log-filter-toggle", filters.caseSensitive && "active")}
              title={t("caseSensitive")}
              onClick={() => onFilters({ ...filters, caseSensitive: !filters.caseSensitive })}
            >
              Aa
            </button>
            <div className="log-filter-wrap" ref={filtersRef} onMouseDown={(e) => e.stopPropagation()}>
              <IconButton
                icon="list"
                title={t("filters")}
                active={showFilters || filters.since !== "" || filters.until !== ""}
                onClick={() => setShowFilters((v) => !v)}
              />
              {showFilters && (
                <div className="log-filter-popover">
                  <label className="field field-inline">
                    <span className="field-label">{t("since")}</span>
                    <input
                      className="text-input"
                      type="date"
                      value={filters.since}
                      onChange={(e) => onFilters({ ...filters, since: e.target.value })}
                    />
                  </label>
                  <label className="field field-inline">
                    <span className="field-label">{t("until")}</span>
                    <input
                      className="text-input"
                      type="date"
                      value={filters.until}
                      onChange={(e) => onFilters({ ...filters, until: e.target.value })}
                    />
                  </label>
                  {(filters.since !== "" || filters.until !== "") && (
                    <button className="mini-btn" onClick={() => onFilters({ ...filters, since: "", until: "" })}>
                      {t("clearDates")}
                    </button>
                  )}
                </div>
              )}
            </div>
            <AuthorPicker authors={authors} value={author} onChange={onAuthor} />
            <div className="log-filter-wrap" ref={refsRef} onMouseDown={(e) => e.stopPropagation()}>
              <IconButton
                icon="branch"
                title={t("filterBranches")}
                active={showRefs || refs.length > 0}
                onClick={() => setShowRefs((v) => !v)}
              />
              {showRefs && (
                <div className="log-filter-popover log-refs-popover">
                  <button className="log-ref-all" onClick={() => onRefs([])}>
                    <Icon name="list" size={12} /> {t("allRefs")}
                  </button>
                  {[...new Set((result?.refs ?? []).map((r) => r.name))].sort().map((name) => (
                    <Checkbox
                      key={name}
                      checked={refs.includes(name)}
                      onChange={(on) =>
                        onRefs(on ? [...refs, name] : refs.filter((r) => r !== name))
                      }
                      label={name}
                    />
                  ))}
                </div>
              )}
            </div>
            {refs.map((name) => (
              <button key={name} className="log-scope" title={t("clearScope")} onClick={() => onRefs(refs.filter((r) => r !== name))}>
                <Icon name="branch" size={11} />
                <span>{name}</span>
                <Icon name="close" size={11} />
              </button>
            ))}
            {refs.length === 0 && (
              <button className="log-scope" title={t("clearScope")} onClick={onClearScope}>
                <span>{t("allRefs")}</span>
              </button>
            )}
            {pathScope && (
              <button className="log-scope" title={t("clearPathScope")} onClick={onClearPathScope}>
                <Icon name="file" size={11} />
                <span>{t("pathScope", { path: pathScope })}</span>
                <Icon name="close" size={11} />
              </button>
            )}
            <span className="spacer" />
            <IconButton icon="console" title={t("showCommand")} active={showCommand} onClick={() => setShowCommand((v) => !v)} />
            <IconButton
              icon="cherry"
              title={t("markCherry")}
              active={markCherry}
              onClick={() => setMarkCherry((v) => !v)}
            />
            <IconButton
              icon="columns"
              title={t("columns")}
              active={hiddenCols.length > 0}
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setColMenu({ x: rect.left - 120, y: rect.bottom + 4 });
              }}
            />
            <IconButton
              icon="download"
              title={t("loadMoreCommits")}
              onClick={onLoadMore}
              disabled={!result?.hasMore || loading}
            />
          </div>
          {showCommand && (
            <div className="log-command">
              <div className="log-command-head">
                <span>{t("commandTitle")}</span>
                <button className="mini-btn" onClick={() => onCopy(result?.command ?? "")}>
                  {t("copyCommand")}
                </button>
                <button className="mini-btn" onClick={() => setShowCommand(false)}>
                  {t("closeCommand")}
                </button>
              </div>
              <pre>{result?.command ?? ""}</pre>
            </div>
          )}
          <div
            className="log-cols"
            onContextMenu={(e) => {
              e.preventDefault();
              setColMenu({ x: e.clientX, y: e.clientY });
            }}
            style={
              {
                "--col-hash": `${cols.hash}px`,
                "--col-author": `${cols.author}px`,
                "--col-time": `${cols.time}px`,
              } as React.CSSProperties
            }
          >
            <span className="log-cols-graph" style={{ width }} />
            {shows("hash") && (
              <span className="log-col" style={{ width: cols.hash }}>
                <span className="col-grip" title={t("resizeColumn")} onMouseDown={startColumn("hash", 1)} />
              </span>
            )}
            <span className="log-col flexible" />
            <span className="log-col flexible" />
            {shows("author") && (
              <span className="log-col end" style={{ width: cols.author }}>
                <span className="col-grip start" title={t("resizeColumn")} onMouseDown={startColumn("author", -1)} />
              </span>
            )}
            {shows("time") && <span className="log-col end" style={{ width: cols.time }} />}
          </div>
          <div
            className="log-list"
            role="listbox"
            tabIndex={0}
            // Tab reaches the history here; the caret lands on the selected
            // commit (or the newest one), so the arrows work immediately.
            onFocus={(e) => {
              if (e.target !== e.currentTarget) return;
              const hash = selected ?? commits[0]?.hash;
              if (hash) rowRefs.current.get(hash)?.focus({ preventScroll: false });
            }}
            style={
              {
                "--col-hash": `${cols.hash}px`,
                "--col-author": `${cols.author}px`,
                "--col-time": `${cols.time}px`,
              } as React.CSSProperties
            }
          >
            {speed !== "" && (
              <div className="log-speed" aria-live="polite">
                {speed}
              </div>
            )}
            {commits.length === 0 && !loading && (
              <div className="changes-empty">
                <Icon name="log" size={20} />
                <span>{t("noCommits")}</span>
                {search && <span className="muted">{t("noMatch", { search })}</span>}
              </div>
            )}
            {commits.map((commit, i) => {
              const row = graph[i]!;
              return (
                <div
                  key={commit.hash}
                  ref={(el) => {
                    if (el) rowRefs.current.set(commit.hash, el);
                    else rowRefs.current.delete(commit.hash);
                  }}
                  role="option"
                  tabIndex={selected === commit.hash ? 0 : -1}
                  aria-selected={selected === commit.hash}
                  onKeyDown={stepHistory}
                  className={cx(
                    "log-row",
                    commit.parents.length > 1 && "merge",
                    selected === commit.hash && "selected",
                    checked.size > 1 && checked.has(commit.hash) && "checked",
                  )}
                  onClick={(e) => {
                    pickRow(commit, e);
                    // Clicking selects and leaves the keyboard in the table,
                    // so the arrows immediately walk the history.
                    e.currentTarget.focus({ preventScroll: true });
                  }}
                  onDoubleClick={() => {
                    // A double click reads the commit, as Enter does: its
                    // first changed file opens beside the history.
                    if (detail && detail.hash === commit.hash && detail.files[0]) {
                      onSelectFile(detail.files[0]);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    commitMenu(commit, e.clientX, e.clientY);
                  }}
                >
                  <svg className="graph" width={width} height={ROW} aria-hidden="true">
                    {row.before.map((hash, lane) =>
                      hash && lane !== row.lane ? (
                        <line
                          key={"b" + lane}
                          x1={10 + lane * 14}
                          y1={0}
                          x2={10 + lane * 14}
                          y2={ROW}
                          className={cx(`lane-${lane % 6}`, row.faint[lane] && "faint")}
                        />
                      ) : null,
                    )}
                    {row.before[row.lane] && (
                      <line
                        x1={10 + row.lane * 14}
                        y1={0}
                        x2={10 + row.lane * 14}
                        y2={MID}
                        className={cx(`lane-${row.lane % 6}`, row.faint[row.lane] && "faint")}
                      />
                    )}
                    {row.edges.map((target, e) => (
                      <path
                        key={"e" + e}
                        d={
                          target === row.lane
                            ? `M ${10 + row.lane * 14} ${MID} L ${10 + row.lane * 14} ${ROW}`
                            : `M ${10 + row.lane * 14} ${MID} C ${10 + row.lane * 14} ${MID + 12}, ${10 + target * 14} ${ROW - 12}, ${10 + target * 14} ${ROW}`
                        }
                        className={cx(`lane-${target % 6}`, row.faint[target] && "faint")}
                      />
                    ))}
                    <circle
                      cx={10 + row.lane * 14}
                      cy={MID}
                      r={4.6}
                      className={cx("graph-dot", `lane-${row.lane % 6}`, commit.parents.length > 1 && "merge")}
                    />
                  </svg>
                  {shows("hash") && <span className="log-hash">{commit.short}</span>}
                  <span className="log-subject" title={commit.subject}>
                    {commit.subject}
                  </span>
                  {/* Rendered even when empty: the column is reserved for every
                      row so the subject starts on the same x and truncates
                      instead of vanishing. */}
                  {commit.refs.length > 0 && (
                    <span className="log-refs" title={commit.refs.map((ref) => ref.name).join(", ")}>
                      {commit.refs.slice(0, 2).map((ref, ri) => (
                        <RefChip
                          key={ri}
                          name={ref.name}
                          type={ref.type}
                          head={ref.head}
                          onClick={(e) => {
                            // A label narrows the history to its branch, as
                            // clicking one in the IDE's log does; the row
                            // itself stays unselected.
                            e.stopPropagation();
                            onRefs([ref.name]);
                          }}
                        />
                      ))}
                      {commit.refs.length > 2 && (
                        <span
                          className="log-refs-more"
                          title={t("moreRefs", {
                            names: commit.refs.slice(2).map((ref) => ref.name).join(", "),
                          })}
                        >
                          +{commit.refs.length - 2}
                        </span>
                      )}
                    </span>
                  )}
                  {cherry.has(commit.hash) && (
                    <span className="log-cherry" title={t("cherryPicked")}>
                      <Icon name="cherry" size={11} />
                    </span>
                  )}
                  {shows("author") && (
                    <span className="log-author" title={commit.author}>
                      {commit.author}
                    </span>
                  )}
                  {shows("time") && <span className="log-time">{formatStamp(commit.authorTime, t("today"))}</span>}
                </div>
              );
            })}
            {loading && (
              <div className="log-loading">
                <Spinner label={t("loadingCommits")} />
              </div>
            )}
            {result?.hasMore && !loading && (
              <button className="load-more" onClick={onLoadMore}>
                {t("loadMoreCommits")}
              </button>
            )}
          </div>
        </div>
        <div
          className="log-detail-grip"
          onMouseDown={startDetailResize}
          title={t("resizeLogWidth")}
        />
        <div
          ref={detailRef}
          className="log-detail"
          style={{ width: `${ratio * 100}%` }}
          tabIndex={0}
          role="region"
          aria-label={detail?.short ?? t("selectCommit")}
          onKeyDown={step}
          onMouseDown={(e) => {
            // The pane owns ↑/↓ for its changed files; clicking a file (or the
            // space around one) leaves the keyboard here rather than on body.
            if (e.button === 0) detailRef.current?.focus({ preventScroll: true });
          }}
        >
          {!detail ? (
            <div className="log-detail-empty">
              <Icon name="commit" size={18} />
              <span>{t("selectCommit")}</span>
            </div>
          ) : (
            <>
              <div className="log-detail-scroll">
                <div className="log-detail-files">
                  <div className="log-detail-files-head">
                    <button
                      className="toolbar-text-btn"
                      title={viewMode === "tree" ? t("viewFlat") : t("viewTree")}
                      onClick={() => onViewMode(viewMode === "tree" ? "flat" : "tree")}
                    >
                      <Icon name={viewMode === "tree" ? "list" : "folder"} size={12} />
                    </button>
                    <span className="spacer" />
                    <span className="details-stats">
                      {count(detail.stats.files, t("filesChangedOne"), t("filesChangedOther", { n: detail.stats.files }))}
                      {detail.stats.additions > 0 && <span className="add-count"> +{detail.stats.additions}</span>}
                      {detail.stats.deletions > 0 && <span className="del-count"> −{detail.stats.deletions}</span>}
                    </span>
                  </div>
                  <div className="log-detail-files-list">
                    <FileTree
                      files={detail.files}
                      view={viewMode}
                      expanded={fileDirs}
                      onToggleDir={(key) =>
                        setFileDirs((prev) => {
                          const next = new Set(prev);
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          return next;
                        })
                      }
                      indent={8}
                      renderFile={(file, depth, flat) => (
                        <div
                          ref={selectedFile === file.path ? fileRowRef : undefined}
                          style={{ marginLeft: depth * 12 }}
                          className="details-file"
                          onClick={() => onSelectFile(file)}
                          title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
                        >
                        <StatusMark kind={file.status} />
                        <FileIcon path={file.path} size={14} />
                        <span className="details-file-path">
                          <span className="file-base">{file.path.slice(file.path.lastIndexOf("/") + 1)}</span>
                          {flat && file.path.includes("/") && (
                            <span className="file-dir">{file.path.slice(0, file.path.lastIndexOf("/") + 1)}</span>
                          )}
                        </span>
                        <button
                          className="mini-icon"
                          title={t("openSource")}
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenSource(file.path, detail.hash);
                          }}
                        >
                          <Icon name="file" size={12} />
                        </button>
                        <button
                          className="mini-icon"
                          title={t("annotateRevision")}
                          onClick={(e) => {
                            e.stopPropagation();
                            onAnnotateRevision(file.path, detail.hash);
                          }}
                        >
                          <Icon name="user" size={12} />
                        </button>
                        <button
                          className="mini-icon"
                          title={t("showHistory")}
                          onClick={(e) => {
                            e.stopPropagation();
                            onShowHistory(file.path);
                          }}
                        >
                          <Icon name="log" size={12} />
                        </button>
                        <span className="tree-stats">
                          {file.additions > 0 && <span className="add-count">+{file.additions}</span>}
                          {file.deletions > 0 && <span className="del-count">−{file.deletions}</span>}
                        </span>
                        </div>
                      )}
                    />
                  </div>
                </div>
                <div className="log-detail-info">
                  <div className="log-detail-subject" title={detail.subject}>
                    {detail.subject}
                  </div>
                  <div className="log-detail-meta">
                    <button
                      className="mini-icon"
                      title={t("browseRevision")}
                      onClick={() => onBrowseRevision(detail.hash)}
                    >
                      <Icon name="folder" size={12} />
                    </button>
                    <button className="hash-copy" title={t("copyHash")} onClick={() => onCopy(detail.hash)}>
                      <Icon name="hash" size={11} />
                      <code>{detail.short}</code>
                      <Icon name="copy" size={11} />
                    </button>
                    <span className="bp-avatar">{(detail.author || "?").slice(0, 1).toUpperCase()}</span>
                    <span className="log-detail-author" title={detail.authorEmail}>
                      {detail.author}
                    </span>
                    <span className="muted">{formatStamp(detail.authorTime, t("today"))}</span>
                  </div>
                  <div className="log-detail-nav">
                    {detail.parents[0] && (
                      <button
                        className="toolbar-text-btn"
                        title={t("goToParent")}
                        onClick={() => onOpenCommit(detail.parents[0]!)}
                      >
                        <Icon name="chevronDown" size={11} /> {detail.parents[0].slice(0, 8)}
                      </button>
                    )}
                    {child && (
                      <button className="toolbar-text-btn" title={t("goToChild")} onClick={() => onOpenCommit(child.hash)}>
                        <Icon name="chevronRight" size={11} /> {child.short}
                      </button>
                    )}
                  </div>
                  {detail.parents.length > 1 && (
                    <div className="log-detail-merge">
                      <span>{t("mergeParents")}</span>
                      {detail.parents.map((parent) => (
                        <button
                          key={parent}
                          className="merge-parent"
                          title={parent}
                          onClick={() => onOpenCommit(parent)}
                        >
                          {parent.slice(0, 8)}
                        </button>
                      ))}
                    </div>
                  )}
                  {hasSignature(detail.signature) && (
                    <div className={cx("log-detail-signature", signatureTone(detail.signature.status))}>
                      <Icon
                        name={signatureTone(detail.signature.status) === "good" ? "check" : "warning"}
                        size={11}
                      />
                      <span>{t(signatureKey(detail.signature.status)!)}</span>
                      {detail.signature.signer && <span className="muted">{detail.signature.signer}</span>}
                    </div>
                  )}
                  {detail.committer !== detail.author && (
                    <div className="log-detail-meta muted">
                      {t("committedBy", { name: detail.committer, date: formatStamp(detail.commitTime, t("today")) })}
                    </div>
                  )}
                  {detail.refs.length > 0 && (
                    <div className="log-detail-refs" title={detail.refs.map((r) => r.name).join(", ")}>
                      {detail.refs.map((r, i) => (
                        <RefChip
                          key={i}
                          name={r.name}
                          type={r.type}
                          head={r.head}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRefs([r.name]);
                          }}
                        />
                      ))}
                    </div>
                  )}
                  {detail.branches.length > 0 && (
                    <div className="log-detail-branches" title={detail.branches.join(", ")}>
                      <span className="log-detail-branches-count">
                        {count(detail.branches.length, t("inBranchesOne"), t("inBranchesOther", { n: detail.branches.length }))}
                      </span>
                      <div className="log-detail-branch-names">
                        {detail.branches.map((name) => (
                          <span key={name} className="log-detail-branch">
                            <Icon name="branch" size={10} />
                            {name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {detail.tags && detail.tags.length > 0 && (
                    <div className="log-detail-branches" title={detail.tags.join(", ")}>
                      <span className="log-detail-branches-count">
                        {count(detail.tags.length, t("inTagsOne"), t("inTagsOther", { n: detail.tags.length }))}
                      </span>
                      <div className="log-detail-branch-names">
                        {detail.tags.map((name) => (
                          <span key={name} className="log-detail-branch">
                            <Icon name="tag" size={10} />
                            {name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                {detail.body && (
                  <div className="log-detail-message">
                    <pre className="details-body">{detail.body}</pre>
                  </div>
                )}
              </div>
              <div className="log-detail-foot">
                <span>{t("stepFiles")}</span>
              </div>
            </>
          )}
        </div>
      </div>
      {colMenu && (
        <ContextMenu
          x={colMenu.x}
          y={colMenu.y}
          items={[
            { header: true, label: t("columns") },
            ...(["hash", "author", "time"] as const).map<ContextItem>((key) => ({
              label: t(key === "hash" ? "colHash" : key === "author" ? "colAuthor" : "colTime"),
              checked: shows(key),
              disabled: shows(key) && hiddenCols.length >= 2,
              onClick: () =>
                setHiddenCols(
                  hiddenCols.includes(key) ? hiddenCols.filter((k) => k !== key) : [...hiddenCols, key],
                ),
            })),
          ]}
          onClose={() => setColMenu(null)}
        />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </section>
  );
}
