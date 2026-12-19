# Night Scout 🌙

**Two AI agents work the night shift on your job hunt, and leave a morning report.**

Built for the [WeMakeDevs Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift)
(17–23 Dec 2026): write it with Tirion (Sonar), run it on
[Omega](https://github.com/future-agi/omega) (Future AGI), wake up to a
checked report.

## The boring chore

Screening job listings against your profile, every day, by hand: does it match
your keywords? Does the salary clear your floor? Night Scout does that pass
overnight, unattended, and files one page you actually want to open.

## How it works

An Omega workflow (`src/workflow.js`) with two agents and two deterministic tools:

1. **Scout tool** — scores every listing in `data/listings.json` with a
   transparent rule engine (`src/score.js`): +25 per profile keyword
   (project coordinator / project manager / architect / fit-out), +25 when the
   extracted salary meets the HK$25,000 floor, capped at 100. Salary parsing
   handles `HK$32,000`, `$38k`, `25,000-32,000`, `salary 26000`.
2. **Analyst agent** — writes the two-sentence shortlist note from the scores.
3. **Reviewer agent** — checks the note against the raw scores; mismatches are
   named, not hidden.
4. **Publish tool** — writes `runs/<runId>.md`, the morning report
   (shortlist / review / skipped counts, top 5, both agent notes).

Numbers always come from the rule engine, never from the model — every point
in the report traces to a keyword or the salary floor.

### Crash safety (pull-the-plug)

Following Omega's cookbook-39 pattern, the runner checkpoints after every
superstep and `onEvent` writes each checkpoint to
`runs/<runId>.checkpoint.json` atomically (tmp + rename) before the next step
runs. Kill the process mid-shift and `resume` continues from the last saved
step — finished steps do not run again. Verified locally: killed during the
drill pause after `scout`, resumed straight into `analyse`
(see `runs/drill.jsonl`).

### The 6-hour shift

`node shift.mjs overnight` runs a pass every 15 minutes for 6 hours
(`SHIFT_HOURS` / `SHIFT_INTERVAL_MIN` to change), each pass checkpointed with
its own run id, everything appended as timestamped JSONL to
`runs/shift.jsonl` plus per-run `runs/<runId>.jsonl` logs.

## Run it

Requires Node.js ≥ 22.18.

```bash
npm install
npm test                                   # 7 unit tests
node shift.mjs start my-run                # one pass (keyless echo model)
cat runs/my-run.md                         # the morning report
node shift.mjs serve                       # dashboard at http://localhost:4173
```

Use a real model for the two agents (echo is only a keyless placeholder):

```bash
NIGHT_MODEL=ollama:qwen2.5:3b node shift.mjs start my-run
# or: NIGHT_MODEL=openai:gpt-4o-mini OPENAI_API_KEY=... node shift.mjs start my-run
```

Pull-the-plug drill:

```bash
PAUSE_FOR_DRILL=1 node shift.mjs start drill   # Ctrl+C at the drill_pause log line
node shift.mjs resume drill                    # continues at the analyst step
cat runs/drill.jsonl                           # scout ran once, before the kill
```

Overnight (the real shift):

```bash
NIGHT_MODEL=ollama:qwen2.5:3b nohup node shift.mjs overnight > runs/overnight.out 2>&1 &
```

Point it at your own feed: `node shift.mjs start my-run path/to/listings.json`
(a JSON array of `{title, description}`).

## SonarQube Cloud

`sonar-project.properties` + `.github/workflows/sonar.yml` are in place.
Import this repo at [sonarcloud.io](https://sonarcloud.io) (GitHub login,
free for public projects), enable automatic analysis or add the
`SONAR_TOKEN` secret for the CI scan, and the quality gate reports on `main`.

## Layout

```
shift.mjs            CLI: start / resume / overnight / serve
src/workflow.js      Omega workflow: 2 agents + scout/publish tools + checkpoints
src/score.js         rule-based scoring engine (pure, tested)
src/report.js        morning-report rendering (pure, tested)
data/listings.json   sample listing feed
public/index.html    morning-report dashboard
test/                node --test suites
runs/                logs + reports (checkpoints gitignored)
```

## Honesty notes

- The scoring rules are ported from my earlier personal Job Scout script;
  the Omega workflow, agents, checkpoint/resume, overnight loop, dashboard
  and tests are new, built during the hackathon.
- With `NIGHT_MODEL=echo` the agent notes are placeholders; use Ollama or a
  vendor model for real notes. Scores and reports are identical either way.

MIT licensed.
