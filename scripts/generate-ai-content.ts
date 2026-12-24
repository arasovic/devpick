import { assertKnownGenerationArgs } from "./lib/ai/ai-generation-support";
import { runAiContentGeneration } from "./lib/ai/ai-content-generation";

async function main() {
  assertKnownGenerationArgs(process.argv.slice(2));
  await runAiContentGeneration();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
