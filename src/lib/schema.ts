import { sql } from "drizzle-orm";
import {
  pgTable,
  serial,
  varchar,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  date,
  jsonb,
  uniqueIndex,
  index,
  primaryKey,
  check,
} from "drizzle-orm/pg-core";

export const ecosystems = pgTable("ecosystems", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 50 }).unique().notNull(),
  name: varchar("name", { length: 100 }).notNull(),
  registryUrl: varchar("registry_url", { length: 500 }),
  icon: varchar("icon", { length: 50 }),
  enabled: boolean("enabled").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const packages = pgTable(
  "packages",
  {
    id: serial("id").primaryKey(),
    ecosystemId: integer("ecosystem_id")
      .references(() => ecosystems.id)
      .notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    displayName: varchar("display_name", { length: 255 }),
    description: text("description"),
    latestVersion: varchar("latest_version", { length: 100 }),
    license: varchar("license", { length: 255 }),
    homepage: varchar("homepage", { length: 500 }),
    repositoryUrl: varchar("repository_url", { length: 500 }),
    repositoryDirectory: varchar("repository_directory", { length: 500 }),
    githubOwner: varchar("github_owner", { length: 255 }),
    githubRepo: varchar("github_repo", { length: 255 }),
    unpackedSize: integer("unpacked_size"),
    dependencyCount: integer("dependency_count"),
    registryKeywords: text("registry_keywords").array(),
    deprecated: text("deprecated"),
    firstPublished: timestamp("first_published"),
    lastPublished: timestamp("last_published"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_packages_ecosystem_name").on(table.ecosystemId, table.name),
    index("idx_packages_name").on(table.name),
  ]
);

export const githubStats = pgTable(
  "github_stats",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id").references(() => packages.id),
    stars: integer("stars"),
    forks: integer("forks"),
    openIssues: integer("open_issues"),
    subscribers: integer("subscribers"),
    lastPush: timestamp("last_push"),
    language: varchar("language", { length: 50 }),
    topics: text("topics").array(),
    archived: boolean("archived"),
    fetchedAt: timestamp("fetched_at").defaultNow(),
  },
  (table) => [uniqueIndex("uq_github_stats_pkg").on(table.packageId)]
);

export const bundleStats = pgTable(
  "bundle_stats",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id").references(() => packages.id),
    version: varchar("version", { length: 100 }),
    minSizeBytes: integer("min_size_bytes"),
    gzipSizeBytes: integer("gzip_size_bytes"),
    installSizeBytes: integer("install_size_bytes"),
    dependencyCount: integer("dependency_count"),
    source: varchar("source", { length: 50 }),
    fetchedAt: timestamp("fetched_at").defaultNow(),
  },
  (table) => [uniqueIndex("uq_bundle_stats_pkg").on(table.packageId)]
);

export const dailyDownloads = pgTable(
  "daily_downloads",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id").references(() => packages.id),
    day: date("day").notNull(),
    downloads: integer("downloads").notNull(),
  },
  (table) => [uniqueIndex("uq_daily_downloads_pkg_day").on(table.packageId, table.day)]
);

export const monthlyDownloads = pgTable(
  "monthly_downloads",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id").references(() => packages.id),
    month: date("month").notNull(),
    downloads: bigint("downloads", { mode: "number" }).notNull(),
  },
  (table) => [uniqueIndex("uq_monthly_downloads_pkg_month").on(table.packageId, table.month)]
);

