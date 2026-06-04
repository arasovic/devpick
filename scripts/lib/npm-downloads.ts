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

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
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
