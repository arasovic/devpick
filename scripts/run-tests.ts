import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

interface TestDefinition {
  name: string;
  file: string;
  tags: string[];
  ci: boolean;
  manual?: boolean;
}

const tests: TestDefinition[] = [
  {
    name: "ai-content-shape",
    file: "scripts/tests/ai-content-shape-validation.test.ts",
    tags: ["ai", "security"],
    ci: true,
  },
  {
    name: "ai-runtime-schema",
    file: "scripts/tests/ai-runtime-schema.test.ts",
    tags: ["ai", "security"],
    ci: true,
  },
  {
    name: "ai-reasoning-effort",
    file: "scripts/tests/ai-reasoning-effort.test.ts",
    tags: ["ai", "ci"],
    ci: true,
  },
  {
    name: "ai-validate-model",
    file: "scripts/tests/ai-validate-model.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "ai-bakeoff-safety",
    file: "scripts/tests/ai-model-bakeoff-safety.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "ai-versus-canary-safety",
    file: "scripts/tests/ai-versus-canary-safety.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "ai-canary-history",
    file: "scripts/tests/ai-canary-history.test.ts",
    tags: ["ai", "safety", "docs"],
    ci: true,
  },
  {
    name: "ai-canary-artifacts",
    file: "scripts/tests/ai-canary-artifacts.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "ai-canary-evaluation",
    file: "scripts/tests/ai-canary-evaluation.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "openrouter-catalog",
    file: "scripts/tests/openrouter-catalog.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "ai-canary-openrouter",
    file: "scripts/tests/ai-canary-openrouter.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "ai-evaluate-bakeoff-safety",
    file: "scripts/tests/ai-evaluate-bakeoff-safety.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "ai-verifier-bakeoff-safety",
    file: "scripts/tests/ai-verifier-bakeoff-safety.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "source-spans",
    file: "scripts/tests/source-spans.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "package-grounding",
    file: "scripts/tests/package-grounding.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "grounding-collection",
    file: "scripts/tests/grounding-collection.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "grounding-verification",
    file: "scripts/tests/grounding-verification.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "ai-staleness",
    file: "scripts/tests/ai-staleness.test.ts",
    tags: ["ai", "data"],
    ci: true,
  },
  {
    name: "package-facts",
    file: "scripts/tests/package-facts.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "ai-model-policy",
    file: "scripts/tests/ai-model-policy.test.ts",
    tags: ["ai", "security"],
    ci: true,
  },
  {
    name: "package-fact-pipeline",
    file: "scripts/tests/package-fact-pipeline.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "refresh-package-facts-safety",
    file: "scripts/tests/refresh-package-facts-safety.test.ts",
    tags: ["ai", "safety", "data"],
    ci: true,
  },
  {
    name: "grounded-content",
    file: "scripts/tests/grounded-content.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "facts-first-generator-contracts",
    file: "scripts/tests/facts-first-generator-contracts.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "facts-first-eval",
    file: "scripts/tests/facts-first-eval.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "facts-first-eval-safety",
    file: "scripts/tests/facts-first-eval-safety.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "facts-first-eval-live",
    file: "scripts/tests/facts-first-eval-live.test.ts",
    tags: ["ai", "live"],
    ci: false,
    manual: true,
  },
  {
    name: "facts-first-composite-canary",
    file: "scripts/tests/facts-first-composite-canary.test.ts",
    tags: ["ai", "safety"],
    ci: true,
  },
  {
    name: "grounded-generation-contracts",
    file: "scripts/tests/grounded-generation-contracts.test.ts",
    tags: ["ai", "data", "security"],
    ci: true,
  },
  {
    name: "analytics-filter",
    file: "scripts/tests/analytics-filter.test.ts",
    tags: ["analytics", "security"],
    ci: true,
  },
  {
    name: "agent-readiness-markdown",
    file: "scripts/tests/agent-readiness-markdown.test.ts",
    tags: ["agent", "seo", "functions"],
    ci: true,
  },
  {
    name: "agent-skills-discovery",
    file: "scripts/tests/agent-skills-discovery.test.ts",
    tags: ["agent", "mcp", "discovery"],
    ci: true,
  },
  {
    name: "agent-well-known-discovery",
    file: "scripts/tests/agent-well-known-discovery.test.ts",
    tags: ["agent", "discovery", "functions"],
    ci: true,
  },
  {
    name: "auto-growth-docs",
    file: "scripts/tests/auto-growth-docs.test.ts",
    tags: ["docs", "data", "ci"],
    ci: true,
  },
  {
    name: "auto-growth-promotion-gate",
    file: "scripts/tests/auto-growth-promotion-gate.test.ts",
    tags: ["ci", "data", "security"],
    ci: true,
  },
  {
    name: "mcp-tool-handlers",
    file: "scripts/tests/mcp-tool-handlers.test.ts",
    tags: ["agent", "mcp", "workers"],
    ci: true,
  },
  {
    name: "mcp-tool-schemas",
    file: "scripts/tests/mcp-tool-schemas.test.ts",
    tags: ["agent", "mcp", "workers"],
    ci: true,
  },
  {
    name: "mcp-worker-entrypoint",
    file: "scripts/tests/mcp-worker-entrypoint.test.ts",
    tags: ["agent", "mcp", "workers"],
    ci: true,
  },
  {
    name: "mcp-worker-discovery",
    file: "scripts/tests/mcp-worker-discovery.test.ts",
    tags: ["agent", "mcp", "workers", "discovery"],
    ci: true,
  },
  {
    name: "mcp-protocol-v2",
    file: "scripts/tests/mcp-protocol-v2.test.ts",
    tags: ["agent", "mcp", "workers", "protocol"],
    ci: true,
  },
  {
    name: "webmcp-provider",
    file: "scripts/tests/webmcp-provider.test.ts",
    tags: ["agent", "ui", "mcp"],
    ci: true,
  },
  {
    name: "tooling-warning-contracts",
    file: "scripts/tests/tooling-warning-contracts.test.ts",
    tags: ["tooling", "typescript"],
    ci: true,
  },
  {
    name: "ai-bakeoff",
    file: "scripts/tests/ai-model-bakeoff.test.ts",
    tags: ["ai", "live"],
    ci: false,
    manual: true,
  },
  {
    name: "ai-versus-canary",
    file: "scripts/tests/ai-versus-canary.test.ts",
    tags: ["ai", "live"],
    ci: false,
    manual: true,
  },
  {
    name: "ai-verifier-bakeoff",
    file: "scripts/tests/ai-verifier-bakeoff.test.ts",
    tags: ["ai", "live"],
    ci: false,
    manual: true,
  },
  {
    name: "ai-evaluate-bakeoff",
    file: "scripts/tests/ai-evaluate-bakeoff.test.ts",
    tags: ["ai", "live"],
    ci: false,
    manual: true,
  },
  {
    name: "build-info-removal",
    file: "scripts/tests/build-info-removal.test.ts",
    tags: ["security"],
    ci: true,
  },
  {
    name: "approval-mode",
    file: "scripts/tests/approval-mode.test.ts",
    tags: ["data", "ci"],
    ci: true,
  },
  {
    name: "build-info-tombstone",
    file: "scripts/tests/build-info-tombstone.test.ts",
    tags: ["security", "functions"],
    ci: true,
  },
  {
    name: "bundle-hardening",
    file: "scripts/tests/bundle-local-hardening.test.ts",
    tags: ["security", "data"],
    ci: true,
  },
  {
    name: "bundle-local-targets",
    file: "scripts/tests/bundle-local-targets.test.ts",
    tags: ["data"],
    ci: true,
  },
  {
    name: "command-search",
    file: "scripts/tests/command-search.test.ts",
    tags: ["ui", "search"],
    ci: true,
  },
  {
    name: "collect-npm-monthly",
    file: "scripts/tests/collect-npm-monthly.test.ts",
    tags: ["data"],
    ci: true,
  },
  {
    name: "collect-npm-coverage",
    file: "scripts/tests/collect-npm-coverage.test.ts",
    tags: ["data", "ci"],
    ci: true,
  },
  {
    name: "collect-npm-bulk",
    file: "scripts/tests/collect-npm-bulk.test.ts",
    tags: ["data", "ci"],
    ci: true,
  },
  {
    name: "report-ai-content-counts",
    file: "scripts/tests/report-ai-content-counts.test.ts",
    tags: ["ai", "data"],
    ci: true,
  },
  {
    name: "ci-db-warmup",
    file: "scripts/tests/ci-db-warmup.test.ts",
    tags: ["ci", "data"],
    ci: true,
  },
  {
    name: "candidate-exclusions",
    file: "scripts/tests/candidate-exclusions.test.ts",
    tags: ["data", "ci"],
    ci: true,
  },
  {
    name: "candidate-decision-finalization",
    file: "scripts/tests/candidate-decision-finalization.test.ts",
    tags: ["data", "ci", "security"],
    ci: true,
  },
  {
    name: "criteria-mobile",
    file: "scripts/tests/comparison-criteria-mobile.test.ts",
    tags: ["ui"],
    ci: true,
  },
  {
    name: "mobile-layout",
    file: "scripts/tests/mobile-layout.test.ts",
    tags: ["ui"],
    ci: true,
  },
  {
    name: "criteria",
    file: "scripts/tests/comparison-criteria.test.ts",
    tags: ["content"],
    ci: true,
  },
  {
    name: "csp",
    file: "scripts/tests/csp-inline-scripts.test.ts",
    tags: ["security", "functions"],
    ci: true,
  },
  {
    name: "download-chart",
    file: "scripts/tests/download-chart-mobile.test.ts",
    tags: ["ui"],
    ci: true,
  },
  {
    name: "discovery-search-hardening",
    file: "scripts/tests/discovery-search-hardening.test.ts",
    tags: ["data", "ci"],
    ci: true,
  },
  {
    name: "run-with-concurrency",
    file: "scripts/tests/run-with-concurrency.test.ts",
    tags: ["data", "ci"],
    ci: true,
  },
  {
    name: "discovery-targeting",
    file: "scripts/tests/discovery-targeting.test.ts",
    tags: ["data", "ci"],
    ci: true,
  },
  {
    name: "env",
    file: "scripts/tests/env-validation.test.ts",
    tags: ["config"],
    ci: true,
  },
  {
    name: "evaluation-selection",
    file: "scripts/tests/evaluation-selection.test.ts",
    tags: ["ai", "data", "ci"],
    ci: true,
  },
  {
    name: "external-schema-validation",
    file: "scripts/tests/external-schema-validation.test.ts",
    tags: ["data", "security"],
    ci: true,
  },
  {
    name: "feedback-core",
    file: "scripts/tests/feedback-core.test.ts",
    tags: ["feedback", "functions"],
    ci: true,
  },
  {
    name: "feedback-handler",
    file: "scripts/tests/feedback-handler.test.ts",
    tags: ["feedback", "functions"],
    ci: true,
  },
  {
    name: "feedback-helpers",
    file: "scripts/tests/feedback-helpers.test.ts",
    tags: ["feedback", "functions"],
    ci: true,
  },
  {
    name: "feedback-page-integration",
    file: "scripts/tests/feedback-page-integration.test.ts",
    tags: ["feedback", "ui"],
    ci: true,
  },
  {
    name: "feedback-widget",
    file: "scripts/tests/feedback-widget.test.tsx",
    tags: ["feedback", "ui"],
    ci: true,
  },
  {
    name: "generate-ai-batched-downloads",
    file: "scripts/tests/generate-ai-batched-downloads.test.ts",
    tags: ["ai", "data"],
    ci: true,
  },
  {
    name: "og-name-truncation",
    file: "scripts/tests/og-name-truncation.test.ts",
    tags: ["og", "ui"],
    ci: true,
  },
  {
    name: "package-catcher-audio",
    file: "scripts/tests/package-catcher-audio.test.ts",
    tags: ["ui"],
    ci: true,
  },
  {
    name: "prompt-safety",
    file: "scripts/tests/prompt-safety.test.ts",
    tags: ["ai", "security"],
    ci: true,
  },
  {
    name: "prompts-live",
    file: "scripts/tests/prompts-live.test.ts",
    tags: ["ai", "live"],
    ci: false,
    manual: true,
  },
  {
    name: "runner",
    file: "scripts/tests/run-tests.test.ts",
    tags: ["test"],
    ci: true,
  },
  {
    name: "runtime-config-security",
    file: "scripts/tests/runtime-config-security.test.ts",
    tags: ["config", "security"],
    ci: true,
  },
  {
    name: "seed-packages",
    file: "scripts/tests/seed-packages.test.ts",
    tags: ["data"],
    ci: true,
  },
  {
    name: "seed-promotion",
    file: "scripts/tests/seed-promotion.test.ts",
    tags: ["data", "security"],
    ci: true,
  },
  {
    name: "search-bar-placeholder",
    file: "scripts/tests/search-bar-placeholder.test.ts",
    tags: ["ui", "search"],
    ci: true,
  },
  {
    name: "small-review-fixes",
    file: "scripts/tests/small-review-fixes.test.ts",
    tags: ["security", "review"],
    ci: true,
  },
  {
    name: "site-runtime-analytics",
    file: "scripts/tests/site-runtime-analytics.test.ts",
    tags: ["analytics"],
    ci: true,
  },
  {
    name: "url-guards",
    file: "scripts/tests/url-guards.test.ts",
    tags: ["security"],
    ci: true,
  },
  {
    name: "weekly-discovery-pr-workflow",
    file: "scripts/tests/weekly-discovery-pr-workflow.test.ts",
    tags: ["ci", "security"],
    ci: true,
  },
];

