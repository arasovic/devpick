import type { getBundleSizeDisplay } from "../../../src/lib/format";
import type { ComparisonCriterion } from "../../../src/lib/types";
import type { PackageStatus } from "../../../src/lib/status";
import type {
  ComparePackagesInput,
  GetPackageDetailsInput,
  GetPackageStatsInput,
  GetTrendingInput,
  SearchPackagesInput,
} from "./schemas";

export interface McpPackageSummary {
  name: string;
  displayName: string | null;
  slug: string;
  description: string | null;
  latestVersion: string | null;
  weeklyDownloads: number;
  githubStars: number | null;
  bundleGzipBytes: number | null;
  bundleRawBytes: number | null;
  size: ReturnType<typeof getBundleSizeDisplay>;
  status: PackageStatus;
  url: string;
}

export interface McpMonthlyDownload {
  month: string;
  downloads: number;
}

export interface McpPackageStats extends McpPackageSummary {
  firstPublished: string | null;
  lastPublished: string | null;
  githubLastPush: string | null;
  deprecated: string | null;
  archived: boolean | null;
  monthlyDownloads: McpMonthlyDownload[];
}

export interface McpRelatedComparison {
  slug: string;
  packageAName: string;
  packageBName: string;
  url: string;
}

export interface McpPackageDetails extends McpPackageStats {
  ai: {
    summary: string | null;
    whenToUse: string | null;
    whenNotToUse: string | null;
  } | null;
  categories: { slug: string; name: string }[];
  relatedComparisons: McpRelatedComparison[];
}

export interface McpComparisonResult {
  comparisonAvailable: boolean;
  slug: string;
  url: string | null;
  verdictText: string | null;
  generatedAt: string | null;
  criteria: Record<string, ComparisonCriterion> | null;
  packageA: McpPackageSummary;
  packageB: McpPackageSummary;
}

export interface McpDataSource {
  searchPackages(input: SearchPackagesInput): Promise<McpPackageSummary[]>;
  comparePackages(input: ComparePackagesInput): Promise<McpComparisonResult>;
  getPackageStats(input: GetPackageStatsInput): Promise<McpPackageStats>;
  getTrending(input: GetTrendingInput): Promise<McpPackageSummary[]>;
  getPackageDetails(input: GetPackageDetailsInput): Promise<McpPackageDetails>;
}
