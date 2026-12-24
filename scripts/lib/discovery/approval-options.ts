export interface ApprovalOptions {
  dryRun: boolean;
  autoCollect: boolean;
  preparePr: boolean;
}

export function parseApprovalOptions(args: string[]): ApprovalOptions {
  const options: ApprovalOptions = {
    dryRun: false,
    autoCollect: false,
    preparePr: false,
  };
  const knownOptions: Record<string, keyof ApprovalOptions> = {
    "--dry-run": "dryRun",
    "--auto-collect": "autoCollect",
    "--prepare-pr": "preparePr",
  };
  const seen = new Set<string>();

  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === "--" && index === 0) continue;
    const option = knownOptions[flag];
    if (!option) throw new Error(`Unknown approval option: ${flag}`);
    if (seen.has(flag)) throw new Error(`Duplicate approval option: ${flag}`);
    seen.add(flag);
    options[option] = true;
  }

  if (options.preparePr && options.autoCollect) {
    throw new Error("--prepare-pr cannot be combined with --auto-collect");
  }

  return options;
}
