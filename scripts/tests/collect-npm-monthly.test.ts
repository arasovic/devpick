import assert from "node:assert/strict";
import {
  aggregateCompleteMonthlyDownloads,
  getLastCompletedMonthlyDownloadRange,
} from "../lib/collect/npm-downloads";

function monthDays(month: string, downloads: number) {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

  return Array.from({ length: days }, (_, index) => ({
    day: `${month}-${String(index + 1).padStart(2, "0")}`,
    downloads,
  }));
}

assert.deepEqual(getLastCompletedMonthlyDownloadRange(new Date("2026-06-04T12:00:00.000Z")), {
  start: "2025-06-01",
  end: "2026-05-31",
});

assert.deepEqual(getLastCompletedMonthlyDownloadRange(new Date("2026-01-15T12:00:00.000Z")), {
  start: "2025-01-01",
  end: "2025-12-31",
});

assert.deepEqual(
  aggregateCompleteMonthlyDownloads([
    ...monthDays("2026-04", 10).slice(0, 29),
    ...monthDays("2026-05", 10),
    { day: "2026-06-01", downloads: 100 },
    { day: "2026-06-02", downloads: 100 },
  ]),
  [{ month: "2026-05-01", downloads: 310 }]
);
