import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SearchIndexItem } from "../../src/lib/types";
import { pickEnterResult } from "../../src/components/search.tsx";

const searchBar = readFileSync("src/components/SearchBar.tsx", "utf8");

assert.match(searchBar, /placeholder="Search packages, categories, comparisons\.\.\."/);
assert.doesNotMatch(searchBar, /Loading search index/);
assert.match(searchBar, /<div ref=\{wrapperRef\} className="relative w-full">/);
assert.match(searchBar, /!wrapperRef\.current\?\.contains\(target\)/);
assert.doesNotMatch(searchBar, /parentElement/);
assert.match(
  searchBar,
  /if \(e\.key === "Enter"\) \{\s*const item = pickEnterResult\(\{ isOpen, query, term, results, activeIndex \}, search\);[\s\S]*?\}\s*if \(!isOpen\) return;/
);
assert.match(searchBar, /onBlur=\{\(\) => \{\s*if \(query === term\) flushZeroResults\(\);\s*\}\}/);
assert.match(searchBar, /if \(e\.button !== 0\) return;/);

const item = (name: string): SearchIndexItem => ({
  type: "package",
  name,
  slug: name,
  url: `/pkg/${name}`,
});
const redux = item("redux");
const zustand = item("zustand");
const zod = item("zod");
const searched: string[] = [];
const search = (term: string) => {
  searched.push(term);
  return term === "zod" ? [zod] : [];
};
const pick = (state: Partial<Parameters<typeof pickEnterResult>[0]>) =>
  pickEnterResult(
    { isOpen: true, query: "re", term: "re", results: [redux, zustand], activeIndex: -1, ...state },
    search
  );

assert.equal(pick({ query: "zod", activeIndex: 1 }), zod);
assert.equal(pick({ isOpen: false, query: "zod", term: "", results: [] }), zod);
assert.equal(pick({ query: "qjx" }), undefined);
assert.deepEqual(searched, ["zod", "zod", "qjx"]);
assert.equal(pick({ activeIndex: 1 }), zustand);
assert.equal(pick({}), redux);
assert.equal(pick({ isOpen: false }), undefined);
assert.deepEqual(searched, ["zod", "zod", "qjx"]);
