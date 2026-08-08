import assert from "node:assert/strict";
import { prepareGroundingSnapshot, readBoundedResponse } from "../lib/grounding-collection";

const npmSnapshot = prepareGroundingSnapshot({
  packageId: 1,
  packageName: "pkg",
  version: "1.0.0",
  npmReadme: {
    text: "# npm package README\n## API\nUse createPkg().",
    url: "https://www.npmjs.com/package/pkg/v/1.0.0",
  },
  githubReadme: { text: "# repository root", url: "https://github.com/acme/repo" },
  existing: null,
});
assert.equal(npmSnapshot?.sourceKind, "npm_readme");
assert.equal(npmSnapshot?.packageVersion, "1.0.0");
assert.doesNotMatch(npmSnapshot?.sourceText ?? "", /<img/);

const githubSnapshot = prepareGroundingSnapshot({
  packageId: 1,
  packageName: "pkg",
  version: "1.0.0",
  npmReadme: null,
  githubReadme: {
    text: "# package directory README\n## API\nUse createPkg().",
    url: "https://github.com/acme/repo/tree/main/packages/pkg",
  },
  existing: null,
});
assert.equal(githubSnapshot?.sourceKind, "github_readme");

const staleNpmFallback = prepareGroundingSnapshot({
  packageId: 1,
  packageName: "pkg",
  version: "2.0.0",
  npmReadme: null,
  githubReadme: {
    text: "# current package directory README\n## API\nUse createPkgV2().",
    url: "https://github.com/acme/repo/tree/main/packages/pkg",
  },
  existing: npmSnapshot ?? null,
});
assert.equal(staleNpmFallback?.sourceKind, "github_readme");
assert.equal(staleNpmFallback?.packageVersion, "2.0.0");

assert.equal(
  prepareGroundingSnapshot({
    packageId: 1,
    packageName: "pkg",
    version: "1.0.0",
    npmReadme: { text: " \n<img src='badge' />", url: null },
    githubReadme: null,
    existing: npmSnapshot ?? null,
  }),
  null
);
assert.equal(
  prepareGroundingSnapshot({
    packageId: 1,
    packageName: "pkg",
    version: "1.0.0",
    npmReadme: {
      text: "# npm package README\n## API\nUse createPkg().",
      url: "https://www.npmjs.com/package/pkg/v/1.0.0",
    },
    githubReadme: null,
    existing: npmSnapshot ?? null,
  }),
  null
);

await assert.rejects(
  readBoundedResponse(new Response("123456", { headers: { "content-length": "6" } }), 5),
  /response_too_large/
);
await assert.rejects(readBoundedResponse(new Response("123456"), 5), /response_too_large/);
assert.equal(await readBoundedResponse(new Response("hello"), 5), "hello");
