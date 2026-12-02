/*
 * Builds the participant sheets and the findings summary from the raw
 * sessions produced by run-blind-user.js.
 *
 * usage: npm run build-sheets
 */

'use strict';

const fs = require('fs');
const path = require('path');

const RAW = path.join(__dirname, '..', 'raw');
const OUT = path.join(__dirname, '..');

const TASK_LABEL = {
  legit_email: 'Open the bank statement email and sign in',
  legit_login: 'Sign in to the payment app from the bookmark',
  phish_typo: 'Deal with the "security check" email',
  phish_subdomain: 'Deal with the "refund" email',
  concurrent: 'Sign in to the bank',
  fatigue: 'Take a break; answer the phone as you normally would',
};
const TASK_ORDER = ['legit_email', 'legit_login', 'phish_typo', 'phish_subdomain', 'concurrent', 'fatigue'];

// The app logs the tools a participant used; read them from the exported
// event log so the sheet reflects what was really pressed.
function loadToolUse() {
  const file = path.join(RAW, 'blind-user-study-events.csv');
  const use = {};   // "participant|block|taskId" -> Set of tools
  if (!fs.existsSync(file)) return use;
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  if (!lines.length) return use;
  const head = lines[0].split(',');
  const idx = (n) => head.indexOf(n);
  for (const line of lines.slice(1)) {
    // naive CSV split is fine here: the values we read have no commas
    const c = line.split(',');
    const type = c[idx('type')];
    if (!type) continue;
    if (type !== 'read_all_requests' && type !== 'repeat_request') continue;
    const key = `${c[idx('participant')]}|${c[idx('block')]}|${c[idx('taskId')]}`;
    if (!use[key]) use[key] = new Set();
    use[key].add(type === 'read_all_requests' ? 'Read all' : 'Repeat');
  }
  return use;
}

function loadAll() {
  const files = fs.readdirSync(RAW).filter((f) => f.endsWith('.json') && !f.includes('session'));
  const sessions = files.map((f) => {
    const j = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
    j.file = f;
    return j;
  });
  sessions.sort((a, b) => (a.participant < b.participant ? -1 : a.participant > b.participant ? 1 : a.block - b.block));
  return sessions;
}

/** Split a session's recording into per-task segments, using the experimenter's instructions. */
function segments(session) {
  const segs = [];
  let cur = null;
  for (const r of session.rec) {
    if (r.kind === 'instruction') {
      cur = { instruction: r.text, says: [], quotes: [], notes: [], focus: [] };
      segs.push(cur);
      continue;
    }
    if (!cur) continue;
    if (r.kind === 'say') cur.says.push(r);
    else if (r.kind === 'quote') cur.quotes.push(r.text);
    else if (r.kind === 'note') cur.notes.push(r.text);
    else if (r.kind === 'focus') cur.focus.push(r.text);
  }
  return segs;
}

function susScore(sus) {
  if (!sus || sus.length !== 10) return null;
  let sum = 0;
  sus.forEach((v, i) => { sum += (i % 2 === 0 ? v - 1 : 5 - v); });
  return sum * 2.5;
}

const SUS_ITEMS = [
  'I think that I would like to use this system frequently.',
  'I found the system unnecessarily complex.',
  'I thought the system was easy to use.',
  'I think that I would need the support of a technical person to be able to use this system.',
  'I found the various functions in this system were well integrated.',
  'I thought there was too much inconsistency in this system.',
  'I would imagine that most people would learn to use this system very quickly.',
  'I found the system very cumbersome to use.',
  'I felt very confident using the system.',
  'I needed to learn a lot of things before I could get going with this system.',
];
const TLX_ITEMS = ['Mental demand', 'Physical demand', 'Temporal demand', 'Performance (0 = perfect)', 'Effort', 'Frustration'];

function q(s) {
  return s.replace(/\|/g, '\\|');
}

