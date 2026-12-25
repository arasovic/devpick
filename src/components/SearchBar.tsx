import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { pickEnterResult, SearchTypeBadge, subscribeToNothing, useSearch } from "./search";

const getInitialQuery = () => new URLSearchParams(window.location.search).get("q") ?? "";
const getServerInitialQuery = () => "";

export default function SearchBar() {
  const initialQuery = useSyncExternalStore(
    subscribeToNothing,
    getInitialQuery,
    getServerInitialQuery
  );
  const [typedQuery, setTypedQuery] = useState<string | null>(null);
  const [typedTerm, setTypedTerm] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const query = typedQuery ?? initialQuery;
  const term = typedTerm ?? initialQuery;
  const {
    failed,
    load,
    results,
    activeIndex,
    navigatingUrl,
    listRef,
    searchNow,
    resetSelection,
    moveActive,
    navigate,
    optionProps,
    flushZeroResults,
  } = useSearch({ query, term, firstActive: -1 });
  const isOpen = open && results.length > 0;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialQuery) inputRef.current?.focus();
  }, [initialQuery]);

  const handleChange = (value: string) => {
    setTypedQuery(value);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setTypedTerm(value);
      setOpen(true);
      resetSelection();
    }, 150);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      const item = pickEnterResult({ isOpen, query, term, results, activeIndex }, searchNow);
      if (item) {
        e.preventDefault();
        navigate(item.url);
      }
      return;
    }
    if (!isOpen) return;

    if (e.key === "Escape") {
      setOpen(false);
      resetSelection();
      return;
    }
    moveActive(e);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!wrapperRef.current?.contains(target)) {
        setOpen(false);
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
          onFocus={() => setOpen(true)}
          onBlur={() => {
            if (query === term) flushZeroResults();
          }}
          className="w-full border border-rule-strong bg-transparent py-3 pl-12 pr-4 type-mono text-[13px] outline-none placeholder:text-mute dark:placeholder:text-mute-dark focus:border-amber dark:border-bone dark:focus:border-amber"
        />
      </div>

      {failed && <p className="mt-2 text-center text-sm text-scarlet">Search unavailable</p>}

      {isOpen && (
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
              className={`grid grid-cols-[auto_1fr_auto] cursor-pointer items-baseline gap-3 px-3 py-2 border-b border-dotted border-rule dark:border-rule-dark last:border-b-0 ${
                navigatingUrl === item.url
                  ? "bg-ink/10 dark:bg-bone/10"
                  : i === activeIndex
                    ? "bg-ink/5 dark:bg-bone/5"
                    : "hover:bg-ink/5 dark:hover:bg-bone/5"
              }`}
              {...optionProps(item, i)}
            >
              <SearchTypeBadge type={item.type} />
              <div className="min-w-0 flex-1">
                <div className="truncate type-mono-strong text-[13px]">
                  {item.type === "comparison" && item.name.includes(" vs ")
                    ? (() => {
                        const [aName, bName] = item.name.split(" vs ");
                        return (
                          <>
                            {aName} <span className="type-display-italic text-scarlet">vs</span>{" "}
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
