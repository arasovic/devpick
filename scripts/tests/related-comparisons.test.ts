import assert from "node:assert/strict";
import { createRelatedComparisonsLookup } from "../../src/lib/related-comparisons";

const downloads: Record<string, number | null> = {
  redux: 100,
  zustand: 50,
  jotai: 10,
  mobx: 10,
  immer: 1,
  recoil: 0,
  valtio: null,
};

const comparison = (slug: string, aName: string, bName: string) => ({
  slug,
  packageA: { name: aName, weeklyDownloads: downloads[aName] },
  packageB: { name: bName, weeklyDownloads: downloads[bName] },
});

const target = comparison("redux-vs-zustand", "redux", "zustand");
const stateComparisons = [
  target,
  comparison("zustand-vs-redux", "zustand", "redux"),
  comparison("mobx-vs-redux", "mobx", "redux"),
  comparison("jotai-vs-redux", "jotai", "redux"),
  comparison("jotai-vs-zustand", "jotai", "zustand"),
  comparison("immer-vs-redux", "immer", "redux"),
  comparison("redux-vs-valtio", "redux", "valtio"),
  comparison("recoil-vs-redux", "recoil", "redux"),
  comparison("jotai-vs-mobx", "jotai", "mobx"),
];

assert.deepEqual(createRelatedComparisonsLookup(stateComparisons)(target), [
  { slug: "zustand-vs-redux", aName: "zustand", bName: "redux" },
  { slug: "jotai-vs-redux", aName: "jotai", bName: "redux" },
  { slug: "mobx-vs-redux", aName: "mobx", bName: "redux" },
  { slug: "immer-vs-redux", aName: "immer", bName: "redux" },
  { slug: "recoil-vs-redux", aName: "recoil", bName: "redux" },
  { slug: "redux-vs-valtio", aName: "redux", bName: "valtio" },
  { slug: "jotai-vs-zustand", aName: "jotai", bName: "zustand" },
]);

const hubComparisons = Array.from({ length: 10 }, (_, index) => {
  const name = `pkg${index}`;
  return {
    slug: `${name}-vs-react`,
    packageA: { name, weeklyDownloads: 10 - index },
    packageB: { name: "react", weeklyDownloads: 1000 },
  };
});

assert.deepEqual(
  createRelatedComparisonsLookup(hubComparisons)(hubComparisons[9]).map(({ slug }) => slug),
  [
    "pkg0-vs-react",
    "pkg1-vs-react",
    "pkg2-vs-react",
    "pkg3-vs-react",
    "pkg4-vs-react",
    "pkg5-vs-react",
    "pkg6-vs-react",
    "pkg7-vs-react",
  ]
);
