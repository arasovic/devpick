import assert from "node:assert/strict";
import { resolvePackageRepository } from "../lib/collect/package-repository";

for (const [name, registryUrl, owner, repo] of [
  ["prisma", "https://github.com/prisma/prisma-cli.git", "prisma", "orm"],
  [
    "@sinclair/typebox",
    "git+https://github.com/sinclairzx81/sinclair-typebox.git",
    "sinclairzx81",
    "typebox",
  ],
  [
    "highcharts",
    "git+https://github.com/highcharts/highcharts-dist.git",
    "highcharts",
    "highcharts",
  ],
  ["node", "git+https://github.com/aredridel/node-bin-gen.git", "nodejs", "node"],
]) {
  assert.deepEqual(
    resolvePackageRepository(name, {
      repositoryUrl: registryUrl,
      repositoryDirectory: "packages/side",
    }),
    {
      repositoryUrl: `https://github.com/${owner}/${repo}`,
      repositoryDirectory: null,
      githubOwner: owner,
      githubRepo: repo,
    }
  );
}

assert.deepEqual(
  resolvePackageRepository("@prisma/client", {
    repositoryUrl: "git+https://github.com/prisma/prisma-cli.git",
    repositoryDirectory: "packages/client",
  }),
  {
    repositoryUrl: "https://github.com/prisma/prisma-cli",
    repositoryDirectory: "packages/client",
    githubOwner: "prisma",
    githubRepo: "prisma-cli",
  }
);

assert.deepEqual(
  resolvePackageRepository("elsewhere", {
    repositoryUrl: "git+https://gitlab.example/team/elsewhere.git#main",
    repositoryDirectory: null,
  }),
  {
    repositoryUrl: "https://gitlab.example/team/elsewhere",
    repositoryDirectory: null,
    githubOwner: null,
    githubRepo: null,
  }
);

assert.deepEqual(
  resolvePackageRepository("bare", { repositoryUrl: null, repositoryDirectory: null }),
  { repositoryUrl: null, repositoryDirectory: null, githubOwner: null, githubRepo: null }
);
