import { fetchWithRetry } from "../api";
import { stripMarkdownMarkup } from "../external-schemas";
import { sanitizePromptCode, sanitizePromptMetadata } from "./prompt-metadata";

const MAX_README_CHARS = 20_000;
const MAX_EXCERPT_CHARS = 3_000;
const MAX_EXAMPLE_CHARS = 800;
const MIN_NPM_PROSE_CHARS = 600;
const boilerplateHeading =
  /^\W*(?:(?:table of )?contents|toc|licen[cs]e)\b|\b(?:sponsor|backer|contribut)/i;

const codeLanguage = /^(?:[cm]?[jt]sx?|javascript|typescript|vue|svelte|astro)$/i;
const installCommand = /^\s*(?:\$\s*)?(?:npm|npx|yarn|pnpm|bunx?|deno)\s/m;

export interface ReadmeExcerpt {
  prose: string;
  example: string;
  wholeProject?: boolean;
}

export interface ReadmeSource {
  name: string;
  latestVersion: string | null;
  githubOwner: string | null;
  githubRepo: string | null;
}

async function fetchReadme(directory: string): Promise<string> {
  for (const file of ["README.md", "readme.md", "Readme.md"]) {
    const url = `${directory}/${file}`;
    const response = await fetchWithRetry(url);
    if (response.ok) return response.text();
    if (response.status !== 404 && response.status !== 403) {
      throw new Error(`README request failed (${response.status}): ${url}`);
    }
  }
  return "";
}

export async function loadReadmeExcerpt(pkg: ReadmeSource): Promise<ReadmeExcerpt> {
  const npmExcerpt = buildReadmeExcerpt(
    pkg.latestVersion
      ? await fetchReadme(`https://cdn.jsdelivr.net/npm/${pkg.name}@${pkg.latestVersion}`)
      : ""
  );
  if (npmExcerpt.prose.length >= MIN_NPM_PROSE_CHARS || !pkg.githubOwner || !pkg.githubRepo) {
    return npmExcerpt;
  }
  const projectExcerpt = buildReadmeExcerpt(
    await fetchReadme(`https://raw.githubusercontent.com/${pkg.githubOwner}/${pkg.githubRepo}/HEAD`)
  );
  return projectExcerpt.prose.length > npmExcerpt.prose.length
    ? { ...projectExcerpt, wholeProject: true }
    : npmExcerpt;
}

export function buildReadmeExcerpt(readme: string): ReadmeExcerpt {
  const blocks: string[] = [];
  const prose = stripMarkdownMarkup(
    readme
      .slice(0, MAX_README_CHARS)
      .replaceAll("\u0000", "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(
        /^ *(```+|~~~+) *([^\s`{]*)[^\n]*\n([\s\S]*?)^ *\1[^\n]*$/gm,
        (_block, _fence, language: string, code: string) =>
          codeLanguage.test(language) && !installCommand.test(code)
            ? `\u0000${blocks.push(code) - 1}`
            : ""
      )
      .replace(/^\s*(?:[-*+]|\d+\.)\s+\[[^\]]*\]\(#[^)]*\)\s*$/gm, "")
      .replace(/!\[[^\]]*\]\[[^\]]*\]/g, "")
      .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
  ).replace(/(?:^ *\[[^\]]+\]: *)?https?:\/\/\S+/gm, "");

  const lines: string[] = [];
  let example = "";
  let skippedLevel = 0;
  for (const line of prose.split("\n")) {
    const heading = /^(#{1,6}) +(.*?)[\s#:]*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (skippedLevel > 0 && level > skippedLevel) continue;
      skippedLevel = boilerplateHeading.test(heading[2]) ? level : 0;
    }
    if (skippedLevel > 0 || /^[\s|:=-]*$/.test(line)) continue;
    if (line.startsWith("\u0000")) {
      example ||= sanitizePromptCode(blocks[Number(line.slice(1))], MAX_EXAMPLE_CHARS);
      continue;
    }
    lines.push(heading ? `${heading[2]}:` : line);
  }
  return {
    prose: sanitizePromptMetadata(lines.join("\n"), MAX_EXCERPT_CHARS - example.length),
    example,
  };
}
