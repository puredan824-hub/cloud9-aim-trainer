# Sharpshooter 60 · Best AI-Powered Workflow Story

**The browser reported 60.0 fps while the game clock was stuck at 59 seconds.** Clicks still changed the score. At a Cloud9 booth, the player would never see a result and the game would never reset automatically for the next visitor. An independent test that waited for that handoff caught the failure.

## Who made each decision

Garnett, the project manager, split the work into a playable prototype (WO-C9-001) and a repair and polish pass (WO-C9-002). Codex (GPT) was the lead programmer. A separate coordinator tested the delivered files in Chromium, sent the first build back with a release-blocking P0 defect, then reran the full suite before committing the accepted game as `e885fa5`.

For a booth, the next visitor needs a quick start and a reason to play. We chose one-button aiming, a 60-second limit and a local Top 5 that survives the reset. Those choices gave the coordinator a concrete finish line for the test. A new player had to be able to start from zero with the last player's score still visible on the title screen.

## Testing the game from the player's side

The coordinator used Playwright to open `index.html` over `file://` in headless Chromium. A seeded random sequence controlled target types and spawn positions. The harness scanned the rendered canvas for the blue center, gold center or gray cross. It dispatched synthetic `PointerEvent` objects at those coordinates through the game's normal input handler. Start, deliberate misses, buttons and keyboard shortcuts used browser mouse and keyboard input.

The shot sequence gave the coordinator an independent way to check the score.

1. A headshot, outer hit, gold hit and decoy left **750 points**, 75% accuracy and no streak.
2. Twenty consecutive headshots earned **16,200 more points**. Hits 5, 10, 15 and 20 each earned the new multiplier immediately.
3. An empty shot reset the multiplier to ×1 and preserved **16,950 points**. That made 23 hits in 25 attempts, or **92%**. The harness then waited for the clock to expire in real time.

## Why the first build failed

Two runs timed out after 75 seconds. A round without clicks finished on time. The console reported a negative radius of `-0.376` in Canvas `arc()`. A frame timestamp could precede a click by more than 24 ms, making the hit effect's age negative enough to draw an invalid ring. Drawing threw an exception before the game could request its next frame. The test's own frame sampler kept running, and the input handler could still update the score independently.

Codex [clamped the effect age](../js/main.js#L532-L544) and [guarded circle radii](../js/main.js#L311-L314). The [frame loop](../js/main.js#L691-L713) now requests the next frame before drawing. The coordinator repeated the same test, allowing the new 150 ms target entrance animation to finish before scanning pixels.

## Independent retest · December 11, 2026

**All 27 checks passed.** The [build report](../BUILD-REPORT.md) records the measurements. The reaction time below reflects scripted input.

| Check | Observed in Chromium |
| --- | --- |
| First frame | 499 ms wall time |
| Full round | Results after 60.2 s · 16,950 points · A · 92% accuracy · 234 ms average reaction · best combo 20 · 21 headshots |
| Booth handoff | Title returned after 15.1 s idle. The Top 5 entry survived the return and a reload. |
| 1080p frame timing | 60.0 fps over 239 frame intervals · 16.8 ms p95 |
| Layout | Title filled 1024×640, 1366×768, 1920×1080, 2560×1440 and 3440×1440. Targets remained hittable after a mid-round resize. |
| Controls and diagnostics | Restart button, R and M passed · zero console errors |

The test that mattered most was the one a booth volunteer could perform. Finish a round, take your hands off the controls and see whether the next visitor can see the score to beat and start again. That check caught a failure the score assertions and frame sampler both missed.

## JetBrains review · December 31, 2026

After redeeming the All Products Pack and AI Ultimate codes, we ran Junie CLI against the documentation and source. Junie reconstructed the scripted 16,950-point round from the scoring code alone, including the fifth-hit multiplier step, and flagged two README inaccuracies: the idle countdown is reset by pointer movement, presses and keys (and pauses when the page is hidden or unfocused), and storage read failures behave differently from write failures. We checked each claim against js/main.js, accepted both corrections into the README, and left the game code unchanged. The full review is in [JUNIE-REVIEW.md](JUNIE-REVIEW.md); the tool record is in [JETBRAINS.md](JETBRAINS.md).
