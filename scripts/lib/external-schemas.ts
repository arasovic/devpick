import { z } from "zod";
import { MAX_RAW_README_CHARS } from "./package-grounding";

const PG_INTEGER_MAX = 2_147_483_647;
const pgIntegerSchema = z.number().int().min(0).max(PG_INTEGER_MAX);
const nullablePgIntegerSchema = pgIntegerSchema
  .nullable()
  .optional()
  .transform((value) => value ?? null);
const nullableString = (maxLength: number) =>
  z
    .string()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => value ?? null);
const nullableText = z
  .string()
  .nullable()
  .optional()
  .transform((value) => value ?? null);
const nullableStringArray = z
  .array(z.string())
  .nullable()
  .optional()
  .transform((value) => value ?? null);
const timestampSchema = z.iso.datetime({ offset: true });
const dateSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

function parseExternal<T>(schema: z.ZodType<T>, value: unknown, source: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(`${source} schema invalid: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

const npmLicenseValueSchema = z.string().transform((value) => value.slice(0, 255));
const npmLicenseSchema = z.union([
  npmLicenseValueSchema,
  z.object({ type: npmLicenseValueSchema }).transform((license) => license.type),
  z.null(),
]);

function isSafeRepositoryDirectory(value: string): boolean {
  if (!value || value.startsWith("/") || /^[A-Za-z]:/u.test(value) || value.includes("\\")) {
    return false;
  }

  return value.split("/").every((segment) => {
    if (!segment) return false;
    try {
      const decoded = decodeURIComponent(segment);
      return (
        decoded !== "." && decoded !== ".." && !decoded.includes("/") && !decoded.includes("\\")
      );
    } catch {
      return false;
    }
  });
}

const npmRepositoryDirectorySchema = z
  .string()
  .max(500)
  .transform((value) => value.replace(/\/+$/u, "") || null)
  .refine(
    (value) => value === null || isSafeRepositoryDirectory(value),
    "Repository directory must be a safe relative path"
  );
const npmRepositorySchema = z.union([
  z
    .string()
    .max(500)
    .transform((url) => ({ url, directory: null })),
  z
    .object({
      type: z.string().max(100).optional(),
      url: z.string().max(500).optional(),
      directory: npmRepositoryDirectorySchema.optional(),
    })
    .refine(
      (repository) =>
        repository.type !== undefined ||
        repository.url !== undefined ||
        repository.directory !== undefined,
      "Repository object must contain type, url, or directory"
    )
    .transform((repository) => ({
      url: repository.url ?? null,
      directory: repository.directory ?? null,
    })),
  z.null().transform(() => ({ url: null, directory: null })),
]);
const npmDeprecatedSchema = z.union([nullableText, z.literal(false).transform(() => null)]);
const npmRegistryPackageSchema = z
  .object({
    version: z.string().min(1).max(100),
    description: nullableText,
    license: npmLicenseSchema.optional().transform((value) => value ?? null),
    homepage: nullableString(500),
    repository: npmRepositorySchema.optional().transform((value) => value ?? null),
    dist: z
      .object({ unpackedSize: nullablePgIntegerSchema })
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    keywords: nullableStringArray,
    deprecated: npmDeprecatedSchema,
  })
  .transform((value) => ({
    version: value.version,
    description: value.description,
    license: value.license,
    homepage: value.homepage,
    repositoryUrl: value.repository?.url ?? null,
    repositoryDirectory: value.repository?.directory ?? null,
    unpackedSize: value.dist?.unpackedSize ?? null,
    keywords: value.keywords,
    deprecated: value.deprecated,
  }));

const npmPackageDatesSchema = z
  .object({
    time: z.object({ created: timestampSchema, modified: timestampSchema }),
  })
  .transform((value) => ({
    created: new Date(value.time.created),
    modified: new Date(value.time.modified),
  }));

const npmRegistryDocumentSchema = z
  .object({ readme: z.string().max(MAX_RAW_README_CHARS).optional() })
  .transform((value) => ({ readme: value.readme ?? null }));

const npmPointDownloadSchema = z.object({ downloads: pgIntegerSchema });
const npmDownloadRangeSchema = z
  .object({
    downloads: z.array(z.object({ day: dateSchema, downloads: pgIntegerSchema })),
  })
  .transform((value) => value.downloads);

const npmBulkDownloadRangeSchema = z.record(z.string(), npmDownloadRangeSchema.nullable());

const npmSearchResponseSchema = z
  .object({
    objects: z.array(
      z.object({
        package: z.object({
          name: z.string().min(1).max(255),
          description: z.string().optional(),
          keywords: z.array(z.string()).optional(),
          links: z.object({ repository: z.string().max(500).optional() }).optional(),
        }),
        score: z.object({
          detail: z.object({
            quality: z.number().min(0).max(1),
            popularity: z.number().min(0).max(1),
            maintenance: z.number().min(0).max(1),
          }),
        }),
      })
    ),
  })
  .transform((value) => value.objects);

const githubRepositorySchema = z
  .object({
    stargazers_count: pgIntegerSchema,
    forks_count: pgIntegerSchema,
    open_issues_count: pgIntegerSchema,
    subscribers_count: pgIntegerSchema,
    pushed_at: timestampSchema.nullable(),
    language: z.string().max(50).nullable(),
    topics: z.array(z.string()),
    archived: z.boolean(),
  })
  .transform((value) => ({
    stars: value.stargazers_count,
    forks: value.forks_count,
    openIssues: value.open_issues_count,
    subscribers: value.subscribers_count,
    lastPush: value.pushed_at ? new Date(value.pushed_at) : null,
    language: value.language,
    topics: value.topics,
    archived: value.archived,
  }));

function decodeBase64Utf8(value: string): string | null {
  const compact = value.replace(/\s+/gu, "");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(compact)) {
    return null;
  }

  try {
    const bytes = Buffer.from(compact, "base64");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const githubReadmeContentSchema = z
  .string()
  .max(Math.ceil((MAX_RAW_README_CHARS * 4) / 3) + 10_000)
  .refine((value) => decodeBase64Utf8(value) !== null, "README content must be valid base64 UTF-8")
  .transform((value) => decodeBase64Utf8(value) ?? "");
const githubReadmeSchema = z
  .object({
    content: githubReadmeContentSchema,
    encoding: z.literal("base64"),
    html_url: z.url().max(1000).nullable(),
    size: z.number().int().min(0).max(MAX_RAW_README_CHARS),
  })
  .refine((value) => value.content.length <= MAX_RAW_README_CHARS, "README text is too large")
  .transform((value) => ({ text: value.content, url: value.html_url, size: value.size }));

const bundleSizeStringSchema = z.string().refine((value) => {
  const match = value.match(/^\s*([\d.]+)\s*(kB|MB|GB|B)\s*$/i);
  if (!match) return false;
  const amount = Number(match[1]);
  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1_000,
    mb: 1_000_000,
    gb: 1_000_000_000,
  };
  const bytes = Math.round(amount * multipliers[match[2].toLowerCase()]);
  return Number.isInteger(bytes) && bytes >= 0 && bytes <= PG_INTEGER_MAX;
});
const bundlejsErrorSchema = z
  .object({ error: z.unknown() })
  .refine((value) => value.error !== null && value.error !== undefined);
const bundlejsResponseSchema = z
  .object({
    size: z.object({
      rawUncompressedSize: nullablePgIntegerSchema,
      rawCompressedSize: nullablePgIntegerSchema,
    }),
    installSize: z
      .object({
        total: bundleSizeStringSchema,
        packages: z.array(z.union([z.string(), z.tuple([z.string(), z.string()])])),
      })
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    version: z
      .string()
      .transform((value) => value.split("@").pop() ?? "")
      .pipe(z.string().min(1).max(100)),
  })
  .transform((value) => ({
    minSizeBytes: value.size.rawUncompressedSize,
    gzipSizeBytes: value.size.rawCompressedSize,
    installSize: value.installSize?.total ?? null,
    dependencyCount: value.installSize?.packages.length ?? null,
    version: value.version,
  }));

const bundlephobiaResponseSchema = z
  .object({
    size: pgIntegerSchema,
    gzip: nullablePgIntegerSchema,
    dependencyCount: nullablePgIntegerSchema,
    version: nullableString(100),
  })
  .transform((value) => ({
    minSizeBytes: value.size,
    gzipSizeBytes: value.gzip,
    dependencyCount: value.dependencyCount,
    version: value.version,
  }));

export function parseNpmRegistryPackage(value: unknown) {
  return parseExternal(npmRegistryPackageSchema, value, "npm registry package");
}

export function parseNpmRegistryDocument(value: unknown) {
  return parseExternal(npmRegistryDocumentSchema, value, "npm registry document");
}

export function parseNpmPackageDates(value: unknown) {
  return parseExternal(npmPackageDatesSchema, value, "npm package dates");
}

export function parseNpmPointDownload(value: unknown) {
  return parseExternal(npmPointDownloadSchema, value, "npm point download");
}

export function parseNpmDownloadRange(value: unknown) {
  return parseExternal(npmDownloadRangeSchema, value, "npm download range");
}

export function parseNpmBulkDownloadRange(value: unknown) {
  return parseExternal(npmBulkDownloadRangeSchema, value, "npm bulk download range");
}

export function parseNpmSearchResponse(value: unknown) {
  return parseExternal(npmSearchResponseSchema, value, "npm search response");
}

export function parseGitHubRepository(value: unknown) {
  return parseExternal(githubRepositorySchema, value, "GitHub repository");
}

export function parseGitHubReadme(value: unknown) {
  return parseExternal(githubReadmeSchema, value, "GitHub README");
}

export function parseBundlejsResponse(value: unknown) {
  if (bundlejsErrorSchema.safeParse(value).success) return null;
  return parseExternal(bundlejsResponseSchema, value, "bundlejs response");
}

export function parseBundlephobiaResponse(value: unknown) {
  return parseExternal(bundlephobiaResponseSchema, value, "bundlephobia response");
}
