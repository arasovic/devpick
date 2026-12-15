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

export function createSearchFuse(items: SearchIndexItem[]) {
  return new Fuse(items, {
    keys: [
      { name: "name", weight: 2 },
      { name: "description", weight: 1 },
    ],
    threshold: 0.3,
    includeScore: true,
  });
}

export function searchItems(fuse: Fuse<SearchIndexItem>, term: string): SearchIndexItem[] {
  const versus = term.trim().match(/^(.+?)\s+vs\.?\s+(.+)$/i);
  if (!versus) return fuse.search(term, { limit: MAX_RESULTS }).map((hit) => hit.item);

  const [, first, second] = versus;
  const best = new Map<number, FuseResult<SearchIndexItem>>();
  for (const pair of [`${first} vs ${second}`, `${second} vs ${first}`]) {
    for (const hit of fuse.search(pair, { limit: MAX_RESULTS })) {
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
  const [fuse, setFuse] = useState<Fuse<SearchIndexItem> | null>(null);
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
        setFuse(createSearchFuse(items));
      })
      .catch(() => {
        requested.current = false;
        setFailed(true);
      })
      .finally(() => setLoading(false));
  }, []);

  const search = useCallback(
    (term: string): SearchIndexItem[] => {
      if (!fuse) return [];
      const items = term.trim() ? searchItems(fuse, term) : [];
      zeroResults.record(term, items.length);
      return items;
    },
    [fuse, zeroResults]
  );

  return { loading, failed, load, search, flushZeroResults: zeroResults.flush };
}
