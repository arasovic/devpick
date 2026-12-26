import assert from "node:assert/strict";
import { timeAgo } from "../../src/lib/format";

const timeAgoAt = (now: string, date: Date | string) => {
  Date.now = () => Date.parse(now);
  return timeAgo(date);
};

for (const [now, date, expected] of [
  ["2026-03-10T23:59:59Z", "2026-03-10T00:00:00Z", "today"],
  ["2026-03-10T12:00:00Z", "2026-03-10T11:59:59Z", "today"],
  ["2026-03-11T00:01:00Z", "2026-03-10T23:59:00Z", "1d ago"],
  ["2026-03-10T12:00:00Z", "2026-03-12T12:00:00Z", "today"],
  ["2026-03-30T00:00:00Z", "2026-03-01T23:59:59Z", "29d ago"],
  ["2026-03-31T00:00:00Z", "2026-03-01T23:59:59Z", "1mo ago"],
  ["2026-12-25T00:00:00Z", "2025-12-31T00:00:00Z", "11mo ago"],
  ["2026-12-26T00:00:00Z", "2025-12-31T00:00:00Z", "1y ago"],
]) {
  assert.equal(timeAgoAt(now, date), expected, `${date} at ${now}`);
  assert.equal(timeAgoAt(now, new Date(date)), expected, `${date} at ${now}`);
}
