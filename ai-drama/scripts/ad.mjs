// ai-drama production commands on the shared remotion engine (2026-12-15).
// Each drama is a project folder ai-drama/<name>/ (project.json, input/ assets/ audio/ intermediate/ output/)
// with data only; the app is app/ (one copy for every drama). The implementation is
// ../../remotion/src/video-types/ai-drama/cli.mjs, reached only through scripts/lib/engine.mjs.
//
//   node scripts/ad.mjs new --project=<name> [--from=<drama.json>]
//   node scripts/ad.mjs check --project=<name>
//   node scripts/ad.mjs voices --project=<name> [--force]
//   node scripts/ad.mjs render --project=<name> --stills=all [--sheet] | --frames=N,… | --full [--force]
//   node scripts/ad.mjs generate estimate --project=<name> --shots=S03,S09|all [--model=<key>]
//   node scripts/ad.mjs generate approve  --project=<name> --plan=<file> --cap-usd=<n> --note="…"   (ONLY after the user's yes)
//   node scripts/ad.mjs generate run      --project=<name> --plan=<file>                            (paid unless mock; one attempt)
//   node scripts/ad.mjs generate status   --project=<name>

const { aiDrama } = await import("./lib/engine.mjs");

try {
  process.exitCode = await aiDrama.runAiDramaCli(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
