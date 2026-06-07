export interface PackageWithStats {
  id: number;
  name: string;
  displayName: string | null;
  description: string | null;
  latestVersion: string | null;
  license: string | null;
  homepage: string | null;
  repositoryUrl: string | null;
  unpackedSize: number | null;
  deprecated: string | null;
  firstPublished: Date | null;
  lastPublished: Date | null;
  github: {
    stars: number | null;
    forks: number | null;
    openIssues: number | null;
    lastPush: Date | null;
    language: string | null;
    topics: string[] | null;
    archived: boolean | null;
  } | null;
  bundle: {
    minSizeBytes: number | null;
    gzipSizeBytes: number | null;
    installSizeBytes: number | null;
    dependencyCount: number | null;
    source: string | null;
  } | null;
  ai: {
    summary: string | null;
    whenToUse: string | null;
    whenNotToUse: string | null;
  } | null;
  categories: { slug: string; name: string }[];
  weeklyDownloads: number | null;
}

export interface PackagePageData extends PackageWithStats {
  relatedComparisons: {
    slug: string;
    otherPackageName: string;
    otherStars: number;
    otherWeekly: number;
  }[];
}

export interface ComparisonCriterion {
  a: string;
  b: string;
  winner: "a" | "b" | "tie";
}

export interface ComparisonPageData {
  slug: string;
  verdictText: string | null;
  criteria: Record<string, ComparisonCriterion> | null;
  packageA: PackageWithStats;
  packageB: PackageWithStats;
  generatedAt: string | null;
  createdAt: string | null;
}

export interface CategoryPageData {
  slug: string;
  name: string;
  description: string | null;
  packages: PackageWithStats[];
  comparisons: {
    slug: string;
    packageAName: string;
    packageBName: string;
    totalStars: number;
    totalDownloads: number;
  }[];
}

export interface SearchIndexItem {
  type: "package" | "category" | "comparison";
  name: string;
  description?: string;
  slug: string;
  url: string;
}

export interface MonthlyDownloadPoint {
  month: string;
  downloads: number;
}

export interface TopComparisonData {
  slug: string;
  packageAName: string;
  packageBName: string;
  totalDownloads: number;
  totalStars: number;
}

export interface TopPackageData {
  name: string;
  weeklyDownloads: number;
  stars: number;
  deprecated: string | null;
  archived: boolean;
  lastPublished: Date | string | null;
  description: string | null;
}

export interface HomePageData {
  popularComparisons: TopComparisonData[];
  popularPackages: TopPackageData[];
  categories: {
    slug: string;
    name: string;
    packageCount: number;
  }[];
  stats: {
    packageCount: number;
    comparisonCount: number;
    categoryCount: number;
  };
}
