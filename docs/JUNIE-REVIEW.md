# Documentation review

Compared [README.md](../README.md) and [METHODOLOGY.md](METHODOLOGY.md) with [js/main.js](../js/main.js). Findings and suggested corrections follow; the existing documents and game files were not changed.

## Fifth consecutive headshot

The fifth successful hit increments the combo to 5 before its points are calculated. The multiplier is then ×2, so a normal-target headshot earns **300 × 2 = 600 points** on that shot ([multiplier](../js/main.js#L19-L22); [hit scoring](../js/main.js#L215-L226)). This agrees with the [README](../README.md#L20-L30).

The [methodology's scripted sequence](METHODOLOGY.md#L15-L19) is also consistent: the decoy resets the initial streak after 300 + 100 + 500 − 150 = 750 points, then 20 headshots earn 4 × 300 + 5 × 600 + 5 × 900 + 5 × 1,200 + 1 × 1,500 = **16,200** points, for 16,950 total. The decoy counts as a shot but not a hit, so the final accuracy is 23/25 = 92% ([shot and decoy handling](../js/main.js#L192-L212); [hit counting](../js/main.js#L215-L225); [accuracy](../js/main.js#L19-L22)). No scoring correction is needed.

## Decoy penalty

The penalty is a flat **−150**, regardless of the current multiplier; it resets the combo and can take the score below zero ([decoy branch](../js/main.js#L206-L212)). A decoy that expires without being shot is removed without resetting the combo ([target expiration](../js/main.js#L178-L189)). The [README's scoring table and note](../README.md#L20-L30) are correct; no correction is needed.

## Results idle timer

The result starts a 15-second deadline; while on the results screen, `pointermove`, `pointerdown` and any `keydown` reset it to 15 seconds ([constant](../js/main.js#L4-L5); [result and activity](../js/main.js#L229-L247); [event handlers](../js/main.js#L750-L770)). Repeated and modified keydowns also count because activity is recorded before the shortcut filter. Restarting starts a round instead. Other events, such as a wheel event by itself, are not registered as activity. The timer uses game time and pauses while the document is hidden or lacks focus; the frame loop returns to the title when the deadline is reached ([clock and suspension](../js/main.js#L295-L308); [transition](../js/main.js#L167-L171); [frame loop](../js/main.js#L691-L709); [focus listeners](../js/main.js#L758-L760)).

**Suggested README correction:** Replace “15 seconds without input” in the [booth instructions](../README.md#L43-L47) with wording that names pointer movement, pointer presses and key presses, and says the countdown pauses while the page is hidden or unfocused. The methodology's [15.1-second observed handoff](METHODOLOGY.md#L27-L35) is a test result, not a conflicting general rule.

## Storage failure

If accessing `window.localStorage` throws, the board starts empty and remains in memory. A failed `setItem` also leaves the updated Top 5 in memory, marks it non-persistent, and displays “This session”; existing persisted data is not cleared, so a reload may show stale data rather than the current board ([storage access](../js/main.js#L263-L270); [leaderboard update](../js/main.js#L34-L63); [label](../js/main.js#L597-L618)). Further writes are still attempted on later results, although the non-persistent flag is not restored after a successful retry.

A read or JSON parse error is different: it is caught with an empty in-memory board, but the persistence flag remains true if a storage object exists. A later successful write can overwrite the unreadable or corrupt stored data ([constructor and write](../js/main.js#L34-L63)). The [README's session-only warning](../README.md#L43-L47) describes unavailable storage or a failed write, but does not distinguish a read failure. The [methodology's successful reload](METHODOLOGY.md#L27-L35) describes the tested success case, not failure handling.

**Suggested README correction:** Qualify the session-only warning for unavailable storage or failed writes, and add that unreadable or corrupt saved data starts an empty board and may be overwritten by a later successful save. Continue advising a reload test on the booth machine.