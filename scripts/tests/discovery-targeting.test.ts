import assert from "node:assert/strict";
import {
  DEFAULT_DISCOVERY_CATEGORY_BUDGET,
  DEFAULT_DISCOVERY_DETAIL_BUDGET,
  MAX_DISCOVERY_SEARCH_TERMS_PER_CATEGORY,
  MAX_PACKAGES_PER_CATEGORY,
  calculateCategoryGrowthProjection,
  createDiscoveryTargetPlan,
  findCompleteAdoptionWindow,
  parseDiscoveryOptions,
  roundRobinByCategory,
  type DiscoveryCategorySignal,
} from "../lib/discovery/discovery-targeting";

const category = (
  slug: string,
  packageCount: number,
  adoptionDownloads: number,
  searchTerms = [`${slug} first`, `${slug} second`]
): DiscoveryCategorySignal => ({
  id: slug.length,
  slug,
  name: slug,
  packageCount,
  adoptionDownloads,
  searchTerms,
});

const signals = [
  category("full", 12, 999_000),
  category("single", 1, 10),
  category("high-adoption", 3, 900),
  category("low-adoption", 3, 100),
  category("higher-coverage", 4, 10_000),
  category("missing", 2, 500, []),
];

const plan = createDiscoveryTargetPlan(signals, 3, null, "2026-W29");
assert.deepEqual(
  plan.targets.map((target) => target.slug),
  ["single", "high-adoption", "low-adoption"]
);
assert.equal(plan.searchTasks.length, 6);
assert.deepEqual(plan.skippedFull, ["full"]);
assert.deepEqual(plan.skippedMissingTerms, ["missing"]);
assert.equal(plan.targets[0].availableSlots, 11);

const permutedPlan = createDiscoveryTargetPlan([...signals].reverse(), 3, null, "2026-W29");
assert.deepEqual(permutedPlan, plan);

const singlePlan = createDiscoveryTargetPlan(signals, 99, "low-adoption", "2026-W29");
assert.deepEqual(
  singlePlan.targets.map((target) => target.slug),
  ["low-adoption"]
);
assert.equal(singlePlan.searchTasks.length, 2);

assert.throws(() => createDiscoveryTargetPlan(signals, 1, "unknown", "2026-W29"), /not found/);
assert.throws(() => createDiscoveryTargetPlan(signals, 1, "full", "2026-W29"), /is full/);
assert.throws(
  () => createDiscoveryTargetPlan(signals, 1, "missing", "2026-W29"),
  /has no search terms/
);

const rotatingSignals = Array.from({ length: 20 }, (_, index) =>
  category(`category-${String(index).padStart(2, "0")}`, 4, 20 - index)
);
const seenRotatingTargets = new Set<string>();
for (let week = 1; week <= 7; week++) {
  const changingSignals = rotatingSignals.map((signal, index) => ({
    ...signal,
    adoptionDownloads: (index + week * 7) % rotatingSignals.length,
  }));
  const rotatingPlan = createDiscoveryTargetPlan(
    changingSignals,
    12,
    null,
    `2026-W${String(week).padStart(2, "0")}`
  );
  for (const target of rotatingPlan.targets) {
    seenRotatingTargets.add(target.slug);
  }
}
assert.equal(seenRotatingTargets.size, rotatingSignals.length);

const extraTermsPlan = createDiscoveryTargetPlan(
  [category("extra-terms", 1, 1, ["one", "two", "three"])],
  1,
  null,
  "2026-W29"
);
assert.equal(extraTermsPlan.searchTasks.length, MAX_DISCOVERY_SEARCH_TERMS_PER_CATEGORY);

assert.deepEqual(parseDiscoveryOptions([]), {
  dryRun: false,
  maxCandidates: 30,
  categoryBudget: DEFAULT_DISCOVERY_CATEGORY_BUDGET,
  detailBudget: DEFAULT_DISCOVERY_DETAIL_BUDGET,
  singleCategory: null,
});
assert.deepEqual(
  parseDiscoveryOptions([
    "--dry-run",
    "--max",
    "5",
    "--category-budget",
    "4",
    "--detail-budget",
    "20",
    "--category",
    "queue",
  ]),
  {
    dryRun: true,
    maxCandidates: 5,
    categoryBudget: 4,
    detailBudget: 20,
    singleCategory: "queue",
  }
);
for (const args of [
  ["--max", "0"],
  ["--max", "NaN"],
  ["--category-budget", "-1"],
  ["--detail-budget", "2.5"],
  ["--detail-budget", "9".repeat(400)],
  ["--category"],
  ["--catagory", "queue"],
  ["--dry-run", "--dry-run"],
  ["queue"],
]) {
  assert.throws(() => parseDiscoveryOptions(args));
}

const roundRobin = roundRobinByCategory(
  ["a", "b", "c"],
  new Map([
    ["a", [{ name: "shared" }, { name: "a2" }, { name: "a3" }]],
    ["b", [{ name: "shared" }, { name: "b2" }]],
    ["c", [{ name: "c1" }]],
  ])
);
assert.deepEqual(
  roundRobin.map((candidate) => candidate.name),
  ["shared", "b2", "c1", "a2", "a3"]
);
assert.deepEqual(roundRobin[0].sourceCategories, ["a", "b"]);
assert.equal(MAX_PACKAGES_PER_CATEGORY, 12);
assert.deepEqual(calculateCategoryGrowthProjection(3, 5), { additions: 5, comparisons: 25 });
assert.deepEqual(calculateCategoryGrowthProjection(11, 5), { additions: 1, comparisons: 11 });

assert.deepEqual(
  findCompleteAdoptionWindow(
    [
      { day: "2026-07-12", packageCount: 2 },
      ...Array.from({ length: 7 }, (_, index) => ({
        day: `2026-07-${String(11 - index).padStart(2, "0")}`,
        packageCount: 3,
      })),
    ],
    3
  ),
  { startDate: "2026-07-05", endDate: "2026-07-11" }
);
assert.equal(findCompleteAdoptionWindow([{ day: "2026-07-11", packageCount: 2 }], 3), null);
