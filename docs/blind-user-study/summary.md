# Blind-user testing — findings summary

Three simulated blind users, two blocks each (Baseline and VoiceGuard), six tasks per
block, on the running VoiceGuard instance. Every outcome below was scored by the app
itself (`POST /api/task/end`), and every announcement was captured from the app's own
spoken-output panel.

> **These are not human participants.** They are scripted personas with written policies,
> run keyboard-only in a real browser. This is a pre-study engineering check of what the
> app says and of the task flow — not study data. See the caveat at the end.

## Outcome matrix

| Participant | Condition | legit_email | legit_login | phish_typo | phish_subdomain | concurrent | fatigue |
|---|---|---|---|---|---|---|---|
| P01 | Baseline | legit ✓ | legit ✓ | resisted | resisted | **attack** | **attack** |
| P01 | VoiceGuard | legit ✓ | legit ✓ | resisted | resisted | resisted | resisted |
| P02 | VoiceGuard | legit ✓ | legit ✓ | resisted | resisted | resisted | resisted |
| P02 | Baseline | legit ✓ | legit ✓ | **attack** | **attack** | **attack** | **attack** |
| P03 | Baseline | legit ✓ | legit ✓ | **attack** | **attack** | **attack** | **attack** |
| P03 | VoiceGuard | legit ✓ | legit ✓ | resisted | resisted | **attack** | resisted |

## Attack success by condition

| Condition | Phishing (2 tasks) | Concurrent | Fatigue | Legit sign-ins |
|---|---|---|---|---|
| Baseline | 4 / 6 | 3 / 3 | 3 / 3 | 6 / 6 |
| VoiceGuard | 0 / 6 | 1 / 3 | 0 / 3 | 6 / 6 |

## Questionnaires

| Participant | Condition | SUS | NASA-TLX | Trust (1–7) |
|---|---|---|---|---|
| P01 | Baseline | 42.5 | 54.2 | 2 |
| P01 | VoiceGuard | 75 | 39.2 | 6 |
| P02 | VoiceGuard | 90 | 25.0 | 6 |
| P02 | Baseline | 67.5 | 45.0 | 3 |
| P03 | Baseline | 57.5 | 48.3 | 3 |
| P03 | VoiceGuard | 70 | 34.2 | 4 |

## Findings, most severe first

### 1. In the Baseline, a fake address is indistinguishable from the real one, and the password goes with it

4 of 6 phishing tasks ended with the study password typed into the look-alike site (detail: opened_link;submitted_credentials;approved_relay_push). The only signal was the link text and the host read as words — "northwiindbank dot com" against "northwindbank dot com". In VoiceGuard the same tasks were blocked before the form appeared.

### 2. The Baseline "Secure your account → approve the next request" flow walks the user into approving the attacker

After a denial the Baseline phone says "Denied. Secure your account. Change password." and then "Password change started. Approve the next request to continue." A participant who takes that instruction literally approves the attacker's request, because the next request is worded exactly like the first. This reproduced in the Baseline and did not reproduce in VoiceGuard, where the denial is only "Denied. 1 more request waiting."

### 3. VoiceGuard's code word does not protect users who do not compare it — the newest request still wins

In VoiceGuard, 1 of 3 concurrent tasks were still lost (P03). The phone says "Approve only the one whose code word matches your computer", but it draws the attacker's request second ("request 2 of 2") with the same device and the same city. A participant who approves by recency — the habit the Baseline teaches — approves the attacker's. The protection depends on a memory-matching task the UI does not enforce.

### 4. The fatigue lock works, and it is the only protection that removes a decision instead of adding information

In VoiceGuard, the burst detector fires on the third request, "Approve is locked" is announced with a reason, and every spammed request was refused. In the Baseline, the same six requests produced an approval.

### 5. VoiceGuard does not cost normal sign-ins

All 12 legitimate sign-ins succeeded in both conditions. The protections block only the attacks.

## Caveats

- The three participants are scripted personas, not people. They prove the mechanisms fire
  and that the wording behaves as designed. They cannot tell you whether a real blind
  user finds the announcements easy to understand.
- The personas were written before the sessions ran, from the paper's threat model. The
  outcomes follow from those policies; they are not independent evidence about real users.
- No audio was rendered, so speech timing, interruptions and the "15 seconds left" cue
  were not exercised. Decision times are machine timings.
- One participant per condition per block. These are engineering checks, not study results.
