import { useState, useEffect, useRef, useCallback } from "react";
import Fuse from "fuse.js";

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
  package: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  category: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  comparison: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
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
  }, []);

  const handleChange = (value: string) => {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(value), 150);
  };

  const navigate = (url: string) => {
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
    <div className="relative w-full max-w-xl">
      <div className="relative">
        <svg
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400 dark:text-zinc-500"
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
          placeholder={isLoading ? "Loading search index..." : "Search packages, categories, comparisons..."}
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          className="w-full rounded-xl border border-stone-300 bg-white py-3 pl-12 pr-4 font-mono text-sm outline-none transition-all placeholder:text-stone-400 focus:border-accent-500 focus:ring-2 focus:ring-accent-500/20 dark:border-zinc-700 dark:bg-surface-900 dark:placeholder:text-zinc-500 dark:focus:border-accent-400 dark:focus:ring-accent-400/20"
        />
      </div>

      {fetchError && (
        <p className="mt-2 text-center text-sm text-red-500 dark:text-red-400">
          Search unavailable
        </p>
      )}

      {isOpen && results.length > 0 && (
        <ul
          ref={listRef}
          id="search-listbox"
          role="listbox"
          className="absolute z-50 mt-2 w-full overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-surface-900"
        >
          {results.map((item, i) => (
            <li
              key={`${item.type}-${item.slug}`}
              id={`search-result-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              className={`flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors ${
                navigatingUrl === item.url
                  ? "bg-accent-500/10 opacity-70"
                  : i === activeIndex
                    ? "bg-stone-100 dark:bg-zinc-800"
                    : "hover:bg-stone-50 dark:hover:bg-zinc-800/50"
              }`}
              onMouseEnter={() => setActiveIndex(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                navigate(item.url);
              }}
            >
              <span
                className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${TYPE_COLORS[item.type]}`}
              >
                {TYPE_LABELS[item.type]}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-sm font-medium">
                  {item.name}
                </div>
                {item.description && (
                  <div className="truncate text-xs text-stone-500 dark:text-zinc-400">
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
