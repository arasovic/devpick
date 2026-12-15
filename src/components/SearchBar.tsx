import { useState, useEffect, useRef } from "react";
import { track } from "../lib/analytics";
import type { SearchIndexItem } from "../lib/types";
import { isSafeInternalPath } from "../lib/url";
import { pickEnterResult, SearchTypeBadge, useSearchIndex } from "./search";

export default function SearchBar() {
  const { failed, load, search, flushZeroResults } = useSearchIndex();
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<SearchIndexItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isOpen, setIsOpen] = useState(false);
  const [navigatingUrl, setNavigatingUrl] = useState<string | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    load();
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) {
      setQuery(initialQuery);
      setTerm(initialQuery);
      inputRef.current?.focus();
    }
  }, [load]);

  useEffect(() => {
    const items = search(term);
    setResults(items);
    setActiveIndex(-1);
    setIsOpen(items.length > 0);
  }, [term, search]);

  const handleChange = (value: string) => {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setTerm(value), 150);
  };

  const navigate = (url: string) => {
    if (!isSafeInternalPath(url)) return;
    track("search", { q: query, results: results.length, to: url });
    setNavigatingUrl(url);
    window.location.href = url;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      const item = pickEnterResult({ isOpen, query, term, results, activeIndex }, search);
      if (item) {
        e.preventDefault();
        navigate(item.url);
      }
      return;
    }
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
      if (!wrapperRef.current?.contains(target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const activeId = activeIndex >= 0 ? `search-result-${activeIndex}` : undefined;

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div className="relative">
        <svg
          aria-hidden="true"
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
          placeholder="Search packages, categories, comparisons..."
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          onBlur={() => {
            if (query === term) flushZeroResults();
          }}
          className="w-full border border-rule-strong bg-transparent py-3 pl-12 pr-4 type-mono text-[13px] outline-none placeholder:text-mute dark:placeholder:text-mute-dark focus:border-amber dark:border-bone dark:focus:border-amber"
        />
      </div>

      {failed && <p className="mt-2 text-center text-sm text-scarlet">Search unavailable</p>}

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
                if (e.button !== 0) return;
                navigate(item.url);
              }}
            >
              <SearchTypeBadge type={item.type} />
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
