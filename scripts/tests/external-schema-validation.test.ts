import assert from "node:assert/strict";
import {
  parseBundlejsResponse,
  parseBundlephobiaResponse,
  parseGitHubRepository,
  parseNpmDownloadRange,
  parseNpmPackageDates,
  parseNpmPointDownload,
  parseNpmRegistryPackage,
  parseNpmSearchResponse,
} from "../lib/external-schemas";
import { runProviderFallback } from "../lib/collect/provider-fallback";

assert.deepEqual(
  parseNpmRegistryPackage({
    version: "1.2.3",
    description: "Example package",
    license: { type: "MIT" },
    homepage: "https://example.com",
    repository: {
      url: "git+https://github.com/example/pkg.git",
      directory: "packages/pkg",
    },
    dist: { unpackedSize: 1234 },
    dependencies: { react: "^19.0.0", zod: "^4.0.0" },
    optionalDependencies: { fsevents: "^2.0.0" },
    peerDependencies: { typescript: "^5.0.0" },
    keywords: ["example", "test"],
    deprecated: null,
  }),
  {
    version: "1.2.3",
    description: "Example package",
    license: "MIT",
    homepage: "https://example.com",
    repositoryUrl: "git+https://github.com/example/pkg.git",
    repositoryDirectory: "packages/pkg",
    unpackedSize: 1234,
    dependencyCount: 2,
    keywords: ["example", "test"],
    deprecated: null,
  }
);

assert.deepEqual(
  parseNpmRegistryPackage({
    version: "0.0.16",
    repository: { type: "git", directory: "github.com/example/pkg" },
  }),
  {
    version: "0.0.16",
    description: null,
    license: null,
    homepage: null,
    repositoryUrl: null,
    repositoryDirectory: "github.com/example/pkg",
    unpackedSize: null,
    dependencyCount: 0,
    keywords: null,
    deprecated: null,
  }
);

assert.deepEqual(
  parseNpmRegistryPackage({
    version: "3.1.1",
    repository: {
      type: "git",
      url: "git+https://github.com/mdx-js/mdx.git",
      directory: "packages/react/",
    },
  }),
  {
    version: "3.1.1",
    description: null,
    license: null,
    homepage: null,
    repositoryUrl: "git+https://github.com/mdx-js/mdx.git",
    repositoryDirectory: "packages/react",
    unpackedSize: null,
    dependencyCount: 0,
    keywords: null,
    deprecated: null,
  }
);

assert.equal(parseNpmRegistryPackage({ version: "2.0.5", deprecated: false }).deprecated, null);

for (const [description, expected] of [
  [
    "[![Radix Themes Logo](https://radix-ui.com/social/themes.png)](https://radix-ui.com/themes)",
    null,
  ],
  [
    "[![NPM Downloads](https://img.shields.io/npm/dw/%40google%2Fgenai)](https://www.npmjs.com/package/@google/genai) [![Node Current](https://img.shields.io/node/v/%40google%2Fgenai)](https://www.npmjs.com/package/@google/genai)",
    null,
  ],
  [
    '<p align="center">   <a href="https://heroicons.com" target="_blank">     <picture>       <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tailwindlabs/heroicons/HEAD/.github/logo-dark.svg">       <source media="(pref',
    null,
  ],
  [
    '<p align="center">   <h1 align="center">Turso Serverless Driver for JavaScript</h1> </p>',
    "Turso Serverless Driver for JavaScript",
  ],
  [
    "Learn more: [docs.uploadthing.com](https://docs.uploadthing.com)",
    "Learn more: docs.uploadthing.com",
  ],
  ["> Simple styling in React.", "Simple styling in React."],
  [
    "Build high-performance animations that work in **every** major browser.",
    "Build high-performance animations that work in every major browser.",
  ],
  [
    "Middleware for handling `multipart/form-data`.",
    "Middleware for handling multipart/form-data.",
  ],
  ["# Title", "Title"],
  ["#1 parser for a < b & c * snake_case", "#1 parser for a < b & c * snake_case"],
]) {
  assert.equal(parseNpmRegistryPackage({ version: "1.0.0", description }).description, expected);
}

assert.throws(() => parseNpmRegistryPackage([]), /npm registry package schema invalid/);
assert.throws(() => parseNpmRegistryPackage({ version: 123 }), /schema invalid/);
assert.throws(
  () => parseNpmRegistryPackage({ version: "1.0.0", dist: { unpackedSize: -1 } }),
  /schema invalid/
);
assert.throws(
  () => parseNpmRegistryPackage({ version: "1.0.0", keywords: ["ok", 2] }),
  /schema invalid/
);
assert.throws(
  () => parseNpmRegistryPackage({ version: "1.0.0", homepage: `https://${"a".repeat(500)}` }),
  /schema invalid/
);
assert.throws(
  () => parseNpmRegistryPackage({ version: "1.0.0", repository: { url: 42 } }),
  /schema invalid/
);
assert.throws(
  () => parseNpmRegistryPackage({ version: "1.0.0", repository: {} }),
  /schema invalid/
);
for (const directory of ["", "/"]) {
  const parsed = parseNpmRegistryPackage({
    version: "1.0.0",
    repository: { type: "git", url: "git+https://github.com/example/pkg.git", directory },
  });
  assert.equal(parsed.repositoryDirectory, null);
  assert.equal(parsed.repositoryUrl, "git+https://github.com/example/pkg.git");
}
for (const directory of [
  "/packages/pkg",
  "packages\\pkg",
  "packages//pkg",
  "packages/../pkg",
  "../x",
]) {
  assert.throws(
    () => parseNpmRegistryPackage({ version: "1.0.0", repository: { directory } }),
    /schema invalid/
  );
}
assert.throws(
  () => parseNpmRegistryPackage({ version: "1.0.0", deprecated: true }),
  /schema invalid/
);

