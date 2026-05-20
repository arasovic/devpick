import { useState, useEffect, useRef, useCallback } from "react";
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

export default function SearchBar() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [navigatingUrl, setNavigatingUrl] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState(false);

  const fuseRef = useRef<Fuse<SearchItem> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastZeroQuery = useRef<string | null>(null);

  useEffect(() => {
    setIsLoading(true);
    fetch("/search-index.json")
      .then((r) => r.json())
      .then((data: SearchItem[]) => {
        const fuse = new Fuse(data, {
          keys: [
            { name: "name", weight: 2 },
            { name: "description", weight: 1 },
          ],
          threshold: 0.3,
        });
        fuseRef.current = fuse;
        setIsLoading(false);
        const q = new URLSearchParams(window.location.search).get("q");
        if (q) {
          setQuery(q);
          const hits = fuse.search(q, { limit: MAX_RESULTS });
          setResults(hits.map((h) => h.item));
          setActiveIndex(-1);
          setIsOpen(hits.length > 0);
          inputRef.current?.focus();
        }
      })
      .catch(() => {
        setIsLoading(false);
        setFetchError(true);
      });
  }, []);

  const search = useCallback((term: string) => {
    if (!fuseRef.current || !term.trim()) {
      setResults([]);
      setIsOpen(false);
      return;
    }
    const hits = fuseRef.current.search(term, { limit: MAX_RESULTS });
    setResults(hits.map((h) => h.item));
    setActiveIndex(-1);
    setIsOpen(hits.length > 0);
    if (hits.length === 0 && lastZeroQuery.current !== term) {
      lastZeroQuery.current = term;
      track("search_zero", { q: term });
    }
  }, []);

  const handleChange = (value: string) => {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(value), 150);
  };

  const navigate = (url: string) => {
    if (!isSafeInternalPath(url)) return;
    track("search", { q: query, results: results.length, to: url });
    setNavigatingUrl(url);
    window.location.href = url;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) return;

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActiveIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActiveIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
        break;
      case "Enter":
        e.preventDefault();
        if (activeIndex >= 0 && results[activeIndex]) {
          navigate(results[activeIndex].url);
        }
        break;
      case "Escape":
        setIsOpen(false);
        setActiveIndex(-1);
        break;
    }
  };

  useEffect(() => {
    if (activeIndex >= 0 && listRef.current) {
      const el = listRef.current.children[activeIndex] as HTMLElement | undefined;
      el?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!inputRef.current?.parentElement?.contains(target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const activeId = activeIndex >= 0 ? `search-result-${activeIndex}` : undefined;

  return (
    <div className="relative w-full">
      <div className="relative">
        <svg
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-mute dark:text-mute-dark"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"
          />
        </svg>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls="search-listbox"
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          aria-label="Search packages, categories, and comparisons"
          placeholder={
            isLoading ? "Loading search index..." : "Search packages, categories, comparisons..."
          }
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          className="w-full border border-rule-strong bg-transparent py-3 pl-12 pr-4 type-mono text-[13px] outline-none placeholder:text-mute dark:placeholder:text-mute-dark focus:border-amber dark:border-bone dark:focus:border-amber"
        />
      </div>

      {fetchError && <p className="mt-2 text-center text-sm text-scarlet">Search unavailable</p>}

      {isOpen && results.length > 0 && (
        <ul
          ref={listRef}
          id="search-listbox"
          role="listbox"
          className="absolute z-50 mt-1 w-full overflow-hidden border border-ink dark:border-bone bg-lab dark:bg-coal max-h-[420px] overflow-y-auto"
        >
          {results.map((item, i) => (
            <li
              key={`${item.type}-${item.slug}`}
              id={`search-result-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              className={`grid grid-cols-[auto_1fr_auto] cursor-pointer items-baseline gap-3 px-3 py-2 border-b border-dotted border-rule dark:border-rule-dark last:border-b-0 ${
                navigatingUrl === item.url
                  ? "bg-ink/10 dark:bg-bone/10"
                  : i === activeIndex
                    ? "bg-ink/5 dark:bg-bone/5"
                    : "hover:bg-ink/5 dark:hover:bg-bone/5"
              }`}
              onMouseEnter={() => setActiveIndex(i)}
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
              <div className="min-w-0 flex-1">
                <div className="truncate type-mono-strong text-[13px]">
                  {item.type === "comparison" && item.name.includes(" vs ")
                    ? (() => {
                        const [aName, bName] = item.name.split(" vs ");
                        return (
                          <>
                            {aName}
                            <span className="type-display-italic text-scarlet px-1">vs</span>
                            {bName}
                          </>
                        );
                      })()
                    : item.name}
                </div>
                {item.description && (
                  <div className="truncate type-body text-[11px] text-mute dark:text-mute-dark">
                    {item.description}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
