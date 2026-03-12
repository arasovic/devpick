const VENDOR_SCOPES = new Set([
  "@azure",
  "@aws-sdk",
  "@aws-crypto",
  "@smithy",
  "@google-cloud",
  "@googleapis",
  "@opentelemetry",
  "@backstage",
  "@firebase",
  "@jupyterlab",
  "@commercetools",
  "@splitsoftware",
  "@okta",
  "@segment",
  "@coinbase",
  "@larksuiteoapi",
  "@sentry",
  "@datadog",
  "@newrelic",
  "@hashicorp",
  "@pulumi",
  "@salesforce",
  "@twilio",
  "@sendgrid",
  "@shopify",
  "@slack",
  "@linear",
  "@atlassian",
  "@auth0",
  "@launchdarkly",
  "@tensorflow",
  "@microsoft",
  "@react-native-firebase",
  "@edge-runtime",
  "@module-federation",
  "@wordpress",
  "@hapi",
  "@datorama",
  "@assistant-ui",
  "@golevelup",
  "@getmocha",
  "@babel",
  "@stencil",
  "@ionic",
]);

const INFRA_SUFFIXES = [
  "-compat",
  "-polyfill",
  "-shim",
  "-ponyfill",
  "-types",
  "-mock",
  "-stub",
  "-cjs",
  "-esm",
  "-loader",
  "-preset",
  "-config",
  "-common",
];

const INFRA_DESCRIPTION_SIGNALS = [
  /^a generated sdk/i,
  /(?:internal|private) (?:use|package|module|component|library)/i,
  /credential provider/i,
  /instrumentation (?:for|of) /i,
  /auto-instrumentations/i,
  /^(?:aws|azure|google cloud|gcp) (?:sdk|client)/i,
  /wrapper (?:around|for) /i,
  /^(?:the|a) .{0,20} component of the .{0,30} sdk/i,
  /plug-?in for (?:webpack|rollup|vite|babel|eslint|postcss|gulp|grunt)/i,
  /middleware for /i,
  /babel (?:plugin|transform|preset)/i,
  /polyfill for /i,
  /(?:serialize|deserialize) javascript/i,
  /runtime (?:for|of) (?:babel|regenerator|react native|onnx)/i,
];

const STANDALONE_SIGNALS = [
  /\b(?:framework|library|toolkit|alternative to|replacement for)\b/i,
  /\bbuild tool\b/i,
  /\bfull[- ]?stack\b/i,
];

export type FilterReason =
  | "vendor_scope"
  | "infra_suffix"
  | "infra_description"
  | "sub_package"
  | "low_star_ratio"
  | null;

function getScope(name: string): string | null {
  if (!name.startsWith("@")) return null;
  const slashIdx = name.indexOf("/");
  return slashIdx > 0 ? name.slice(0, slashIdx) : null;
}

function getBaseName(name: string): string {
  const slashIdx = name.indexOf("/");
  return slashIdx > 0 ? name.slice(slashIdx + 1) : name;
}

function isVendorScope(name: string): boolean {
  const scope = getScope(name);
  return scope !== null && VENDOR_SCOPES.has(scope);
}

function hasInfraSuffix(name: string): boolean {
  const base = getBaseName(name);
  return INFRA_SUFFIXES.some((suffix) => base.endsWith(suffix));
}

function hasInfraDescription(description: string): boolean {
  if (!description) return false;
  return INFRA_DESCRIPTION_SIGNALS.some((re) => re.test(description));
}

function hasStandaloneSignal(description: string): boolean {
  if (!description) return false;
  return STANDALONE_SIGNALS.some((re) => re.test(description));
}

function isSubPackageOf(
  candidateName: string,
  existingNames: Set<string>,
): boolean {
  const candidateBase = getBaseName(candidateName);
  const candidateScope = getScope(candidateName);

  for (const existing of existingNames) {
    const existingBase = getBaseName(existing);

    if (existingBase.length < 3) continue;
    if (candidateName === existing) continue;

    if (candidateBase.startsWith(existingBase + "-")) return true;
    if (candidateBase.startsWith(existingBase + ".")) return true;

    if (candidateScope && candidateScope === `@${existingBase}`) return true;
  }

  return false;
}

function hasLowStarRatio(
  weeklyDownloads: number,
  stars: number | null,
): boolean {
  if (stars === null) return false;
  if (weeklyDownloads < 100_000) return false;
  const ratio = stars / (weeklyDownloads / 1000);
  return ratio < 0.005;
}

export function filterCandidate(
  name: string,
  description: string,
  existingNames: Set<string>,
  weeklyDownloads?: number,
  stars?: number | null,
): FilterReason {
  if (isVendorScope(name)) return "vendor_scope";

  if (hasInfraSuffix(name) && !hasStandaloneSignal(description)) {
    return "infra_suffix";
  }

  if (hasInfraDescription(description) && !hasStandaloneSignal(description)) {
    return "infra_description";
  }

  if (isSubPackageOf(name, existingNames)) return "sub_package";

  if (
    weeklyDownloads !== undefined &&
    stars !== undefined &&
    hasLowStarRatio(weeklyDownloads, stars ?? null)
  ) {
    return "low_star_ratio";
  }

  return null;
}

export function formatFilterReason(reason: FilterReason): string {
  switch (reason) {
    case "vendor_scope":
      return "vendor/platform SDK scope";
    case "infra_suffix":
      return "infrastructure package (suffix)";
    case "infra_description":
      return "infrastructure package (description)";
    case "sub_package":
      return "sub-package of existing";
    case "low_star_ratio":
      return "inflated downloads (low star ratio)";
    default:
      return "unknown";
  }
}
