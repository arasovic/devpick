import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  KNOWN_GROUNDING_GAPS,
  isCurrentGroundingSnapshot,
  isGroundingReadmeCandidateSufficient,
  isKnownGroundingGap,
  prepareGroundingSnapshot,
  readBoundedResponse,
  readTopLevelJsonField,
  shouldWarnGroundingUnavailable,
  summarizeGroundingCoverage,
} from "../lib/grounding-collection";

const richNpmReadme = `# npm package README

This package provides a composable validation API for Node.js applications and returns structured validation results.

## API

Create a schema with createPkg(), call validate(), and inspect the returned issues without mutating the input value.

## Configuration

Configure strict mode, reusable rules, and custom error messages through the documented options object.`;
const richGithubReadme = `# package directory README

This repository package provides a composable validation API for Node.js applications and returns structured results.

## API

Create a schema, call createPkg(), and inspect validation issues without mutating the original input value.

## Configuration

Configure strict mode, reusable rules, and custom messages with the documented package options.`;

assert.equal(
  isGroundingReadmeCandidateSufficient({
    packageName: "badge-only",
    version: "1.0.0",
    sourceKind: "npm_readme",
    candidate: {
      text: `<div>${"<img src='badge' />".repeat(40)}</div>Package moved.`,
      url: null,
    },
  }),
  false
);

const npmSnapshot = prepareGroundingSnapshot({
  packageId: 1,
  packageName: "pkg",
  version: "1.0.0",
  npmReadme: {
    text: richNpmReadme,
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
    text: richGithubReadme,
    url: "https://github.com/acme/repo/tree/main/packages/pkg",
  },
  existing: null,
});
assert.equal(githubSnapshot?.sourceKind, "github_readme");

const sparseNpmFallback = prepareGroundingSnapshot({
  packageId: 2,
  packageName: "sparse-pkg",
  version: "1.0.0",
  npmReadme: { text: "Package moved.", url: "https://registry.npmjs.org/sparse-pkg" },
  githubReadme: {
    text: `# Sparse package

Sparse package is a validation library for Node.js applications with a small composable API.

## Usage

Create a schema, call validate(), and inspect the structured validation result returned by the library.

## Configuration

Configure strict mode, custom messages, and reusable rules through the documented options object.`,
    url: "https://github.com/acme/sparse-pkg",
  },
  existing: null,
});
assert.equal(sparseNpmFallback?.sourceKind, "github_readme");
assert.equal(
  prepareGroundingSnapshot({
    packageId: 2,
    packageName: "sparse-pkg",
    version: "1.0.0",
    npmReadme: { text: "Package moved.", url: "https://registry.npmjs.org/sparse-pkg" },
    githubReadme: null,
    existing: null,
  }),
  null
);

const staleNpmFallback = prepareGroundingSnapshot({
  packageId: 1,
  packageName: "pkg",
  version: "2.0.0",
  npmReadme: null,
  githubReadme: {
    text: richGithubReadme.replace("createPkg()", "createPkgV2()"),
    url: "https://github.com/acme/repo/tree/main/packages/pkg",
  },
  existing: npmSnapshot ?? null,
});
assert.equal(staleNpmFallback?.sourceKind, "github_readme");
assert.equal(staleNpmFallback?.packageVersion, "2.0.0");
assert.equal(isCurrentGroundingSnapshot(npmSnapshot ?? null, "1.0.0"), true);
assert.equal(isCurrentGroundingSnapshot(npmSnapshot ?? null, "2.0.0"), false);
assert.equal(shouldWarnGroundingUnavailable(npmSnapshot ?? null, "1.0.0", "pkg"), false);
assert.equal(shouldWarnGroundingUnavailable(npmSnapshot ?? null, "2.0.0", "pkg"), true);
assert.deepEqual(
  summarizeGroundingCoverage(
    [
      { id: 1, name: "pkg", latestVersion: "1.0.0" },
      { id: 2, name: "sparse-pkg", latestVersion: "2.0.0" },
    ],
    new Map([
      [1, npmSnapshot ?? null],
      [
        2,
        {
          ...(npmSnapshot ??
            (() => {
              throw new Error("npm snapshot missing");
            })()),
          packageVersion: "2.0.0",
          sourceText: "Package moved.",
        },
      ],
    ])
  ),
  { npm: 1, github: 0, missing: 1 }
);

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
      text: richNpmReadme,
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

