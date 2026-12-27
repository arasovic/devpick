import { parseGithubUrl } from "../api";

const REPOSITORY_OVERRIDES = new Map([
  ["@sinclair/typebox", "sinclairzx81/typebox"],
  ["highcharts", "highcharts/highcharts"],
  ["node", "nodejs/node"],
  ["prisma", "prisma/orm"],
]);

export function resolvePackageRepository(
  name: string,
  registry: {
    homepage: string | null;
    repositoryUrl: string | null;
    repositoryDirectory: string | null;
  }
) {
  const override = REPOSITORY_OVERRIDES.get(name);
  const repoUrl = override ?? registry.repositoryUrl;
  const github = parseGithubUrl(repoUrl);
  const sideRepository = override ? parseGithubUrl(registry.repositoryUrl) : null;
  const homepageRepository = parseGithubUrl(registry.homepage);
  const homepageIsSideRepository =
    sideRepository !== null &&
    homepageRepository?.owner === sideRepository.owner &&
    homepageRepository.repo === sideRepository.repo;

  return {
    homepage: homepageIsSideRepository ? null : registry.homepage,
    repositoryUrl: github
      ? `https://github.com/${github.owner}/${github.repo}`
      : (repoUrl
          ?.replace(/^git\+/, "")
          .replace(/\.git(#.*)?$/, "")
          .replace(/^git:\/\//, "https://") ?? null),
    repositoryDirectory: override ? null : registry.repositoryDirectory,
    githubOwner: github?.owner ?? null,
    githubRepo: github?.repo ?? null,
  };
}
