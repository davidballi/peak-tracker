# 5/3/1 Athletic

Select **Programs → Browse Templates → 5/3/1 Athletic → Fork**. This creates a
new active program. Prior programs and their logs stay in SQLite. Check the
starting training maxes in the workout week selector before training.

## Four days, 30–45 minutes

Allow five minutes to warm up, 15–20 minutes for the main lift and the
remaining time for assistance. Skip optional work before cutting rest.

| Day | Primer | Main lift (TM in lb) | Assistance |
| --- | --- | --- | --- |
| Mon | Optional low box jump 3×3 | Squat 280 | Assisted pistol or step-up 2×5/leg, leg curl 3×12 or barbell RDL 3×8, band walks 2×12/side |
| Tue | — | Bench 220 | Dips 3×6–10, incline DB press 3×8–12, optional fly or push-up 2×12–15 |
| Thu | Optional submaximal broad jump 3×3 | Deadlift 290 | Pulldown or pull-up 3×8–12, chest-supported or DB row 3×8–12, face pull or band pull-apart 2×15 |
| Fri | — | OHP 125 | Landmine rotations 3×6/side, lateral raises 3×12–15 paired with DB curls 2×12, hammer curls 2×12 |

Use two jump sets the first week. Skip impact if symptomatic; step down
from the box. Use a comfortable range for single-leg work. Log one rep
count per side. For dips and pull-ups, enter only added pounds (BW = 0).

## Three four-week blocks

1. Rebuild: fixed reps. Week 1: 5/5/5, week 2: 3/3/3, week 3: 5/3/1.
2. Build: the final work set in weeks 1–3 becomes a plus set. Enter actual
   reps, leaving 1–2 in reserve.
3. Perform: keep the same plus-set rules and compare clean reps in History.

Week 4 always deloads (40/50/60% × 5). Accessory sets halve, rounding up;
jumps default to skipped. No supplemental barbell sets. Block rollover
carries maxes forward. Adjust manually in the next block if warranted.
Reassess after week 12; the logger does not enforce an end date.

## Storage and verification

`531-athletic-v1` uses existing template and fork tables. Alternatives have
independent exercise IDs, notes, weights and histories. Logged rows take
precedence over local workout choices. Clear a variant's sets to change it.
Skipped slots, unlogged choices and the pause/resume timer are device-local.
The app's `cycle` column tracks rollbacks, not the training block.

`src/athletic-flow.test.ts` exercises the program switch and home variant
against SQLite. Run `npm run test:coverage`, `cargo test --manifest-path
src-tauri/Cargo.toml --lib` and `npm run tauri ios build -- --ci --target
aarch64-sim` before release.
