export interface DownloadDay {
  day: string;
  downloads: number;
}

export interface MonthlyDownloadTotal {
  month: string;
  downloads: number;
}

export interface DownloadRange {
  start: string;
  end: string;
}

export interface DownloadCoverage {
  complete: boolean;
  expectedDays: number;
  receivedDays: number;
  firstDay: string | null;
  lastDay: string | null;
}

export interface DownloadCollectionCoverage {
  packageCount: number;
  dailyComplete: number;
  monthlyComplete: number;
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function shiftUtcDate(date: Date, days: number): Date {
  const shifted = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
}

function getRangeDayCount(range: DownloadRange): number {
  const start = new Date(`${range.start}T00:00:00.000Z`).getTime();
  const end = new Date(`${range.end}T00:00:00.000Z`).getTime();
  return Math.floor((end - start) / 86_400_000) + 1;
}

function getDaysInMonth(month: string): number {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}

export function getLastCompletedMonthlyDownloadRange(referenceDate = new Date()): DownloadRange {
  const currentMonth = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), 1)
  );
  const start = new Date(
    Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() - 12, 1)
  );
  const end = new Date(Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth(), 0));

  return {
    start: formatDate(start),
    end: formatDate(end),
  };
}

export function getLastYearDownloadRange(referenceDate = new Date()): DownloadRange {
  return {
    start: formatDate(shiftUtcDate(referenceDate, -365)),
    end: formatDate(shiftUtcDate(referenceDate, -1)),
  };
}

export function getCombinedDownloadRange(a: DownloadRange, b: DownloadRange): DownloadRange {
  return {
    start: a.start < b.start ? a.start : b.start,
    end: a.end > b.end ? a.end : b.end,
  };
}

export function sliceDownloadRange(rows: DownloadDay[], range: DownloadRange): DownloadDay[] {
  return rows.filter((row) => row.day >= range.start && row.day <= range.end);
}

export function assessDownloadCoverage(
  rows: DownloadDay[],
  range: DownloadRange
): DownloadCoverage {
  const expectedDays = getRangeDayCount(range);
  const rangeStart = new Date(`${range.start}T00:00:00.000Z`);
  const validRows = rows.every(
    (row) =>
      /^\d{4}-\d{2}-\d{2}$/.test(row.day) && Number.isInteger(row.downloads) && row.downloads >= 0
  );
  const exactSequence = rows.every(
    (row, index) => row.day === formatDate(shiftUtcDate(rangeStart, index))
  );

  return {
    complete: validRows && exactSequence && rows.length === expectedDays,
    expectedDays,
    receivedDays: rows.length,
    firstDay: rows[0]?.day ?? null,
    lastDay: rows.at(-1)?.day ?? null,
  };
}

export function getDownloadCollectionFailure(coverage: DownloadCollectionCoverage): string | null {
  if (
    coverage.dailyComplete === coverage.packageCount &&
    coverage.monthlyComplete === coverage.packageCount
  ) {
    return null;
  }

  return `Download coverage incomplete: daily ${coverage.dailyComplete}/${coverage.packageCount}, monthly ${coverage.monthlyComplete}/${coverage.packageCount}`;
}

export function aggregateCompleteMonthlyDownloads(daily: DownloadDay[]): MonthlyDownloadTotal[] {
  const monthMap = new Map<string, { downloads: number; days: Set<string> }>();

  for (const row of daily) {
    const month = row.day.substring(0, 7) + "-01";
    const current = monthMap.get(month) ?? { downloads: 0, days: new Set<string>() };
    current.downloads += row.downloads;
    current.days.add(row.day);
    monthMap.set(month, current);
  }

  return Array.from(monthMap.entries())
    .filter(([month, total]) => total.days.size === getDaysInMonth(month))
    .map(([month, total]) => ({
      month,
      downloads: total.downloads,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export const NPM_BULK_DOWNLOAD_MAX_PACKAGES = 128;
export const NPM_BULK_DOWNLOAD_MAX_DAYS = 365;

export type BulkDownloadResponse = Record<string, DownloadDay[] | null>;

export function splitDownloadRange(
  range: DownloadRange,
  maxDays = NPM_BULK_DOWNLOAD_MAX_DAYS
): DownloadRange[] {
  const chunks: DownloadRange[] = [];
  let start = new Date(`${range.start}T00:00:00.000Z`);

  while (formatDate(start) <= range.end) {
    const end = formatDate(shiftUtcDate(start, maxDays - 1));
    chunks.push({ start: formatDate(start), end: end < range.end ? end : range.end });
    start = shiftUtcDate(start, maxDays);
  }

  return chunks;
}

export function planDownloadRequests(names: readonly string[]): {
  bulkBatches: string[][];
  singleNames: string[];
} {
  const unscoped = names.filter((name) => !name.startsWith("@"));
  if (unscoped.length < 2) return { bulkBatches: [], singleNames: [...names] };

  const batchCount = Math.ceil(unscoped.length / NPM_BULK_DOWNLOAD_MAX_PACKAGES);
  const batchSize = Math.ceil(unscoped.length / batchCount);
  const bulkBatches = Array.from({ length: batchCount }, (_, index) =>
    unscoped.slice(index * batchSize, (index + 1) * batchSize)
  );

  return { bulkBatches, singleNames: names.filter((name) => name.startsWith("@")) };
}

export function mergeBulkDownloads(
  names: readonly string[],
  responses: readonly BulkDownloadResponse[]
): Map<string, DownloadDay[] | Error> {
  return new Map(
    names.map((name): [string, DownloadDay[] | Error] => {
      const parts = responses.map((response) =>
        Object.hasOwn(response, name) ? response[name] : null
      );
      if (parts.some((part) => part == null)) {
        return [name, new Error(`npm bulk downloads missing for ${name}`)];
      }
      return [name, parts.flatMap((part) => part ?? [])];
    })
  );
}
