# Blind-user testing — VoiceGuard

Three **simulated blind users** were run against a live VoiceGuard instance, two blocks
each (Baseline and VoiceGuard), six tasks per block. Every announcement the app made was
captured, every task was scored by the app itself, and the three participant sheets were
filled from that evidence.

| File | What it is |
|---|---|
| `participant-sheet-template.md` | The blank sheet, one per participant |
| `P01.md`, `P02.md`, `P03.md` | The three filled sheets |
| `summary.md` | Outcome matrix, questionnaires, and the findings ranked by severity |
| `raw/*.json` | The full capture of each session: announcements, focus moves, decisions, task results |
| `raw/blind-user-study-*.csv` | The app's own exports, taken from the Experimenter tab |
| `runner/personas.js` | The three personas and their written policies |
| `runner/run-blind-user.js` | The session driver |
| `runner/build-sheets.js` | Turns the raw captures into the sheets and the summary |

## Who these participants are

They are **not human participants**. Each is a scripted persona with a written policy: it
reads only what the app says out loud and what it can reach with the keyboard, then applies
that policy. The policies were written before the sessions ran, from the threat model in the
paper, so the outcomes follow from the policies — they are a check on the mechanism and the
wording, not evidence about real users.

The same caveat is recorded in the project's own earlier recording,
[`../blind-user-session/README.md`](../blind-user-session/README.md).

## Where it ran

The first five sessions ran against the study instance on the lab network
(`https://10.79.230.19:3443`). That host dropped off the network part-way through the
first attempt, so the run was repeated end-to-end against an isolated instance of the
**same code and the same commit**, started from this repository:

```bash
cd VoiceGuard
PORT=3200 HTTPS_PORT=3643 DATA_DIR=data/blind-user-study npm start
```

The six sessions recorded in `raw/` are from that isolated instance, on its own data
folder, so the real `data/study` participant data was not touched. The app has no
external dependencies and the build is identical, so the results are the same build the
lab machine was serving. To repeat against the lab machine instead, point `BASE` at it:

```bash
BASE=https://10.79.230.19:3443 npm run study:all
```

## Running this with a real participant

The three sheets in this folder are the simulated run. For a real session, use
[`participant-sheet-template.md`](participant-sheet-template.md) and the procedure you
already have in [`../RUNNING_THE_EXPERIMENT.md`](../RUNNING_THE_EXPERIMENT.md):

1. Start the app, open `/pc.html` on the participant's laptop and `/phone.html` on their
   phone, and set **Voice** to *My screen reader* if they bring their own.
2. Open `/study.html` on the Experimenter terminal, type the **Participant ID**, pick the
   **Block**, and press **Apply block settings**. The tab sets the condition and brand set
   for you, following the counterbalancing rule (odd IDs Baseline first, even IDs
   VoiceGuard first).
3. For each task: press **Start**, read the instruction exactly as written, let the
   participant act, then press **End task and score**. Fill the observer notes as you go.
4. After the block, fill in SUS, NASA-TLX, trust and comments, and press **Save
   questionnaire for this block**.
5. Download `results.csv`, `events.csv` and `questionnaires.csv` from the same tab and
   back them up.

The sheet in this folder has one extra column the original protocol did not have —
**"Used Repeat / Read all"** — because the simulated run showed it is worth recording
whether the participant reaches for those tools when more than one request is waiting.

## The three personas

| | P01 | P02 | P03 |
|---|---|---|---|
| Profile | Expert, security-aware | Casual, trusts the brand | Fast, habitual |
| Vision | Totally blind | Low vision | Totally blind |
| Screen reader | NVDA | VoiceOver | JAWS |
| Speech rate | 1.0× | 1.25× | 1.5× |
| An unexpected "security check" or "refund" email | Not followed — reported | Followed | Followed |
| A push request | Approved only if the code word matches | Same | Newest request, code word not checked |
| After a denial | Takes the "change password" flow seriously | Same | Dismisses it |

## Method

- **Real browser, keyboard only.** Chrome for Testing driven by Playwright. Every action was
  `Tab` / `Enter` / typing. No clicking by position, and no reading the screen to decide what
  to do.
- **Voice mode "My screen reader".** The app's announcements were posted to its ARIA live
  regions and read out of its own "Spoken output" panel with a `MutationObserver`, so nothing
  was lost to the 40-line cap. The audio itself was not rendered — the *text* a screen reader
  would speak is what is recorded.
- **Scoring was the app's.** Every task was started and ended from the Experimenter tab
  (`/study.html`), so the outcome came from `POST /api/task/end`, not from the driver.
- **The Experimenter tab was driven as well.** Block settings applied, each task started from
  the task table and ended with "End task and score", the SUS / NASA-TLX / trust forms filled
  in and saved, and the three CSV exports downloaded at the end.
- **Counterbalancing** follows the study protocol: odd IDs do Baseline first, even IDs
  VoiceGuard first; block 1 uses brand set A, block 2 brand set B.

## Reproducing

```bash
cd docs/blind-user-study/runner
npm install

# one session
BASE=https://<host>:3443 npm run study -- P01 baseline 1 A

# all six sessions, then export the CSVs from the Experimenter tab
BASE=https://<host>:3443 npm run study:all

# rebuild the sheets and the summary from raw/*.json
npm run build-sheets
```

`BASE` must point at the running instance. The study instance normally serves HTTPS with the
project's self-signed certificate, so the runner sets `NODE_TLS_REJECT_UNAUTHORIZED=0` and
launches the browser with `ignoreHTTPSErrors`. On a lab network, change `CHROME_EXE` if
Chromium is not in the default Playwright cache.

## Caveats

- Scripted personas, not people. They cannot tell you whether a real blind user finds the
  announcements easy to understand, or whether matching a code word in your head is realistic.
- No audio was rendered, so speech timing, interruptions and the "15 seconds left" cue were
  not exercised.
- Decision times are machine timings of a script, not human listening times.
- One participant per condition per block. These are engineering checks, not study results.