function chunkedResponse(text: string, chunkSize: number): Response {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
          controller.enqueue(bytes.slice(offset, offset + chunkSize));
        }
        controller.close();
      },
    })
  );
}

const packumentReadme = 'Ünïcode "quoted" \\ path, {braces} [brackets] and "readme": inside text';
const packument = JSON.stringify({
  name: "pkg",
  description: 'mentions "readme": "decoy"',
  versions: {
    "1.0.0": { readme: "version decoy", nested: [{ readme: "deep decoy" }] },
    "2.0.0": { "readme-extra": "x".repeat(200) },
  },
  readmeFilename: "README.md",
  readme: packumentReadme,
  users: { readme: true },
});
for (const chunkSize of [1, 2, 3, 7, 64, packument.length]) {
  assert.deepEqual(
    await readTopLevelJsonField(chunkedResponse(packument, chunkSize), "readme", 200),
    { readme: packumentReadme },
    `chunk size ${chunkSize}`
  );
}
assert.ok(new TextEncoder().encode(packument).byteLength > 200);
await assert.rejects(
  readTopLevelJsonField(chunkedResponse(packument, 16), "readme", 20),
  /response_too_large/
);
assert.deepEqual(
  await readTopLevelJsonField(
    chunkedResponse(JSON.stringify({ versions: { "1.0.0": { readme: "decoy" } } }), 5),
    "readme"
  ),
  {}
);
assert.deepEqual(
  await readTopLevelJsonField(chunkedResponse('{"readme": {"a": [1, 2]} , "b": 1}', 4), "readme"),
  { readme: { a: [1, 2] } }
);
await assert.rejects(
  readTopLevelJsonField(chunkedResponse(packument.slice(0, -1), 32), "readme"),
  SyntaxError
);
await assert.rejects(readTopLevelJsonField(new Response(""), "readme"), SyntaxError);

const singleParagraphDirectoryReadme = `# Example Package - example-sdk

Example SDK is a JavaScript library for frontend and mobile developers building cloud-connected applications. The library offers a declarative interface across several categories of operations so that common tasks are easier to add to an application, and the default implementation targets one hosted provider while staying open to other backends.

Documentation is available [here](https://example.com/docs/).`;
assert.ok(Buffer.byteLength(singleParagraphDirectoryReadme, "utf8") >= 300);
assert.equal(
  prepareGroundingSnapshot({
    packageId: 1,
    packageName: "example-sdk",
    version: "6.0.0",
    npmReadme: null,
    githubReadme: {
      text: singleParagraphDirectoryReadme,
      url: "https://github.com/acme/example/blob/main/packages/example-sdk/README.md",
    },
    existing: null,
  }),
  null
);
assert.equal(shouldWarnGroundingUnavailable(null, "6.0.0", "example-sdk"), true);

assert.equal(isKnownGroundingGap("nx", "http_404"), true);
assert.equal(isKnownGroundingGap("nx", "response_too_large"), false);
assert.equal(isKnownGroundingGap("nx", "http_403"), false);
assert.equal(isKnownGroundingGap("vitest", "collection_failed"), false);
assert.equal(isKnownGroundingGap("rollup", "response_too_large"), false);
assert.equal(isKnownGroundingGap("constructor", "http_404"), false);

const seedPackageNames = new Set(
  (
    JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../../data/seed-packages.json"), "utf8")
    ) as { categories: Array<{ packages: string[] }> }
  ).categories.flatMap((category) => category.packages)
);
for (const [packageName, failureClasses] of KNOWN_GROUNDING_GAPS) {
  assert.ok(seedPackageNames.has(packageName), `${packageName} is not a seed package`);
  assert.ok(failureClasses.length > 0, `${packageName} has no failure class`);
}