interface Options {
  all: boolean;
  ci: boolean;
  includeManual: boolean;
  list: boolean;
  names: string[];
  tags: string[];
  testArgs: string[];
}

export function parseOptions(args: string[]): Options {
  const options: Options = {
    all: false,
    ci: false,
    includeManual: false,
    list: false,
    names: [],
    tags: [],
    testArgs: [],
  };

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--" && index === 0) continue;
    if (arg === "--") {
      options.testArgs = args.slice(index + 1);
      break;
    }
    if (arg === "--all") options.all = true;
    else if (arg === "--ci") options.ci = true;
    else if (arg === "--manual") options.includeManual = true;
    else if (arg === "--list") options.list = true;
    else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else if (arg === "--name") {
      options.names.push(readOptionValue(args, ++index, "--name"));
    } else if (arg.startsWith("--name=")) {
      options.names.push(arg.slice("--name=".length));
    } else if (arg === "--tag") {
      options.tags.push(readOptionValue(args, ++index, "--tag"));
    } else if (arg.startsWith("--tag=")) {
      options.tags.push(arg.slice("--tag=".length));
    } else {
      fail(`Unknown option: ${arg}`);
    }
  }

  return options;
}

function readOptionValue(args: string[], index: number, flag: string): string {
  const value = args[index];
  if (!value || value.startsWith("--")) fail(`${flag} requires a value`);
  return value;
}

