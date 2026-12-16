// ai-drama-short (vertical 9:16 dialogue dramas for YouTube Shorts / TikTok / Instagram Reels) on the shared remotion
// engine (2026-12-16). Each drama is a project folder ai-drama-short/<name>/ (project.json, input/ assets/ audio/
// intermediate/ output/) with data only; the app is app/ (one copy for every drama). The implementation is
// ../../remotion/src/video-types/ai-drama-short/cli.mjs (on the shared drama CLI, core/drama), reached only through
// scripts/lib/engine.mjs.
//
//   node scripts/ads.mjs new --project=<name> [--from=<drama.json>]
//   node scripts/ads.mjs check --project=<name>
//   node scripts/ads.mjs series-sync --project=<name>                          (series reference images -> the project, copied)
//   node scripts/ads.mjs import-image --project=<name> --file=<img> --as=<name.png> --source="…" [--generator=… --prompt=…]
//   node scripts/ads.mjs voices --project=<name> [--force]
//   node scripts/ads.mjs render --project=<name> --stills=all [--sheet] | --frames=N,… | --full [--force]
//   node scripts/ads.mjs safe-preview --project=<name> [--stills=S01,S02|all]
//   node scripts/ads.mjs generate budget   --project=<name> --cap-usd=<n> --note="…"                  (ONLY after the user's yes)
//   node scripts/ads.mjs generate estimate --project=<name> --shots=S03,S09|all [--model=<key>|--mock]
//   node scripts/ads.mjs generate approve  --project=<name> --plan=<file> --cap-usd=<n> --note="…"   (ONLY after the user's yes)
//   node scripts/ads.mjs generate run      --project=<name> --plan=<file> --paid|--mock               (one attempt, no retry)
//   node scripts/ads.mjs generate status   --project=<name>

const { aiDramaShort } = await import("./lib/engine.mjs");

try {
  process.exitCode = await aiDramaShort.runAiDramaShortCli(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