const packumentTime = {
  created: "2020-01-01T00:00:00.000Z",
  "1.0.0": "2020-01-01T00:00:00.000Z",
  "2.0.0": "2026-01-02T03:04:05.000Z",
  "2.1.0-next.1": "2026-03-01T00:00:00.000Z",
  modified: "2026-03-02T00:00:00.000Z",
  unpublished: { time: "2026-03-03T00:00:00.000Z", versions: ["1.5.0"] },
};
assert.deepEqual(
  parseNpmPackageDates({ time: packumentTime }, "2.0.0"),
  {
    firstPublished: new Date("2020-01-01T00:00:00.000Z"),
    lastPublished: new Date("2026-01-02T03:04:05.000Z"),
  },
  "lastPublished is the latest version's publish time, not a newer prerelease or document edit"
);
assert.deepEqual(
  parseNpmPackageDates({ time: packumentTime }, "9.9.9").lastPublished,
  new Date("2026-03-02T00:00:00.000Z"),
  "a version missing from time falls back to modified"
);
assert.throws(
  () => parseNpmPackageDates({ time: { created: "not-a-date", modified: "2026-01-01" } }, "1.0.0"),
  /schema invalid/
);

assert.deepEqual(parseNpmPointDownload({ downloads: 42 }), { downloads: 42 });
assert.throws(() => parseNpmPointDownload({ downloads: -1 }), /schema invalid/);

assert.deepEqual(parseNpmDownloadRange({ downloads: [{ day: "2026-01-01", downloads: 7 }] }), [
  { day: "2026-01-01", downloads: 7 },
]);
assert.throws(
  () => parseNpmDownloadRange({ downloads: [{ day: "2026-01-01", downloads: "7" }] }),
  /schema invalid/
);

assert.equal(
  parseNpmSearchResponse({
    objects: [
      {
        package: {
          name: "example",
          description: "Example",
          keywords: ["one"],
          links: { repository: "https://github.com/example/pkg" },
        },
        score: { detail: { quality: 0.8, popularity: 0.7, maintenance: 0.9 } },
      },
    ],
  }).length,
  1
);
assert.throws(
  () =>
    parseNpmSearchResponse({
      objects: [
        {
          package: { name: "example" },
          score: { detail: { quality: "0.8", popularity: 0.7, maintenance: 0.9 } },
        },
      ],
    }),
  /schema invalid/
);

assert.deepEqual(
  parseGitHubRepository({
    stargazers_count: 100,
    forks_count: 10,
    open_issues_count: 2,
    subscribers_count: 5,
    pushed_at: "2026-01-01T00:00:00Z",
    language: "TypeScript",
    topics: ["testing"],
    archived: false,
  }),
  {
    stars: 100,
    forks: 10,
    openIssues: 2,
    subscribers: 5,
    lastPush: new Date("2026-01-01T00:00:00Z"),
    language: "TypeScript",
    topics: ["testing"],
    archived: false,
  }
);
assert.throws(
  () => parseGitHubRepository({ stargazers_count: 1, archived: "false" }),
  /schema invalid/
);
assert.throws(() => parseGitHubRepository({ stargazers_count: 2_147_483_648 }), /schema invalid/);

assert.deepEqual(
  parseBundlejsResponse({
    size: { rawUncompressedSize: 1000, rawCompressedSize: 400 },
    installSize: { total: "2 kB" },
    version: "example@1.0.0",
  }),
  {
    minSizeBytes: 1000,
    gzipSizeBytes: 400,
    installSize: "2 kB",
    version: "1.0.0",
  }
);
assert.equal(parseBundlejsResponse({ error: "build failed" }), null);
assert.throws(
  () => parseBundlejsResponse({ size: { rawUncompressedSize: "1000" } }),
  /schema invalid/
);

assert.deepEqual(parseBundlephobiaResponse({ size: 1000, gzip: 400, version: "1.0.0" }), {
  minSizeBytes: 1000,
  gzipSizeBytes: 400,
  version: "1.0.0",
});
assert.throws(() => parseBundlephobiaResponse({ size: -1 }), /schema invalid/);

const longLicense = "L".repeat(300);
assert.equal(
  parseNpmRegistryPackage({ version: "1.0.0", license: longLicense }).license,
  longLicense.slice(0, 255)
);

const providerErrors: string[] = [];
assert.deepEqual(
  await runProviderFallback(
    async () => {
      return parseBundlejsResponse({ size: { rawUncompressedSize: "schema drift" } });
    },
    async () => ({
      minSizeBytes: 1000,
      gzipSizeBytes: 400,
      installSize: null,
      version: "1.0.0",
    }),
    (provider) => providerErrors.push(provider)
  ),
  {
    minSizeBytes: 1000,
    gzipSizeBytes: 400,
    installSize: null,
    version: "1.0.0",
  }
);
assert.deepEqual(providerErrors, ["primary"]);
