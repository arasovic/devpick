import { useCallback, useEffect, useId, useRef, useState } from "react";
import Fuse from "fuse.js";
import { track } from "../lib/analytics";
import { isSafeInternalPath } from "../lib/url";

interface SearchItem {
  type: "package" | "category" | "comparison";
  name: string;
  description?: string;
  slug: string;
  url: string;
}

const TYPE_LABELS: Record<SearchItem["type"], string> = {
  package: "Package",
  category: "Category",
  comparison: "Comparison",
};

const TYPE_COLORS: Record<SearchItem["type"], string> = {
  package: "border border-amber/40 text-amber",
  category: "border border-rule-strong/30 text-mute dark:text-mute-dark dark:border-bone/30",
  comparison: "border border-go/40 text-go",
};

const MAX_RESULTS = 8;

interface SearchCommandProps {
  showTrigger?: boolean;
}

export default function SearchCommand({ showTrigger = true }: SearchCommandProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [navigatingUrl, setNavigatingUrl] = useState<string | null>(null);
  const fuseRef = useRef<Fuse<SearchItem> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastZeroQuery = useRef<string | null>(null);
  const id = useId();
  const listboxId = `${id}-command-listbox`;
  const activeId = activeIndex >= 0 ? `${id}-command-result-${activeIndex}` : undefined;

  const loadIndex = useCallback(() => {
    if (fuseRef.current || loading) return;
    setLoading(true);
    setFetchError(false);
    fetch("/search-index.json")
      .then((response) => response.json())
      .then((data: SearchItem[]) => {
        fuseRef.current = new Fuse(data, {
          keys: [
            { name: "name", weight: 2 },
            { name: "description", weight: 1 },
          ],
          threshold: 0.3,
        });
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
        setFetchError(true);
      });
  }, [loading]);

  const openPalette = useCallback(() => {
    setOpen(true);
    loadIndex();
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [loadIndex]);

  const closePalette = useCallback(() => {
    setOpen(false);
    setQuery("");
    setResults([]);
    setActiveIndex(-1);
    setNavigatingUrl(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.key === "Escape" && open) closePalette();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closePalette, open, openPalette]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const search = useCallback((term: string) => {
    if (!fuseRef.current || !term.trim()) {
      setResults([]);
      setActiveIndex(-1);
      return;
    }
    const hits = fuseRef.current.search(term, { limit: MAX_RESULTS });
    const next = hits.map((hit) => hit.item);
    setResults(next);
    setActiveIndex(next.length > 0 ? 0 : -1);
    if (next.length === 0 && lastZeroQuery.current !== term) {
      lastZeroQuery.current = term;
      track("search_zero", { q: term });
    }
  }, []);

  const handleChange = (value: string) => {
    setQuery(value);
    search(value);
  };

  const navigate = (url: string) => {
    if (!isSafeInternalPath(url)) return;
    track("search", { q: query, results: results.length, to: url });
    setNavigatingUrl(url);
    window.location.href = url;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        if (results.length === 0) return;
        e.preventDefault();
        setActiveIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
        break;
      case "ArrowUp":
        if (results.length === 0) return;
        e.preventDefault();
        setActiveIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
        break;
      case "Enter":
        if (activeIndex >= 0 && results[activeIndex]) {
          e.preventDefault();
          navigate(results[activeIndex].url);
        }
        break;
      case "Escape":
        e.preventDefault();
        closePalette();
        break;
    }
  };

  return (
    <>
      {showTrigger && (
        <button
          type="button"
          aria-label="Search"
          aria-keyshortcuts="Meta+K Control+K"
          className="group flex h-8 items-center gap-1.5 border-b border-transparent px-1.5 type-mono text-[11px] text-mute hover:border-amber hover:text-ink focus-visible:border-amber focus-visible:text-ink focus-visible:outline-none dark:text-mute-dark dark:hover:text-bone dark:focus-visible:text-bone"
          onClick={openPalette}
        >
          <svg
            className="h-4 w-4 -translate-y-0.5"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.8}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-4.35-4.35m1.1-4.65a6.75 6.75 0 11-13.5 0 6.75 6.75 0 0113.5 0z"
            />
          </svg>
          <span className="hidden sm:inline">Search</span>
          <kbd className="hidden type-mono-strong text-[10px] leading-none text-mute group-hover:text-amber dark:text-mute-dark sm:inline">
            ⌘ K
          </kbd>
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search devpick"
          className="fixed inset-0 z-50 bg-ink/20 px-4 pt-[12vh] text-ink dark:bg-coal/85 dark:text-bone"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closePalette();
          }}
        >
          <div className="mx-auto w-full max-w-[680px] bg-lab dark:bg-coal border border-rule-strong dark:border-bone">
            <div className="flex items-center border-b border-rule dark:border-rule-dark px-4">
              <svg
                className="h-5 w-5 text-mute dark:text-mute-dark"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.8}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-4.35-4.35m1.1-4.65a6.75 6.75 0 11-13.5 0 6.75 6.75 0 0113.5 0z"
                />
              </svg>
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls={listboxId}
                aria-activedescendant={activeId}
                aria-autocomplete="list"
                aria-label="Search packages, categories, and comparisons"
                placeholder={loading ? "Loading search index..." : "Search packages, categories..."}
                value={query}
                onChange={(e) => handleChange(e.target.value)}
                onKeyDown={handleKeyDown}
                className="h-14 min-w-0 flex-1 bg-transparent px-3 type-mono text-[14px] text-ink outline-none placeholder:text-mute dark:text-bone dark:placeholder:text-mute-dark"
              />
              <button
                type="button"
                aria-label="Close search"
                className="border border-rule px-2 py-1 type-mono text-[10px] text-mute hover:border-rule-strong hover:text-ink dark:border-rule-dark dark:text-mute-dark dark:hover:border-bone dark:hover:text-bone"
                onClick={closePalette}
              >
                ESC
              </button>
            </div>

            {fetchError && (
              <div className="px-4 py-5 type-body text-[13px] text-scarlet">Search unavailable</div>
            )}

            {!fetchError && query.trim() && results.length === 0 && !loading && (
              <div className="px-4 py-5 type-body text-[13px] text-mute dark:text-mute-dark">
                No results
              </div>
            )}

            {!query.trim() && !loading && !fetchError && (
              <div className="px-4 py-5 type-body text-[13px] text-mute dark:text-mute-dark">
                Type a package, category, or comparison.
              </div>
            )}

            {results.length > 0 && (
              <ul id={listboxId} role="listbox" className="max-h-[420px] overflow-y-auto">
                {results.map((item, index) => (
                  <li
                    key={`${item.type}-${item.slug}`}
                    id={`${id}-command-result-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className={`grid cursor-pointer grid-cols-[auto_1fr] items-baseline gap-3 border-b border-dotted border-rule px-4 py-3 last:border-b-0 dark:border-rule-dark ${
                      navigatingUrl === item.url
                        ? "bg-ink/10 dark:bg-bone/15"
                        : index === activeIndex
                          ? "bg-ink/5 dark:bg-bone/10"
                          : "hover:bg-ink/5 dark:hover:bg-bone/5"
                    }`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      navigate(item.url);
                    }}
                  >
                    <span
                      className={`shrink-0 px-2 py-0.5 type-mono-strong text-[9.5px] uppercase tracking-[0.12em] ${TYPE_COLORS[item.type]}`}
                    >
                      {TYPE_LABELS[item.type]}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate type-mono-strong text-[13px] text-ink dark:text-bone">
                        {item.name}
                      </span>
                      {item.description && (
                        <span className="block truncate type-body text-[11px] text-mute dark:text-mute-dark">
                          {item.description}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}
