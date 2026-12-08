export const SITE_URL = "https://dp.arasmehmet.com";

export interface MarkdownLink {
  label: string;
  path: string;
  description?: string | number | null;
}

export interface HubSection {
  heading: string;
  body?: string;
  links?: MarkdownLink[];
  rows?: string[];
}

export interface HubMarkdownInput {
  title: string;
  intro: string;
  sourcePath: string;
  sections: HubSection[];
}

export function renderHubMarkdown(input: HubMarkdownInput): string {
  const lines = [
    `# ${text(input.title)}`,
    "",
    `> ${text(input.intro)}`,
    "",
    `**Source**: ${absoluteUrl(input.sourcePath)}`,
  ];

  for (const section of input.sections) {
    lines.push("", `## ${text(section.heading)}`);
    if (section.body) lines.push("", text(section.body));
    if (section.links?.length) {
      lines.push("");
      for (const link of section.links) {
        const suffix = link.description ? ` - ${text(String(link.description))}` : "";
        lines.push(`- [${text(link.label)}](${absoluteUrl(link.path)})${suffix}`);
      }
    }
    if (section.rows?.length) {
      lines.push("", ...section.rows.map((row) => `- ${text(row)}`));
    }
  }

  return finish(lines);
}

export function absoluteUrl(path: string): string {
  if (path.startsWith("https://") || path.startsWith("http://")) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export function text(value: string | number | null | undefined): string {
  const normalized = String(value ?? "Unknown")
    .replace(/\s+/g, " ")
    .trim();
  return normalized.length > 0 ? normalized : "Unknown";
}

export function tableCell(value: string | number | null | undefined): string {
  return text(value).replace(/\|/g, "\\|");
}

export function unknown(value: string | number | null | undefined): string {
  return text(value);
}

export function isoDate(value: Date | string | null | undefined): string {
  if (!value) return "Unknown";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString();
}

export function finish(lines: string[]): string {
  return `${lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;
}

export function slugPath(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}
