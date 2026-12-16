import { assertKnownGenerationArgs } from "./lib/ai-generation-support";
import { runLegacyAiGeneration } from "./lib/legacy-ai-content";

async function main() {
  assertKnownGenerationArgs(process.argv.slice(2));
  await runLegacyAiGeneration();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