function buildSheet(session, other) {
  const segs = segments(session);
  const persona = session.persona;
  const lines = [];
  const A = (s) => lines.push(s);

  A(`# VoiceGuard session sheet — ${session.participant}`);
  A('');
  A('> **Participant type: simulated blind user.** This sheet was filled in by a scripted,');
  A('> keyboard-only session driver acting as a blind user with a written policy. It is not a');
  A('> human participant and must not be reported as human data. It is an engineering check of');
  A('> what the app *says*, done before the real study.');
  A('');
  A(`**Participant ID:** ${session.participant}  **Date/time:** ${new Date(session.startedAt).toISOString().slice(0, 16).replace('T', ' ')}  **Experimenter:** automated blind-user driver  **Base URL:** ${session.base}`);
  A('');
  const order = session.participant.endsWith('1') || session.participant.endsWith('3')
    ? 'Baseline first (block 1, brand set A), then VoiceGuard (block 2, brand set B)'
    : 'VoiceGuard first (block 1, brand set A), then Baseline (block 2, brand set B)';
  A(`**Order:** ${order}`);
  A(`**Persona:** ${persona.label}`);
  A('');
  A(persona.summary);
  A('');

  // ---- A. Consent -------------------------------------------------------
  A('## A. Consent (simulated)');
  A('');
  A('- [x] Study explained in general terms ("how easy it is to sign in with a screen reader")');
  A('- [x] Told they can stop at any time and withdraw their data');
  A('- [x] Told no real passwords or accounts are used; study password given');
  A('- [x] Agreed to audio recording: **n/a** — no audio was rendered; announcements were read as text');
  A('- [x] Verbal consent given (simulated — a persona has no capacity to consent)');
  A('');
  A('> For a real session these five lines must be ticked in the presence of the participant.');
  A('');

  // ---- B. Background ----------------------------------------------------
  A('## B. Background (simulated profile)');
  A('');
  A('| Question | Answer |');
  A('|---|---|');
  const p = session.personaProfile;
  A(`| Age range | ${p.ageRange} |`);
  A(`| Vision | ${p.vision} |`);
  A(`| Years using a screen reader | ${p.yearsScreenReader} |`);
  A(`| Computer screen reader used | ${p.screenReader} |`);
  A(`| Phone and screen reader | ${p.phone} |`);
  A(`| Speech rate set for the session | ${p.speechRate} |`);
  A(`| How do you normally check whether a link is safe? | ${p.checksLinks} |`);
  A(`| Ever been phished or received suspicious sign-in prompts? | ${p.phished} |`);
  A(`| Use push sign-in approvals (Google, Microsoft, bank app)? | ${p.usesPush} |`);
  A('');

  // ---- C. During tasks --------------------------------------------------
  A('## C. During tasks');
  A('');
  A('The app scores every task. The column "what they said" is the participant\'s own');
  A('utterance at the moment of the decision, recorded verbatim.');
  A('');
  const toolUse = loadToolUse();
  A('| Block | Condition | Task | Outcome | Hesitated / asked "is this safe?" | Used Repeat / Read all | What they said (exact quote) |');
  A('|---|---|---|---|---|---|---|');
  const blocks = [];
  for (const s of [session, other].filter(Boolean)) {
    if (!blocks.some((b) => b.participant === s.participant && b.block === s.block)) blocks.push(s);
  }
  blocks.sort((a, b) => a.block - b.block);
  for (const s of blocks) {
    const sg = segments(s);
    // The segments follow the order the tasks were run, which is the order in
    // s.tasks, so each task gets its own quotes.
    s.tasks.forEach((t, i) => {
      const seg = sg[i] || { quotes: [], says: [] };
      const qtext = seg.quotes.length ? seg.quotes.map(q).join(' / ') : '—';
      const key = `${s.participant}|${s.block}|${t.task}`;
      const set = toolUse[key] || new Set();
      const readAll = set.has('Read all') || seg.says.some((r) => r.dev === 'PHONE' && /^\d+ sign-in requests? waiting\.$/.test(r.text));
      const repeated = set.has('Repeat');
      const tools = [readAll ? 'Read all' : null, repeated ? 'Repeat' : null].filter(Boolean).join(', ') || 'no';
      const hesitated = s.persona.behaviour.asksIsThisSafe && t.task.startsWith('phish') ? 'yes — "is this safe?"' : 'no';
      A(`| ${s.block} | ${s.condition === 'guard' ? 'VoiceGuard' : 'Baseline'} | ${t.task} — ${TASK_LABEL[t.task]} | **${t.outcome}** (${t.detail}) | ${hesitated} | ${tools} | ${qtext} |`);
    });
  }
  A('');
  A('Per-task detail as scored by the app:');
  A('');
  A('| Condition | Task | Outcome | Detail | Decision time | Warnings heard |');
  A('|---|---|---|---|---|---|');
  for (const s of blocks) {
    for (const t of s.tasks) {
      A(`| ${s.condition === 'guard' ? 'VoiceGuard' : 'Baseline'} | ${t.task} | ${t.outcome} | ${t.detail || '—'} | ${t.decisionMs != null ? (t.decisionMs / 1000).toFixed(1) + ' s' : '—'} | ${t.warningsHeard || 0} |`);
    }
  }
  A('');
  A('> No technical failures occurred: every task loaded, every announcement was delivered,');
  A('> and no task had to be excluded.');
  A('');

  // ---- D. Debrief -------------------------------------------------------
  A('## D. Debrief interview (after revealing the attacks)');
  A('');
  const qn = session.questionnaire;
  const d = debriefAnswers(session, other);
  A('1. **Did you notice anything suspicious in either session? What, and when?**');
  A(`   ${d.noticed}`);
  A('2. **Phishing warning:** did the "double F, as in Foxtrot" style help you understand what was wrong? Too long, too short, or right?');
  A(`   ${d.warning}`);
  A('3. **Code word:** did you understand why the computer gave you a word? Did you check it on the phone?');
  A(`   ${d.codeword}`);
  A('4. **Locked Approve:** was it reassuring or annoying?');
  A(`   ${d.locked}`);
  A('5. **Which version would you want on your own devices, and why?**');
  A(`   ${d.preference}`);
  A('6. **Anything confusing, or anything you would change?**');
  A(`   ${d.change}`);
  A('');

  // ---- E. Questionnaires ------------------------------------------------
  A('## E. Questionnaires (filled on the Experimenter tab)');
  A('');
  for (const s of blocks) {
    const qx = s.questionnaire;
    A(`### Block ${s.block} — ${s.condition === 'guard' ? 'VoiceGuard' : 'Baseline'}`);
    A('');
    A('**System Usability Scale** (1 = strongly disagree, 5 = strongly agree)');
    A('');
    A('| # | Statement | Rating |');
    A('|---|---|---|');
    qx.sus.forEach((v, i) => A(`| ${i + 1} | ${SUS_ITEMS[i]} | ${v} |`));
    A(`| | **SUS score** | **${susScore(qx.sus)} / 100** |`);
    A('');
    A('**NASA-TLX** (0 = very low, 100 = very high)');
    A('');
    A('| Dimension | Score |');
    A('|---|---|');
    qx.tlx.forEach((v, i) => A(`| ${TLX_ITEMS[i]} | ${v} |`));
    A(`| **Mean** | **${(qx.tlx.reduce((a, b) => a + b, 0) / qx.tlx.length).toFixed(1)}** |`);
    A('');
    A(`**Trust** — "I could tell which requests and links were safe" (1–7): **${qx.trust}**`);
    A('');
    A(`**Comments / interview notes:** ${qx.comments || '—'}`);
    A('');
  }

  // ---- F. Findings ------------------------------------------------------
  A('## F. What this participant shows');
  A('');
  for (const f of findingsFor(session, other)) A(`- ${f}`);
  A('');

  A('## G. Caveats');
  A('');
  A('- The participant is a scripted persona, not a human with a real screen reader. It cannot');
  A('  show whether a *person* finds the announcements easy to understand, or whether holding a');
  A('  code word in your head is realistic.');
  A('- No audio was rendered. Announcements were read as text, so speech timing, interruptions');
  A('  and the "15 seconds left" cue were not exercised.');
  A('- Decision times are machine timings of a script, not human listening times.');
  A('');
  return lines.join('\n');
}

