import { assertKnownGenerationArgs } from "./lib/ai-generation-support";
import { runAiContentGeneration } from "./lib/ai-content-generation";

async function main() {
  assertKnownGenerationArgs(process.argv.slice(2));
  await runAiContentGeneration();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