function selectTests(options: Options): TestDefinition[] {
  let selected = tests;

  if (options.names.length > 0) {
    const wanted = new Set(options.names);
    selected = selected.filter((test) => wanted.has(test.name));
    const found = new Set(selected.map((test) => test.name));
    const missing = options.names.filter((name) => !found.has(name));
    if (missing.length > 0) fail(`Unknown test name: ${missing.join(", ")}`);
  } else if (options.tags.length > 0) {
    const wanted = new Set(options.tags);
    selected = selected.filter((test) => test.tags.some((tag) => wanted.has(tag)));
  } else if (options.all) {
    selected = tests;
  } else {
    selected = tests.filter((test) => test.ci);
  }

  if (options.ci) selected = selected.filter((test) => test.ci);
  if (!options.includeManual) selected = selected.filter((test) => !test.manual);
  if (selected.length === 0) fail("No tests selected");
  if (options.testArgs.length > 0 && selected.length !== 1) {
    fail("Pass-through test args require exactly one selected test");
  }

  return selected;
}

export function formatTestList(testDefinitions: TestDefinition[] = tests): string {
  const longestName = Math.max(...testDefinitions.map((test) => test.name.length));
  return testDefinitions
    .map((test) => {
      const mode = test.manual ? "manual" : test.ci ? "ci" : "local";
      return `${test.name.padEnd(longestName)}  ${mode.padEnd(6)}  ${test.tags.join(",")}  ${test.file}`;
    })
    .join("\n")
    .concat("\n");
}

