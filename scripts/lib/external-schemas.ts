import { z } from "zod";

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
const npmRepositorySchema = z.union([
  z.string().max(500),
  z
    .object({
      type: z.string().max(100).optional(),
      url: z.string().max(500).optional(),
      directory: z.string().max(500).optional(),
    })
    .refine(
      (repository) =>
        repository.type !== undefined ||
        repository.url !== undefined ||
        repository.directory !== undefined,
      "Repository object must contain type, url, or directory"
    )
    .transform((repository) => repository.url ?? null),
  z.null(),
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
    repositoryUrl: value.repository,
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

const npmPointDownloadSchema = z.object({ downloads: pgIntegerSchema });
const npmDownloadRangeSchema = z
  .object({
    downloads: z.array(z.object({ day: dateSchema, downloads: pgIntegerSchema })),
  })
  .transform((value) => value.downloads);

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

export function parseNpmPackageDates(value: unknown) {
  return parseExternal(npmPackageDatesSchema, value, "npm package dates");
}

export function parseNpmPointDownload(value: unknown) {
  return parseExternal(npmPointDownloadSchema, value, "npm point download");
}

export function parseNpmDownloadRange(value: unknown) {
  return parseExternal(npmDownloadRangeSchema, value, "npm download range");
}

export function parseNpmSearchResponse(value: unknown) {
  return parseExternal(npmSearchResponseSchema, value, "npm search response");
}

export function parseGitHubRepository(value: unknown) {
  return parseExternal(githubRepositorySchema, value, "GitHub repository");
}

export function parseBundlejsResponse(value: unknown) {
  if (bundlejsErrorSchema.safeParse(value).success) return null;
  return parseExternal(bundlejsResponseSchema, value, "bundlejs response");
}

export function parseBundlephobiaResponse(value: unknown) {
  return parseExternal(bundlephobiaResponseSchema, value, "bundlephobia response");
}
