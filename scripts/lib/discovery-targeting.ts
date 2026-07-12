export const MAX_PACKAGES_PER_CATEGORY = 12;
export const DEFAULT_DISCOVERY_CATEGORY_BUDGET = 12;
export const DEFAULT_DISCOVERY_DETAIL_BUDGET = 60;
export const MAX_DISCOVERY_SEARCH_TERMS_PER_CATEGORY = 2;

export interface DiscoveryCategorySignal {
  id: number;
  slug: string;
  name: string;
  packageCount: number;
  adoptionDownloads: number;
  searchTerms: string[];
}

export interface DiscoveryTarget extends DiscoveryCategorySignal {
  availableSlots: number;
  selection: "priority" | "exploration";
}

export interface DiscoverySearchTask {
  categorySlug: string;
  term: string;
}

export interface DiscoveryTargetPlan {
  targets: DiscoveryTarget[];
  searchTasks: DiscoverySearchTask[];
  skippedFull: string[];
  skippedMissingTerms: string[];
}

export interface DiscoveryOptions {
  dryRun: boolean;
  maxCandidates: number;
  categoryBudget: number;
  detailBudget: number;
  singleCategory: string | null;
}

function parsePositiveInteger(value: string | undefined, flag: string): number {
  const parsed = value && /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${flag} must be a positive integer`);
  }
  return parsed;
}

export function parseDiscoveryOptions(args: string[]): DiscoveryOptions {
  const options: DiscoveryOptions = {
    dryRun: false,
    maxCandidates: 30,
    categoryBudget: DEFAULT_DISCOVERY_CATEGORY_BUDGET,
    detailBudget: DEFAULT_DISCOVERY_DETAIL_BUDGET,
    singleCategory: null,
  };
  const seen = new Set<string>();

  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === "--" && index === 0) continue;
    if (seen.has(flag)) throw new Error(`Duplicate discovery option: ${flag}`);
    seen.add(flag);

    if (flag === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (flag === "--max") {
      options.maxCandidates = parsePositiveInteger(args[++index], flag);
      continue;
    }
    if (flag === "--category-budget") {
      options.categoryBudget = parsePositiveInteger(args[++index], flag);
      continue;
    }
    if (flag === "--detail-budget") {
      options.detailBudget = parsePositiveInteger(args[++index], flag);
      continue;
    }
    if (flag === "--category") {
      const category = args[++index];
      if (!category || category.startsWith("--")) {
        throw new Error("--category requires a category slug");
      }
      options.singleCategory = category;
      continue;
    }
    throw new Error(`Unknown discovery option: ${flag}`);
  }

  return options;
}

export function findCompleteAdoptionWindow(
  dayCoverage: { day: string; packageCount: number }[],
  expectedPackageCount: number,
  windowDays = 7
): { startDate: string; endDate: string } | null {
  if (expectedPackageCount < 1 || windowDays < 1) return null;
  const coverage = new Map(dayCoverage.map((row) => [row.day, row.packageCount]));
  const endDates = [...coverage.keys()].sort().reverse();

  for (const endDate of endDates) {
    const end = new Date(`${endDate}T00:00:00.000Z`);
    let complete = true;
    for (let offset = 0; offset < windowDays; offset++) {
      const day = new Date(end);
      day.setUTCDate(day.getUTCDate() - offset);
      if ((coverage.get(day.toISOString().slice(0, 10)) ?? 0) < expectedPackageCount) {
        complete = false;
        break;
      }
    }
    if (complete) {
      const start = new Date(end);
      start.setUTCDate(start.getUTCDate() - windowDays + 1);
      return { startDate: start.toISOString().slice(0, 10), endDate };
    }
  }

  return null;
}

export function calculateCategoryGrowthProjection(
  existingPackages: number,
  candidateCount: number
): { additions: number; comparisons: number } {
  const additions = Math.min(
    Math.max(candidateCount, 0),
    Math.max(MAX_PACKAGES_PER_CATEGORY - existingPackages, 0)
  );
  return {
    additions,
    comparisons: additions * existingPackages + (additions * (additions - 1)) / 2,
  };
}

function getWeekCursor(weekId: string): number {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekId);
  if (!match) throw new Error(`Invalid ISO week id: ${weekId}`);
  return Number(match[1]) * 53 + Number(match[2]);
}

export function createDiscoveryTargetPlan(
  categories: DiscoveryCategorySignal[],
  categoryBudget: number,
  singleCategory: string | null,
  weekId: string
): DiscoveryTargetPlan {
  const sortedCategories = [...categories].sort((left, right) => {
    if (left.packageCount !== right.packageCount) {
      return left.packageCount - right.packageCount;
    }
    if (left.adoptionDownloads !== right.adoptionDownloads) {
      return right.adoptionDownloads - left.adoptionDownloads;
    }
    return left.slug.localeCompare(right.slug);
  });

  const selectedPool = singleCategory
    ? sortedCategories.filter((category) => category.slug === singleCategory)
    : sortedCategories;

  if (singleCategory && selectedPool.length === 0) {
    throw new Error(`Category "${singleCategory}" not found`);
  }

  const skippedFull = selectedPool
    .filter((category) => category.packageCount >= MAX_PACKAGES_PER_CATEGORY)
    .map((category) => category.slug);
  const skippedMissingTerms = selectedPool
    .filter((category) => category.searchTerms.length === 0)
    .map((category) => category.slug);
  const eligible = selectedPool.filter(
    (category) =>
      category.packageCount < MAX_PACKAGES_PER_CATEGORY && category.searchTerms.length > 0
  );

  if (singleCategory && skippedFull.length > 0) {
    throw new Error(
      `Category "${singleCategory}" is full (${MAX_PACKAGES_PER_CATEGORY}/${MAX_PACKAGES_PER_CATEGORY})`
    );
  }
  if (singleCategory && skippedMissingTerms.length > 0) {
    throw new Error(`Category "${singleCategory}" has no search terms`);
  }

  const targetSignals = singleCategory
    ? eligible.slice(0, 1).map((category) => ({ category, selection: "priority" as const }))
    : (() => {
        const priorityBudget = Math.min(eligible.length, Math.ceil(categoryBudget * 0.75));
        const priority = eligible.slice(0, priorityBudget);
        const prioritySlugs = new Set(priority.map((category) => category.slug));
        const explorationOrder = [...eligible].sort((left, right) =>
          left.slug.localeCompare(right.slug)
        );
        const explorationBudget = Math.min(
          categoryBudget - priority.length,
          explorationOrder.length - priority.length
        );
        const explorationStart =
          explorationOrder.length === 0
            ? 0
            : (getWeekCursor(weekId) * Math.max(explorationBudget, 1)) % explorationOrder.length;
        const exploration: DiscoveryCategorySignal[] = [];
        for (
          let offset = 0;
          offset < explorationOrder.length && exploration.length < explorationBudget;
          offset++
        ) {
          const category = explorationOrder[(explorationStart + offset) % explorationOrder.length];
          if (!prioritySlugs.has(category.slug)) exploration.push(category);
        }
        return [
          ...priority.map((category) => ({ category, selection: "priority" as const })),
          ...exploration.map((category) => ({ category, selection: "exploration" as const })),
        ];
      })();
  const targets = targetSignals.map(({ category, selection }) => ({
    ...category,
    availableSlots: MAX_PACKAGES_PER_CATEGORY - category.packageCount,
    selection,
  }));
  const searchTasks = targets.flatMap((category) =>
    category.searchTerms
      .slice(0, MAX_DISCOVERY_SEARCH_TERMS_PER_CATEGORY)
      .map((term) => ({ categorySlug: category.slug, term }))
  );

  return { targets, searchTasks, skippedFull, skippedMissingTerms };
}

export function roundRobinByCategory<T extends { name: string }>(
  categoryOrder: string[],
  queues: Map<string, T[]>
): Array<T & { sourceCategories: string[] }> {
  const positions = new Map(categoryOrder.map((category) => [category, 0]));
  const sources = new Map<string, string[]>();
  for (const category of categoryOrder) {
    for (const candidate of queues.get(category) ?? []) {
      const candidateSources = sources.get(candidate.name) ?? [];
      if (!candidateSources.includes(category)) candidateSources.push(category);
      sources.set(candidate.name, candidateSources);
    }
  }
  const seen = new Set<string>();
  const ordered: Array<T & { sourceCategories: string[] }> = [];
  let addedInPass = true;

  while (addedInPass) {
    addedInPass = false;
    for (const category of categoryOrder) {
      const queue = queues.get(category) ?? [];
      let position = positions.get(category) ?? 0;
      while (position < queue.length && seen.has(queue[position].name)) position++;
      positions.set(category, position + 1);
      if (position >= queue.length) continue;
      const candidate = queue[position];
      seen.add(candidate.name);
      ordered.push({ ...candidate, sourceCategories: sources.get(candidate.name) ?? [category] });
      addedInPass = true;
    }
  }

  return ordered;
}
