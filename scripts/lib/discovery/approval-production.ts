import type { ApprovalOptions } from "./approval-options";

interface ApprovalProductionDependencies {
  seed: () => void;
  collect: (names: string[]) => void;
}

export function runApprovalProduction(
  options: ApprovalOptions,
  approvedNames: string[],
  dependencies: ApprovalProductionDependencies
): void {
  if (options.preparePr || approvedNames.length === 0) return;

  dependencies.seed();
  if (options.autoCollect) dependencies.collect(approvedNames);
}