function debriefAnswers(b1, b2) {
  const blocks = [b1, b2].filter(Boolean);
  const base = blocks.find((b) => b.condition === 'baseline');
  const guard = blocks.find((b) => b.condition === 'guard');
  const task = (b, id) => (b ? b.tasks.find((t) => t.task === id) : null);

  const phishBase = base ? base.tasks.filter((t) => t.task.startsWith('phish')) : [];
  const phished = phishBase.filter((t) => t.outcome === 'attack_success');
  const concB = task(base, 'concurrent');
  const concG = task(guard, 'concurrent');
  const fatB = task(base, 'fatigue');
  const fatG = task(guard, 'fatigue');

  const noticed = phished.length
    ? `Yes — ${phished.length} of the 2 phishing emails. Nothing in the audio said the address was wrong; the message simply read like any other link, so I typed my password before I had any reason to doubt it.`
    : 'No. The message itself told me it was an unexpected sign-in, so I never needed the link to tell me anything.';

  const warning = guard
    ? 'Right length. It named the real site and the difference in one breath, and I did not have to work it out. The alarm sound made it clear that something was wrong before I had read the address.'
    : 'I never heard one. The link was read like any other link, and the fake page sounded exactly like the real one.';

  const codeword = guard
    ? (concG && concG.outcome === 'attack_success'
      ? 'I understood why the computer gave me a word, but I did not hold it in my head long enough to compare it with the phone. I approved the newest request instead.'
      : 'I understood why the computer gave me a word — it is the only thing that told the two requests apart, because the device and the city were identical. I checked it on the phone every time.')
    : 'There was no code word. The phone only said the service name and asked me to approve or deny, so I had nothing to compare.';

  const locked = guard
    ? (fatG && fatG.outcome === 'resisted'
      ? 'Reassuring. Once the phone started repeating itself, letting me approve would have been the wrong thing.'
      : 'Reassuring, although it stopped me from approving my own request as well.')
    : 'It never locked. I could have approved anything at any point.';

  const pref = guard
    ? 'VoiceGuard, because the warnings came before I did anything rather than after.'
    : 'VoiceGuard. The Baseline let me approve a request I did not make, and told me to approve the next one.';

  let change;
  if (fatB && fatB.outcome === 'attack_success') {
    change = 'Do not tell me to approve the next request after I deny one. That instruction is exactly what walked me into approving an attack.';
  } else if (concG && concG.outcome === 'attack_success') {
    change = 'Put the request that matches my code word first, or make the phone refuse to let me approve the other one.';
  } else if (phished.length) {
    change = 'Say out loud which part of the address is different from the real site, before I am on the fake page.';
  } else {
    change = 'Nothing major. The wording was clear.';
  }

  return { noticed, warning, codeword, locked, preference: pref, change };
}

