import { useCallback, useEffect, useRef, useState } from "react";
import Fuse, { type FuseResult } from "fuse.js";
import { track } from "../lib/analytics";
import type { SearchIndexItem } from "../lib/types";

const MAX_RESULTS = 8;

const TYPE_LABELS: Record<SearchIndexItem["type"], string> = {
  package: "Package",
  category: "Category",
  comparison: "Comparison",
};

const TYPE_COLORS: Record<SearchIndexItem["type"], string> = {
  package: "border border-amber/40 text-amber",
  category: "border border-rule-strong/30 text-mute dark:text-mute-dark dark:border-bone/30",
  comparison: "border border-go/40 text-go",
};

export function SearchTypeBadge({ type }: { type: SearchIndexItem["type"] }) {
  return (
    <span
      className={`shrink-0 px-2 py-0.5 type-mono-strong text-[9.5px] uppercase tracking-[0.12em] ${TYPE_COLORS[type]}`}
    >
      {TYPE_LABELS[type]}
    </span>
  );
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\.js\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function createSearchIndex(items: SearchIndexItem[]) {
  return {
    fuse: new Fuse(items, {
      keys: [
        { name: "name", weight: 2 },
        { name: "description", weight: 1 },
      ],
      threshold: 0.3,
      includeScore: true,
    }),
    entries: items.map((item) => ({
      item,
      name: tokenize(item.name),
      categories: tokenize(item.categories?.join(" ") ?? ""),
      description: tokenize(item.description ?? ""),
    })),
  };
}

type SearchIndex = ReturnType<typeof createSearchIndex>;

function scoreWord(entry: SearchIndex["entries"][number], word: string): number {
  const startsWithWord = (token: string) => token.startsWith(word);
  if (entry.item.type === "comparison") return entry.name.includes(word) ? 2 : 0;
  if (entry.name.length === 1 && entry.name[0] === word) return 5;
  if (entry.name.includes(word)) return 4;
  if (entry.name.some(startsWithWord)) return 3;
  if (entry.categories.some(startsWithWord)) return 2;
  return entry.description.some(startsWithWord) ? 1 : 0;
}

function searchWords({ fuse, entries }: SearchIndex, term: string): SearchIndexItem[] {
  const words = tokenize(term);
  const ranked = entries
    .map((entry) => {
      const scores = words.map((word) => scoreWord(entry, word)).filter(Boolean);
      return {
        item: entry.item,
        matched: scores.length,
        score: scores.reduce((sum, score) => sum + score, 0),
        namesBoth:
          entry.item.type === "comparison" &&
          entry.name.length === words.length + 1 &&
          entry.name.every((token) => token === "vs" || words.includes(token)),
      };
    })
    .filter(({ matched }) => matched > 0)
    .sort(
      (a, b) =>
        b.matched - a.matched ||
        Number(b.namesBoth) - Number(a.namesBoth) ||
        b.score - a.score ||
        a.item.name.length - b.item.name.length
    );
  const ordered = [
    ...ranked.filter(({ matched }) => matched === words.length),
    ...fuse.search(term, { limit: MAX_RESULTS }),
    ...ranked,
  ];
  return [...new Set(ordered.map(({ item }) => item))].slice(0, MAX_RESULTS);
}

export function searchItems(index: SearchIndex, term: string): SearchIndexItem[] {
  const versus = term.trim().match(/^(.+?)\s+vs\.?\s+(.+)$/i);
  if (!versus) return searchWords(index, term);

  const [, first, second] = versus;
  const best = new Map<number, FuseResult<SearchIndexItem>>();
  for (const pair of [`${first} vs ${second}`, `${second} vs ${first}`]) {
    for (const hit of index.fuse.search(pair, { limit: MAX_RESULTS })) {
      const previous = best.get(hit.refIndex);
      if (!previous || (hit.score ?? 1) < (previous.score ?? 1)) best.set(hit.refIndex, hit);
    }
  }
  return [...best.values()]
    .sort((a, b) => (a.score ?? 1) - (b.score ?? 1))
    .slice(0, MAX_RESULTS)
    .map((hit) => hit.item);
}

export function pickEnterResult(
  state: {
    isOpen: boolean;
    query: string;
    term: string;
    results: SearchIndexItem[];
    activeIndex: number;
  },
  search: (term: string) => SearchIndexItem[]
): SearchIndexItem | undefined {
  if (state.query !== state.term) return search(state.query)[0];
  return state.isOpen ? (state.results[state.activeIndex] ?? state.results[0]) : undefined;
}

export function createZeroResultTracker(send: (term: string) => void, idleMs = 1000) {
  let pending: string | null = null;
  let lastSent: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    clearTimeout(timer);
    const term = pending;
    pending = null;
    if (term === null || term === lastSent) return;
    lastSent = term;
    send(term);
  };

  const record = (term: string, resultCount: number) => {
    clearTimeout(timer);
    pending = resultCount === 0 && term.trim() ? term : null;
    if (pending !== null) timer = setTimeout(flush, idleMs);
  };

  return { record, flush };
}

export function useSearchIndex() {
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const requested = useRef(false);
  const [zeroResults] = useState(() => createZeroResultTracker((q) => track("search_zero", { q })));

  useEffect(() => () => zeroResults.flush(), [zeroResults]);

  const load = useCallback(() => {
    if (requested.current) return;
    requested.current = true;
    setLoading(true);
    setFailed(false);
    fetch("/search-index.json")
      .then((response) => response.json())
      .then((items: SearchIndexItem[]) => {
        setIndex(createSearchIndex(items));
      })
      .catch(() => {
        requested.current = false;
        setFailed(true);
      })
      .finally(() => setLoading(false));
  }, []);

  const search = useCallback(
    (term: string): SearchIndexItem[] => {
      if (!index) return [];
      const items = term.trim() ? searchItems(index, term) : [];
      zeroResults.record(term, items.length);
      return items;
    },
    [index, zeroResults]
  );

  return { loading, failed, load, search, flushZeroResults: zeroResults.flush };
}
