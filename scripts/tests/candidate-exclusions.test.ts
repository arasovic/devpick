import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCandidateExclusionSets, loadBlocklist } from "../lib/discovery/candidate-exclusions";

const { candidateNames, blockedNames } = buildCandidateExclusionSets(
  [
    { name: "pending-package", status: "pending" },
    { name: "evaluated-package", status: "evaluated" },
    { name: "approved-unmerged-package", status: "approved" },
    { name: "rejected-package", status: "rejected" },
    { name: "blocked-package", status: "blocklisted" },
  ],
  ["file-blocked-package"]
);

assert.deepEqual([...candidateNames].sort(), [
  "approved-unmerged-package",
  "blocked-package",
  "evaluated-package",
  "pending-package",
  "rejected-package",
]);
assert.deepEqual([...blockedNames].sort(), [
  "blocked-package",
  "file-blocked-package",
  "rejected-package",
]);

const discoverySource = readFileSync("scripts/discover-packages.ts", "utf8");
assert.match(
  discoverySource,
  /buildCandidateExclusionSets\(\s*existingCandidates,\s*fileBlocklist\s*\)/
);
assert.equal(discoverySource.match(/writeFileSync\(/g)?.length, 1);
assert.match(
  discoverySource,
  /if \(dryRun\) \{\s*console\.info\([^;]*not written[^;]*;\s*\} else \{\s*writeFileSync\(resolve\("data\/candidates\.json"\)/
);
assert.match(discoverySource, /loadBlocklist\(resolve\("data\/blocklist\.json"\)\)/);

const approvalSource = readFileSync("scripts/approve-packages.ts", "utf8");
assert.match(approvalSource, /loadBlocklist\(blocklistPath\)/);
assert.doesNotMatch(approvalSource, /CATEGORY_NAME_MAP/);

const blocklistDirectory = mkdtempSync(join(tmpdir(), "devpick-blocklist-"));
try {
  const blocklistPath = join(blocklistDirectory, "blocklist.json");
  assert.deepEqual(loadBlocklist(blocklistPath), []);

  writeFileSync(blocklistPath, JSON.stringify({ packages: ["blocked-a", "blocked-b"] }));
  assert.deepEqual(loadBlocklist(blocklistPath), ["blocked-a", "blocked-b"]);

  for (const invalid of ['{"packages": ["a",', "{}", '{"packages": "a"}', '{"packages": [""]}']) {
    writeFileSync(blocklistPath, invalid);
    assert.throws(() => loadBlocklist(blocklistPath), `blocklist ${invalid} must fail closed`);
  }
} finally {
  rmSync(blocklistDirectory, { recursive: true, force: true });
}
