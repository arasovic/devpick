import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const collectNpmData = readFileSync("scripts/collect-npm-data.ts", "utf8");
const mainStart = collectNpmData.indexOf("async function main()");
const warmupCall = collectNpmData.indexOf("await warmupDb()", mainStart);
const firstPackageQuery = collectNpmData.indexOf("db.select().from(packages)", mainStart);

assert.notEqual(mainStart, -1);
assert.notEqual(firstPackageQuery, -1);
assert.ok(warmupCall > mainStart);
assert.ok(warmupCall < firstPackageQuery);
