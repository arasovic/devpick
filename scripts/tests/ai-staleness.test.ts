import assert from "node:assert/strict";
import {
  isCategoryContentStale,
  isTextOutdated,
  pickExpired,
  releaseLine,
} from "../lib/ai/ai-staleness";

const now = Date.UTC(2026, 11, 17);
const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

assert.equal(isCategoryContentStale(null, now), true);
assert.equal(isCategoryContentStale(new Date(now - thirtyDaysMs), now), true);
assert.equal(isCategoryContentStale(new Date(now - thirtyDaysMs + 1), now), false);
assert.equal(isCategoryContentStale(new Date(now - 60 * 60 * 1000), now), false);

assert.equal(releaseLine("5.18.2"), "5");
assert.equal(releaseLine("0.54.1"), "0.54");
assert.equal(releaseLine("27.0.0-alpha.0.5.0"), "27");
assert.equal(releaseLine(null), null);

const written = { writtenFor: "5.1.0", latest: "5.9.3", deprecated: null };
const text = "alpha routes requests through middleware.";
assert.equal(isTextOutdated(null, [written]), true);
assert.equal(isTextOutdated(text, [written]), false);
assert.equal(isTextOutdated(text, [written, { ...written, latest: "6.0.0" }]), true);
assert.equal(isTextOutdated(text, [{ ...written, writtenFor: "0.4.9", latest: "0.5.0" }]), true);
assert.equal(isTextOutdated(text, [{ ...written, writtenFor: "0.4.1", latest: "0.4.9" }]), false);
assert.equal(isTextOutdated(text, [{ ...written, writtenFor: null }]), true);
const deprecated = { ...written, deprecated: "Use beta." };
assert.equal(isTextOutdated(text, [deprecated]), true);
assert.equal(isTextOutdated("alpha is deprecated on npm.", [deprecated]), false);
assert.equal(isTextOutdated("alpha is no longer supported.", [deprecated]), false);

const day = 24 * 60 * 60 * 1000;
const aged = (days: number) => ({ days, generatedAt: new Date(now - days * day) });
const recent = [aged(1), aged(89)];
assert.deepEqual(pickExpired(recent, now), []);
assert.deepEqual(
  pickExpired([aged(90), ...recent, { days: 0, generatedAt: null }, aged(120)], now).map(
    (row) => row.days
  ),
  [0, 120, 90]
);
const crowd = Array.from({ length: 884 }, (_, index) => aged(90 + index));
assert.deepEqual(
  pickExpired(crowd, now).map((row) => row.days),
  Array.from({ length: 30 }, (_, index) => 973 - index)
);
