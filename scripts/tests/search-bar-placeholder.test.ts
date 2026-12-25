import assert from "node:assert/strict";
import type { SearchIndexItem } from "../../src/lib/types";
import { pickEnterResult } from "../../src/components/search.tsx";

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
