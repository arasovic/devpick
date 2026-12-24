import { fetchWithRetry } from "../api";
import { stripMarkdownMarkup } from "../external-schemas";
import { sanitizePromptMetadata } from "./prompt-metadata";

const MAX_README_CHARS = 20_000;
const MAX_EXCERPT_CHARS = 3_000;
const boilerplateHeading =
  /^\W*(?:(?:table of )?contents|toc|licen[cs]e)\b|\b(?:sponsor|backer|contribut)/i;

export async function fetchReadme(name: string, version: string): Promise<string | null> {
  for (const file of ["README.md", "readme.md", "Readme.md"]) {
    const url = `https://cdn.jsdelivr.net/npm/${name}@${version}/${file}`;
    const response = await fetchWithRetry(url);
    if (response.ok) return response.text();
    if (response.status !== 404 && response.status !== 403) {
      throw new Error(`README request failed (${response.status}): ${url}`);
    }
  }
  return null;
}

export function buildReadmeExcerpt(readme: string): string {
  const prose = stripMarkdownMarkup(
    readme
      .slice(0, MAX_README_CHARS)
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/^ *(```+|~~~+)[\s\S]*?^ *\1[^\n]*$/gm, "")
      .replace(/^\s*(?:[-*+]|\d+\.)\s+\[[^\]]*\]\(#[^)]*\)\s*$/gm, "")
      .replace(/!\[[^\]]*\]\[[^\]]*\]/g, "")
      .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
  ).replace(/(?:^ *\[[^\]]+\]: *)?https?:\/\/\S+/gm, "");

  const lines: string[] = [];
  let skippedLevel = 0;
  for (const line of prose.split("\n")) {
    const heading = /^(#{1,6}) +(.*?)[\s#:]*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (skippedLevel > 0 && level > skippedLevel) continue;
      skippedLevel = boilerplateHeading.test(heading[2]) ? level : 0;
    }
    if (skippedLevel > 0 || /^[\s|:=-]*$/.test(line)) continue;
    lines.push(heading ? `${heading[2]}:` : line);
  }
  return sanitizePromptMetadata(lines.join("\n"), MAX_EXCERPT_CHARS);
}
