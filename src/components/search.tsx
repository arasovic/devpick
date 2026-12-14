import { useCallback, useRef, useState } from "react";
import Fuse from "fuse.js";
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

export function useSearchIndex() {
  const [fuse, setFuse] = useState<Fuse<SearchIndexItem> | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const requested = useRef(false);
  const lastZeroQuery = useRef<string | null>(null);

  const load = useCallback(() => {
    if (requested.current) return;
    requested.current = true;
    setLoading(true);
    setFailed(false);
    fetch("/search-index.json")
      .then((response) => response.json())
      .then((items: SearchIndexItem[]) => {
        setFuse(
          new Fuse(items, {
            keys: [
              { name: "name", weight: 2 },
              { name: "description", weight: 1 },
            ],
            threshold: 0.3,
          })
        );
      })
      .catch(() => {
        requested.current = false;
        setFailed(true);
      })
      .finally(() => setLoading(false));
  }, []);

  const search = useCallback(
    (term: string): SearchIndexItem[] => {
      if (!fuse || !term.trim()) return [];
      const items = fuse.search(term, { limit: MAX_RESULTS }).map((hit) => hit.item);
      if (items.length === 0 && lastZeroQuery.current !== term) {
        lastZeroQuery.current = term;
        track("search_zero", { q: term });
      }
      return items;
    },
    [fuse]
  );

  return { loading, failed, load, search };
}
