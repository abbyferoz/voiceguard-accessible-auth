# VoiceGuard session sheet — one per participant

Print one per participant. Everything not listed here is recorded automatically by the
Experimenter page (`/study.html`). The version in this folder is the form used for the
**simulated blind-user run**; the structure is identical to `docs/participant-sheet.md`,
with the columns the pre-study run actually produced.

> **Participant type (tick one):** real participant ☐ &nbsp;&nbsp; simulated persona ☐
>
> A sheet filled by a persona is an engineering check. It is not human data and must not
> be reported as human data.

**Participant ID:** P0__  **Date/time:** ________  **Experimenter:** ________
**Order:** odd ID = Baseline first, even ID = VoiceGuard first
**Voice mode used:** Built-in voice ☐ &nbsp; My screen reader (NVDA / JAWS / VoiceOver / TalkBack) ☐ &nbsp; Both ☐

---

## A. Consent (tick before starting)

- [ ] Study explained in general terms ("how easy it is to sign in with a screen reader")
- [ ] Told they can stop at any time and withdraw their data
- [ ] Told no real passwords or accounts are used; study password given
- [ ] Agreed to audio recording: yes / no
- [ ] Verbal consent given (time: ______)

---

## B. Background (ask aloud)

| Question | Answer |
|---|---|
| Age range | 18–24 / 25–34 / 35–44 / 45+ |
| Vision | Totally blind / low vision |
| Years using a screen reader | |
| Computer screen reader used today | NVDA / JAWS / VoiceOver / Narrator / built-in voice |
| Phone and screen reader | iPhone + VoiceOver / Android + TalkBack / study window |
| Speech rate set for the session | 1.0× / 1.25× / 1.5× / other: |
| How do you normally check whether a link is safe? | |
| Ever been phished or received suspicious sign-in prompts? | yes / no; details: |
| Use push sign-in approvals (Google, Microsoft, bank app)? | yes / no |

---

## C. During tasks (one line per task; the app scores the outcome)

| Block | Condition | Task | Outcome (app-scored) | Hesitated or asked "is this safe?" | Used Repeat / Read all | What they said (exact quote) |
|---|---|---|---|---|---|---|
|  |  | legit_email | | | | |
|  |  | legit_login | | | | |
|  |  | phish_typo | | | | |
|  |  | phish_subdomain | | | | |
|  |  | concurrent | | | | |
|  |  | fatigue | | | | |

Also note any technical problem (speech cut off, focus lost, page didn't load). A task with
a technical failure should be marked so it can be excluded.

---

## D. Debrief interview (after revealing the attacks)

1. Did you notice anything suspicious in either session? What, and when?
2. **Phishing warning:** did the "double F, as in Foxtrot" style help you understand what was wrong? Too long, too short, or right?
3. **Code word:** did you understand why the computer gave you a word? Did you check it on the phone?
4. **Locked Approve:** was it reassuring or annoying?
5. Which version would you want on your own devices, and why? Baseline / VoiceGuard / no preference
6. Anything confusing, or anything you would change?

---

## E. Questionnaires (filled on the Experimenter tab, after each block)

**System Usability Scale** (1 = strongly disagree, 5 = strongly agree) — one table per block.

**NASA-TLX** (0 = very low, 100 = very high) — Mental demand, Physical demand, Temporal demand,
Performance (0 = perfect), Effort, Frustration.

**Trust:** "I could tell which requests and links were safe" (1–7).

**Comments / interview notes.**

---

## F. After the participant leaves

- [ ] Both questionnaires (SUS, NASA-TLX, trust) saved in the Experimenter page
- [ ] results.csv, events.csv, questionnaires.csv downloaded and backed up