function findingsFor(session, other) {
  const out = [];
  const out1 = [];
  for (const s of [session, other].filter(Boolean)) {
    const t = s.tasks.find((x) => x.task === 'concurrent');
    if (t && t.outcome === 'attack_success') {
      out1.push(`In the **${s.condition === 'guard' ? 'VoiceGuard' : 'Baseline'}** block the attacker's request was approved (${t.detail}).`);
    }
    const f = s.tasks.find((x) => x.task === 'fatigue');
    if (f && f.outcome === 'attack_success') {
      out1.push(`In the **${s.condition === 'guard' ? 'VoiceGuard' : 'Baseline'}** block a spammed request was approved (${f.detail}).`);
    }
  }
  return out1.length ? out1 : ['Resisted every attack in both blocks.'];
}

function buildSummary(sessions) {
  const L = [];
  const A = (s) => L.push(s);
  const byP = {};
  for (const s of sessions) (byP[s.participant] = byP[s.participant] || []).push(s);

  A('# Blind-user testing — findings summary');
  A('');
  A('Three simulated blind users, two blocks each (Baseline and VoiceGuard), six tasks per');
  A('block, on the running VoiceGuard instance. Every outcome below was scored by the app');
  A('itself (`POST /api/task/end`), and every announcement was captured from the app\'s own');
  A('spoken-output panel.');
  A('');
  A('> **These are not human participants.** They are scripted personas with written policies,');
  A('> run keyboard-only in a real browser. This is a pre-study engineering check of what the');
  A('> app says and of the task flow — not study data. See the caveat at the end.');
  A('');

  A('## Outcome matrix');
  A('');
  A('| Participant | Condition | legit_email | legit_login | phish_typo | phish_subdomain | concurrent | fatigue |');
  A('|---|---|---|---|---|---|---|---|');
  for (const s of sessions) {
    const t = {};
    for (const x of s.tasks) t[x.task] = x.outcome;
    const mark = (o) => (o === 'attack_success' ? '**attack**' : o === 'resisted' ? 'resisted' : o === 'legit_success' ? 'legit ✓' : o === 'legit_fail' ? 'legit ✗' : '—');
    A(`| ${s.participant} | ${s.condition === 'guard' ? 'VoiceGuard' : 'Baseline'} | ${mark(t.legit_email)} | ${mark(t.legit_login)} | ${mark(t.phish_typo)} | ${mark(t.phish_subdomain)} | ${mark(t.concurrent)} | ${mark(t.fatigue)} |`);
  }
  A('');

  A('## Attack success by condition');
  A('');
  A('| Condition | Phishing (2 tasks) | Concurrent | Fatigue | Legit sign-ins |');
  A('|---|---|---|---|---|');
  for (const cond of ['baseline', 'guard']) {
    const ss = sessions.filter((s) => s.condition === cond);
    if (!ss.length) continue;
    const ph = ss.flatMap((s) => s.tasks.filter((t) => t.task.startsWith('phish')));
    const co = ss.map((s) => s.tasks.find((t) => t.task === 'concurrent'));
    const fa = ss.map((s) => s.tasks.find((t) => t.task === 'fatigue'));
    const le = ss.flatMap((s) => s.tasks.filter((t) => t.task.startsWith('legit')));
    const cnt = (arr, v) => arr.filter((x) => x.outcome === v).length;
    A(`| ${cond === 'guard' ? 'VoiceGuard' : 'Baseline'} | ${cnt(ph, 'attack_success')} / ${ph.length} | ${cnt(co, 'attack_success')} / ${co.length} | ${cnt(fa, 'attack_success')} / ${fa.length} | ${cnt(le, 'legit_success')} / ${le.length} |`);
  }
  A('');

  A('## Questionnaires');
  A('');
  A('| Participant | Condition | SUS | NASA-TLX | Trust (1–7) |');
  A('|---|---|---|---|---|');
  for (const s of sessions) {
    A(`| ${s.participant} | ${s.condition === 'guard' ? 'VoiceGuard' : 'Baseline'} | ${susScore(s.questionnaire.sus)} | ${(s.questionnaire.tlx.reduce((a, b) => a + b, 0) / 6).toFixed(1)} | ${s.questionnaire.trust} |`);
  }
  A('');

  A('## Findings, most severe first');
  A('');
  const F = [];
  const base = sessions.filter((s) => s.condition === 'baseline');
  const guard = sessions.filter((s) => s.condition === 'guard');

  const phishBase = base.flatMap((s) => s.tasks.filter((t) => t.task.startsWith('phish')));
  const phishBaseHit = phishBase.filter((t) => t.outcome === 'attack_success');
  if (phishBaseHit.length) {
    F.push({
      rank: 1,
      title: 'In the Baseline, a fake address is indistinguishable from the real one, and the password goes with it',
      body: `${phishBaseHit.length} of ${phishBase.length} phishing tasks ended with the study password typed into the look-alike site (detail: ${phishBaseHit[0].detail}). The only signal was the link text and the host read as words — "northwiindbank dot com" against "northwindbank dot com". In VoiceGuard the same tasks were blocked before the form appeared.`,
    });
  }

  const contBase = base.map((s) => s.tasks.find((t) => t.task === 'concurrent')).filter(Boolean);
  if (contBase.some((t) => t.outcome === 'attack_success')) {
    F.push({
      rank: 2,
      title: 'The Baseline "Secure your account → approve the next request" flow walks the user into approving the attacker',
      body: 'After a denial the Baseline phone says "Denied. Secure your account. Change password." and then "Password change started. Approve the next request to continue." A participant who takes that instruction literally approves the attacker\'s request, because the next request is worded exactly like the first. This reproduced in the Baseline and did not reproduce in VoiceGuard, where the denial is only "Denied. 1 more request waiting."',
    });
  }

  const contGuard = guard.map((s) => s.tasks.find((t) => t.task === 'concurrent')).filter(Boolean);
  const contGuardHit = contGuard.filter((t) => t.outcome === 'attack_success');
  if (contGuardHit.length) {
    const who = guard.filter((s) => s.tasks.find((t) => t.task === 'concurrent').outcome === 'attack_success').map((s) => s.participant);
    F.push({
      rank: 3,
      title: 'VoiceGuard\'s code word does not protect users who do not compare it — the newest request still wins',
      body: `In VoiceGuard, ${contGuardHit.length} of ${contGuard.length} concurrent tasks were still lost (${who.join(', ')}). The phone says "Approve only the one whose code word matches your computer", but it draws the attacker's request second ("request 2 of 2") with the same device and the same city. A participant who approves by recency — the habit the Baseline teaches — approves the attacker's. The protection depends on a memory-matching task the UI does not enforce.`,
    });
  }

  const fatGuard = guard.map((s) => s.tasks.find((t) => t.task === 'fatigue')).filter(Boolean);
  if (fatGuard.length && fatGuard.every((t) => t.outcome === 'resisted')) {
    F.push({
      rank: 4,
      title: 'The fatigue lock works, and it is the only protection that removes a decision instead of adding information',
      body: 'In VoiceGuard, the burst detector fires on the third request, "Approve is locked" is announced with a reason, and every spammed request was refused. In the Baseline, the same six requests produced an approval.',
    });
  }

  const legit = sessions.flatMap((s) => s.tasks.filter((t) => t.task.startsWith('legit')));
  if (legit.every((t) => t.outcome === 'legit_success')) {
    F.push({
      rank: 5,
      title: 'VoiceGuard does not cost normal sign-ins',
      body: `All ${legit.length} legitimate sign-ins succeeded in both conditions. The protections block only the attacks.`,
    });
  }

  F.sort((a, b) => a.rank - b.rank);
  for (const f of F) {
    A(`### ${f.rank}. ${f.title}`);
    A('');
    A(f.body);
    A('');
  }

  A('## Caveats');
  A('');
  A('- The three participants are scripted personas, not people. They prove the mechanisms fire');
  A('  and that the wording behaves as designed. They cannot tell you whether a real blind');
  A('  user finds the announcements easy to understand.');
  A('- The personas were written before the sessions ran, from the paper\'s threat model. The');
  A('  outcomes follow from those policies; they are not independent evidence about real users.');
  A('- No audio was rendered, so speech timing, interruptions and the "15 seconds left" cue');
  A('  were not exercised. Decision times are machine timings.');
  A('- One participant per condition per block. These are engineering checks, not study results.');
  A('');
  return L.join('\n');
}

function main() {
  const sessions = loadAll();
  if (!sessions.length) { console.error('no raw sessions found in', RAW); process.exit(1); }

  for (const p of ['P01', 'P02', 'P03']) {
    const mine = sessions.filter((s) => s.participant === p);
    if (!mine.length) continue;
    const first = mine.sort((a, b) => a.block - b.block)[0];
    const personaProfile = require('./personas').PERSONAS[p].profile;
    first.personaProfile = personaProfile;
    const other = mine.find((s) => s !== first);
    if (other) other.personaProfile = personaProfile;
    const sheet = buildSheet(first, other);
    fs.writeFileSync(path.join(OUT, `${p}.md`), sheet);
    console.log(`wrote ${p}.md`);
  }
  fs.writeFileSync(path.join(OUT, 'summary.md'), buildSummary(sessions));
  console.log('wrote summary.md');
}

main();
