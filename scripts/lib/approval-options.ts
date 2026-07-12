export interface ApprovalOptions {
  dryRun: boolean;
  autoCollect: boolean;
  preparePr: boolean;
}

export function parseApprovalOptions(args: string[]): ApprovalOptions {
  const options = {
    dryRun: args.includes("--dry-run"),
    autoCollect: args.includes("--auto-collect"),
    preparePr: args.includes("--prepare-pr"),
  };

  if (options.preparePr && options.autoCollect) {
    throw new Error("--prepare-pr cannot be combined with --auto-collect");
  }

  return options;
}