export const comparisons = pgTable(
  "comparisons",
  {
    id: serial("id").primaryKey(),
    packageAId: integer("package_a_id").references(() => packages.id),
    packageBId: integer("package_b_id").references(() => packages.id),
    slug: varchar("slug", { length: 500 }).unique().notNull(),
    verdictText: text("verdict_text"),
    comparisonData: jsonb("comparison_data"),
    versionA: varchar("version_a", { length: 100 }),
    versionB: varchar("version_b", { length: 100 }),
    aiModel: varchar("ai_model", { length: 100 }),
    groundingFingerprint: varchar("grounding_fingerprint", { length: 64 }),
    generatedAt: timestamp("generated_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [uniqueIndex("uq_comparisons_packages").on(table.packageAId, table.packageBId)]
);

export const packageAiContent = pgTable("package_ai_content", {
  id: serial("id").primaryKey(),
  packageId: integer("package_id")
    .references(() => packages.id)
    .unique(),
  whenToUse: text("when_to_use"),
  whenNotToUse: text("when_not_to_use"),
  summary: text("summary"),
  versionWhenGenerated: varchar("version_when_generated", { length: 100 }),
  aiModel: varchar("ai_model", { length: 100 }),
  groundingFingerprint: varchar("grounding_fingerprint", { length: 64 }),
  groundedFacts: jsonb("grounded_facts"),
  generatedAt: timestamp("generated_at"),
});

export const packageGrounding = pgTable(
  "package_grounding",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id")
      .references(() => packages.id)
      .unique()
      .notNull(),
    packageVersion: varchar("package_version", { length: 100 }).notNull(),
    sourceKind: varchar("source_kind", { length: 20 }).notNull(),
    sourceUrl: varchar("source_url", { length: 1000 }),
    sourceText: text("source_text").notNull(),
    sourceHash: varchar("source_hash", { length: 64 }).notNull(),
    fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  },
  (table) => [
    check(
      "package_grounding_source_kind_check",
      sql`${table.sourceKind} in ('npm_readme', 'github_readme')`
    ),
  ]
);

export const packageFacts = pgTable(
  "package_facts",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id")
      .references(() => packages.id)
      .unique()
      .notNull(),
    packageVersion: varchar("package_version", { length: 100 }).notNull(),
    groundingFingerprint: varchar("grounding_fingerprint", { length: 64 }).notNull(),
    sourceHash: varchar("source_hash", { length: 64 }).notNull(),
    spanAlgorithmVersion: varchar("span_algorithm_version", { length: 50 }).notNull(),
    factSchemaVersion: varchar("fact_schema_version", { length: 50 }).notNull(),
    extractionModel: varchar("extraction_model", { length: 200 }).notNull(),
    extractionPromptVersion: varchar("extraction_prompt_version", { length: 50 }).notNull(),
    verificationModel: varchar("verification_model", { length: 200 }).notNull(),
    verificationPromptVersion: varchar("verification_prompt_version", { length: 50 }).notNull(),
    facts: jsonb("facts").notNull(),
    verifiedAt: timestamp("verified_at").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [index("idx_package_facts_package_version").on(table.packageVersion)]
);

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 255 }).unique().notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  aiModel: varchar("ai_model", { length: 100 }),
  groundingFingerprint: varchar("grounding_fingerprint", { length: 64 }),
  generatedAt: timestamp("generated_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const packageCategories = pgTable(
  "package_categories",
  {
    packageId: integer("package_id")
      .references(() => packages.id)
      .notNull(),
    categoryId: integer("category_id")
      .references(() => categories.id)
      .notNull(),
    rank: integer("rank"),
  },
  (table) => [primaryKey({ columns: [table.packageId, table.categoryId] })]
);

export const candidates = pgTable(
  "candidates",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description"),
    discoverySource: varchar("discovery_source", { length: 50 }).notNull(),
    suggestedCategory: varchar("suggested_category", { length: 255 }),
    npmPopularity: integer("npm_popularity"),
    npmQuality: integer("npm_quality"),
    weeklyDownloads: integer("weekly_downloads"),
    stars: integer("stars"),
    repositoryUrl: varchar("repository_url", { length: 500 }),
    status: varchar("status", { length: 20 }).default("pending").notNull(),
    discoveredAt: timestamp("discovered_at").defaultNow(),
    reviewedAt: timestamp("reviewed_at"),
    batchId: varchar("batch_id", { length: 50 }),
    rejectReason: varchar("reject_reason", { length: 255 }),
    aiScore: integer("ai_score"),
    aiReasoning: text("ai_reasoning"),
  },
  (table) => [
    uniqueIndex("uq_candidates_name").on(table.name),
    index("idx_candidates_status").on(table.status),
  ]
);

export const feedback = pgTable(
  "feedback",
  {
    id: serial("id").primaryKey(),
    pageSlug: varchar("page_slug", { length: 500 }).notNull(),
    pageType: varchar("page_type", { length: 50 }).notNull(),
    feedbackType: varchar("feedback_type", { length: 30 }).notNull(),
    pageUrl: varchar("page_url", { length: 2048 }).notNull(),
    message: text("message").notNull(),
    status: varchar("status", { length: 20 }).default("new").notNull(),
    ipHash: varchar("ip_hash", { length: 64 }).notNull(),
    telegramSentAt: timestamp("telegram_sent_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_feedback_status_created_at").on(table.status, table.createdAt),
    index("idx_feedback_ip_hash_created_at").on(table.ipHash, table.createdAt),
    index("idx_feedback_page_type_created_at").on(table.pageType, table.createdAt),
    check(
      "feedback_page_type_check",
      sql`${table.pageType} in ('comparison', 'package', 'category', 'general', 'not_found')`
    ),
    check(
      "feedback_type_check",
      sql`${table.feedbackType} in ('inaccuracy', 'bug', 'suggestion', 'package_request', 'other')`
    ),
    check(
      "feedback_status_check",
      sql`${table.status} in ('new', 'reviewed', 'fixed', 'dismissed')`
    ),
    check(
      "feedback_message_length_check",
      sql`char_length(btrim(${table.message})) between 10 and 2000`
    ),
  ]
);
