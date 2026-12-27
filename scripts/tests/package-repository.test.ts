import assert from "node:assert/strict";
import { resolvePackageRepository } from "../lib/collect/package-repository";

for (const [name, registryUrl, registryHomepage, owner, repo, homepage] of [
  [
    "prisma",
    "https://github.com/prisma/prisma-cli.git",
    "https://github.com/prisma/prisma-cli#readme",
    "prisma",
    "orm",
    null,
  ],
  [
    "@sinclair/typebox",
    "git+https://github.com/sinclairzx81/sinclair-typebox.git",
    "https://github.com/sinclairzx81/sinclair-typebox#readme",
    "sinclairzx81",
    "typebox",
    null,
  ],
  [
    "highcharts",
    "git+https://github.com/highcharts/highcharts-dist.git",
    "http://www.highcharts.com",
    "highcharts",
    "highcharts",
    "http://www.highcharts.com",
  ],
  [
    "node",
    "git+https://github.com/aredridel/node-bin-gen.git",
    "https://github.com/aredridel/node-bin-gen#readme",
    "nodejs",
    "node",
    null,
  ],
  [
    "prisma",
    "https://gitlab.example/prisma/prisma-cli.git",
    "https://www.prisma.example",
    "prisma",
    "orm",
    "https://www.prisma.example",
  ],
] as const) {
  assert.deepEqual(
    resolvePackageRepository(name, {
      homepage: registryHomepage,
      repositoryUrl: registryUrl,
      repositoryDirectory: "packages/side",
    }),
    {
      homepage,
      repositoryUrl: `https://github.com/${owner}/${repo}`,
      repositoryDirectory: null,
      githubOwner: owner,
      githubRepo: repo,
    }
  );
}

assert.deepEqual(
  resolvePackageRepository("@prisma/client", {
    homepage: "https://github.com/prisma/prisma-cli#readme",
    repositoryUrl: "git+https://github.com/prisma/prisma-cli.git",
    repositoryDirectory: "packages/client",
  }),
  {
    homepage: "https://github.com/prisma/prisma-cli#readme",
    repositoryUrl: "https://github.com/prisma/prisma-cli",
    repositoryDirectory: "packages/client",
    githubOwner: "prisma",
    githubRepo: "prisma-cli",
  }
);

assert.deepEqual(
  resolvePackageRepository("elsewhere", {
    homepage: null,
    repositoryUrl: "git+https://gitlab.example/team/elsewhere.git#main",
    repositoryDirectory: null,
  }),
  {
    homepage: null,
    repositoryUrl: "https://gitlab.example/team/elsewhere",
    repositoryDirectory: null,
    githubOwner: null,
    githubRepo: null,
  }
);

assert.deepEqual(
  resolvePackageRepository("bare", {
    homepage: null,
    repositoryUrl: null,
    repositoryDirectory: null,
  }),
  {
    homepage: null,
    repositoryUrl: null,
    repositoryDirectory: null,
    githubOwner: null,
    githubRepo: null,
  }
);
