import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { track } from "../lib/analytics";
import type { SearchIndexItem } from "../lib/types";
import { isSafeInternalPath } from "../lib/url";
import { SearchTypeBadge, useSearchIndex } from "./search";

const APPLE_SHORTCUT = "⌘ K";
const subscribeToNothing = () => () => {};
const getShortcut = () => (/Mac/.test(navigator.userAgent) ? APPLE_SHORTCUT : "Ctrl K");
const getServerShortcut = () => APPLE_SHORTCUT;

interface SearchCommandProps {
  showTrigger?: boolean;
}

export default function SearchCommand({ showTrigger = true }: SearchCommandProps) {
  const { loading, failed, load, search, flushZeroResults } = useSearchIndex();
  const shortcut = useSyncExternalStore(subscribeToNothing, getShortcut, getServerShortcut);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchIndexItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [navigatingUrl, setNavigatingUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const id = useId();
  const listboxId = `${id}-command-listbox`;
  const activeId = activeIndex >= 0 ? `${id}-command-result-${activeIndex}` : undefined;

  const openPalette = useCallback(() => {
    if (!returnFocusTo.current && document.activeElement instanceof HTMLElement) {
      returnFocusTo.current = document.activeElement;
    }
    setOpen(true);
    load();
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [load]);

  const closePalette = useCallback(() => {
    flushZeroResults();
    setOpen(false);
    setQuery("");
    setNavigatingUrl(null);
    returnFocusTo.current?.focus();
    returnFocusTo.current = null;
  }, [flushZeroResults]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.key === "Escape" && open) closePalette();

      const dialog = dialogRef.current;
      if (e.key !== "Tab" || !open || !dialog) return;
      const focusable = dialog.querySelectorAll<HTMLElement>("input, button");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const atEdge = document.activeElement === (e.shiftKey ? first : last);
      if (atEdge || !dialog.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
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

  useEffect(() => {
    const items = search(query);
    setResults(items);
    setActiveIndex(items.length > 0 ? 0 : -1);
  }, [query, search]);

  useEffect(() => {
    if (activeIndex >= 0 && listRef.current) {
      const el = listRef.current.children[activeIndex] as HTMLElement | undefined;
      el?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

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
          aria-keyshortcuts="Meta+K Control+K"
          className="group flex h-8 items-center gap-1.5 border-b border-transparent px-1.5 type-mono text-[11px] text-mute hover:border-amber hover:text-ink focus-visible:border-amber focus-visible:text-ink focus-visible:outline-none dark:text-mute-dark dark:hover:text-bone dark:focus-visible:text-bone"
          onClick={openPalette}
        >
          <svg
            aria-hidden="true"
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
          <span className="sr-only sm:not-sr-only">Search</span>
          <kbd
            className="hidden type-mono-strong text-[10px] leading-none text-mute group-hover:text-amber dark:text-mute-dark sm:inline"
            aria-hidden="true"
          >
            {shortcut}
          </kbd>
        </button>
      )}

      {open && (
        <div
          ref={dialogRef}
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
                aria-hidden="true"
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
                onChange={(e) => setQuery(e.target.value)}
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

            <div role="status" aria-live="polite">
              {failed && (
                <div className="px-4 py-5 type-body text-[13px] text-scarlet">
                  Search unavailable
                </div>
              )}

              {!failed && query.trim() && results.length === 0 && !loading && (
                <div className="px-4 py-5 type-body text-[13px] text-mute dark:text-mute-dark">
                  No results
                </div>
              )}
            </div>

            {!query.trim() && !loading && !failed && (
              <div className="px-4 py-5 type-body text-[13px] text-mute dark:text-mute-dark">
                Type a package, category, or comparison.
              </div>
            )}

            {results.length > 0 && (
              <ul
                ref={listRef}
                id={listboxId}
                role="listbox"
                className="max-h-[420px] overflow-y-auto"
              >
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
                      if (e.button !== 0) return;
                      navigate(item.url);
                    }}
                  >
                    <SearchTypeBadge type={item.type} />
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
