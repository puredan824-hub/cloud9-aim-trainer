# Sharpshooter 60

In this 60-second flick-aim challenge for the Cloud9 booth, chase a ×5 streak and leave the next fan a score to beat.

**Cloud9 × JetBrains · Sky's The Limit Hackathon 2026 · Category 3 — Event Mini Game**

## Play locally

Download and extract the repository, keep the folders together and open [index.html](index.html) in a modern browser. It runs offline over `file://` with no install, build step or server.

The interface is in Chinese. Click the **blue arrow button** on the left to start. Click or tap a moving target to shoot. The top panel shows time left, score, multiplier, accuracy and combo from left to right.

| Action | Control |
| --- | --- |
| Start or play again | Blue arrow button on the title or results screen |
| Shoot | Left click or tap |
| Restart immediately | **R** or the restart button during play |
| Toggle sound | **M** or the top-right sound button |

## Scoring

| Shot | Points | Streak |
| --- | ---: | --- |
| Pale center of a blue target (headshot) | +300 × multiplier | +1 |
| Blue outer ring | +100 × multiplier | +1 |
| Fast gold target with a diamond | +500 × multiplier | +1 |
| Gray decoy marked with an X | −150 | Reset |
| Empty space | 0 | Reset |

Start at ×1. Consecutive hits **5, 10, 15 and 20** raise the multiplier to ×2, ×3, ×4 and ×5. The new rate applies to that very shot. A headshot on hit five earns 600 points. You can let a decoy pass without breaking your streak.

One target moves for the first 10 seconds. A second joins at 10 seconds and a third at 30. All targets move **25% faster** for the final 20 seconds.

At the buzzer, read the total and grade on the left. Below them are accuracy, average time from target appearance to a successful hit, best combo and headshots. You earn the highest grade for which you meet both thresholds.

| Grade | Minimum score | Minimum accuracy |
| --- | ---: | ---: |
| S | 18,000 | 85% |
| A | 10,000 | 72% |
| B | 4,500 | 55% |
| C | All other results | — |

## Running a booth

Leave the game in focus. On the results screen, pointer movement, pointer presses and key presses each reset a 15-second countdown; when it runs out, the title returns automatically. The countdown pauses while the page is hidden or unfocused. The next round starts at 60 seconds with a fresh target, zero score, empty streak and fresh statistics. The Top 5 stays in view on the title and results screens.

The board saves score and accuracy in the browser's `localStorage`, ranking by score and breaking ties by accuracy. Use the same browser profile and location for the whole event. If storage is unavailable or a save fails, the board lasts only while that page stays open and is labeled "This session". Unreadable or corrupt saved data starts an empty board and may be overwritten by a later successful save. Test a reload on the booth machine before the first visitor arrives.

## Technology

Plain HTML, CSS and JavaScript. Canvas 2D draws the range, Pointer Events handle shots and Web Audio synthesizes the sounds. The game has zero runtime dependencies and makes no external requests.

## Browser acceptance

The independent Chromium retest of `e885fa5` on December 11, 2026 passed **27 of 27 checks**. These measurements describe a seeded, automated run.

| Check | Recorded result |
| --- | --- |
| First frame | 499 ms |
| Complete round | 60.2 s to results · 16,950 points · grade A · 92% accuracy · 234 ms average reaction · best combo 20 · 21 headshots |
| 1920×1080 | 60.0 fps · 16.8 ms p95 frame interval |
| Layout and diagnostics | Five title sizes filled the viewport without overflow · mid-round resize passed · zero console errors |
| Booth handoff | Score saved, read back on the title screen and retained after reload · automatic return after 15.1 s idle |

Read the [AI workflow case study](docs/METHODOLOGY.md) and [JetBrains tool status](docs/JETBRAINS.md).

## License

[MIT](LICENSE) · © 2026 dxv1899