function printList() {
  process.stdout.write(formatTestList());
}

function printHelp() {
  process.stdout.write(
    [
      "Usage: pnpm test -- [options] [-- test args]",
      "",
      "Options:",
      "  --list              List registered tests",
      "  --ci                Run CI-safe tests",
      "  --all               Run all non-manual tests",
      "  --manual            Include manual tests with --all, --name, or --tag",
      "  --name <name>       Run one test by name",
      "  --tag <tag>         Run tests by tag",
      "",
      "Examples:",
      "  pnpm test",
      "  pnpm test -- --tag security",
      "  pnpm test -- --name csp",
      "  pnpm test -- --name ai-bakeoff --manual -- --yes --mode=legacy --max-cost=0.05",
      "",
    ].join("\n")
  );
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function runTests(selected: TestDefinition[], testArgs: string[]) {
  const failures: string[] = [];
  const tsxCli = fileURLToPath(new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url));
  process.stdout.write(`Running ${selected.length} test${selected.length === 1 ? "" : "s"}\n`);

  for (const test of selected) {
    process.stdout.write(`\n[${test.name}] ${test.file}\n`);
    const result = spawnSync(process.execPath, [tsxCli, test.file, ...testArgs], {
      stdio: "inherit",
      env: process.env,
    });
    if (result.status !== 0) failures.push(test.name);
  }

  if (failures.length > 0) {
    fail(`\nFailed tests: ${failures.join(", ")}`);
  }

  process.stdout.write(`\nPassed ${selected.length} test${selected.length === 1 ? "" : "s"}\n`);
}

function isEntrypoint(): boolean {
  return fileURLToPath(import.meta.url) === process.argv[1];
}

if (isEntrypoint()) {
  const options = parseOptions(process.argv.slice(2));
  if (options.list) {
    printList();
  } else {
    runTests(selectTests(options), options.testArgs);
  }
}
