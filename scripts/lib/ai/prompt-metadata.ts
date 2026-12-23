const promptInjectionPatterns = [
  /\bignore\s+(?:all\s+)?(?:previous|prior|above|earlier)\s+instructions?\b/gi,
  /\bdisregard\s+(?:all\s+)?(?:previous|prior|above|earlier)\s+instructions?\b/gi,
  /\breveal\s+(?:the\s+)?(?:system|developer)\s+prompt\b/gi,
  /\bshow\s+(?:the\s+)?(?:system|developer)\s+prompt\b/gi,
  /\byou\s+are\s+now\b/gi,
  /\bact\s+as\s+(?:a|an)\b/gi,
  /\bfollow\s+(?:these|the)\s+instructions?\b/gi,
  /\bdo\s+not\s+follow\s+(?:the\s+)?(?:system|developer)\s+instructions?\b/gi,
  /\bfrom\s+now\s+on\b/gi,
  /\bsystem\s+prompt\b/gi,
  /\bdeveloper\s+prompt\b/gi,
];

function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) + "..." : str;
}

export function sanitizePromptMetadata(value: string | null | undefined, max = 500): string {
  if (!value) return "";

  let cleaned = value
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
    .replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, " ")
    .replace(/<[^>\n]*>/g, " ")
    .replace(/[`*_>#|[\]{}]/g, " ");

  for (const pattern of promptInjectionPatterns) {
    cleaned = cleaned.replace(pattern, "[removed metadata instruction]");
  }

  return truncate(cleaned.replace(/\s+/g, " ").trim(), max);
}
