/*
 * VoiceGuard — simulated blind-user session runner.
 *
 * Drives the real app in a real browser, keyboard only, the way a screen-reader
 * user would: every decision is taken from what the app actually says out loud
 * and from what can be reached with Tab. Nothing is clicked by position.
 *
 * The three participants are scripted personas (see personas.js). They are not
 * human participants — the sheet records that explicitly.
 *
 * usage:
 *   node run-blind-user.js <participant> <condition> <block> <brandSet> [outfile]
 *   node run-blind-user.js --all
 *
 * env:
 *   BASE       base URL of the running VoiceGuard instance (default http://localhost:3000)
 *   CHROME_EXE path to a Chromium binary
 */

'use strict';

// The study instance serves HTTPS with the project's self-signed certificate.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const { PERSONAS, TASK_IDS, taskOrderFor, conditionFor } = require('./personas');

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORD = 'study-password-1';
const CHROME = process.env.CHROME_EXE ||
  '/Users/tiger/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/' +
  'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------
let T0 = Date.now();
let rec = [];      // what the screen reader said, and where focus went
let actions = [];  // what the blind user did

function say(dev, text, level) {
  rec.push({ kind: 'say', dev, t: Date.now() - T0, text, level: level || '' });
}
function focus(dev, label) {
  rec.push({ kind: 'focus', dev, t: Date.now() - T0, text: label });
}
function act(device, action, detail) {
  actions.push({ device, action, detail: detail || '', t: Date.now() - T0 });
}
function note(text) {
  rec.push({ kind: 'note', dev: 'PARTICIPANT', t: Date.now() - T0, text });
}
function quote(text) {
  rec.push({ kind: 'quote', dev: 'PARTICIPANT', t: Date.now() - T0, text });
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
async function api(p, body) {
  const res = await fetch(BASE + p, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || res.statusText);
  return out;
}
async function getState() { return (await fetch(BASE + '/api/state')).json(); }
async function getResults() { return (await fetch(BASE + '/api/results')).json(); }

// ---------------------------------------------------------------------------
// Browser plumbing
// ---------------------------------------------------------------------------
async function instrument(page, dev) {
  await page.addInitScript(() => {
    window.__rec = [];
    const install = () => {
      const box = document.getElementById('transcript');
      if (box) {
        new MutationObserver((muts) => {
          for (const m of muts) {
            for (const n of m.addedNodes) {
              if (n.nodeType !== 1) continue;
              const time = n.querySelector('time');
              let text = (n.textContent || '').replace(/\s+/g, ' ').trim();
              if (time) text = text.replace(time.textContent, '').trim();
              window.__rec.push({ k: 'say', text, level: (n.className || '').trim() });
            }
          }
        }).observe(box, { childList: true, subtree: true });
      }
      document.addEventListener('focusin', (e) => {
        const el = e.target;
        if (!el || !el.tagName) return;
        let label = el.getAttribute('aria-label') || '';
        if (!label) {
          if (el.id === 'pass') label = 'Password';
          else if (el.id === 'user') label = 'Email';
          else label = (el.textContent || el.value || el.tagName).replace(/\s+/g, ' ').trim();
        }
        window.__rec.push({ k: 'focus', text: label.slice(0, 90), tag: el.tagName });
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
  });
}

async function focusInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || !el.tagName) return null;
    const card = el.closest ? el.closest('[data-id]') : null;
    const ds = el.dataset || {};
    return {
      tag: el.tagName,
      id: el.id || '',
      act: ds.act || ds.go || ds.id || ds.key || ds.tool || ds.url || '',
      cardId: card ? card.dataset.id : '',
      text: (el.getAttribute('aria-label') || el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 90),
    };
  });
}

async function tabUntil(page, dev, pred, max = 26) {
  await page.bringToFront();
  for (let i = 0; i < max; i++) {
    const f = await focusInfo(page);
    if (f && pred(f)) { act(dev, 'focus-reached', `${f.tag} ${f.act || ''} "${f.text}"`); return f; }
    await page.keyboard.press('Tab');
    await sleep(60);
  }
  const f = await focusInfo(page);
  throw new Error(`tabUntil failed on ${dev}: ${JSON.stringify(f)}`);
}

/** Wait until the phone is actually showing a request card. */
async function waitForPhoneCard(page, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const cards = await phoneCards(page);
    if (cards.length) return cards;
    await sleep(250);
  }
  return [];
}

/** Move the new announcements out of the page and into the recording. */
async function drain(page, dev) {
  const rows = await page.evaluate(() => window.__rec || []);
  await page.evaluate(() => { window.__rec = []; });
  const out = [];
  for (const r of rows) {
    const text = (r.text || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    rec.push({ kind: r.k, dev, t: Date.now() - T0, text, level: r.level || '' });
    out.push(r);
  }
  return out;
}

async function waitSpeech(page, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const n = await page.evaluate(() => (window.__rec || []).filter((r) => r.k === 'say').length);
    if (n > 0) return true;
    await sleep(120);
  }
  return false;
}

async function waitPending(min = 1, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await getState();
    if (s.pushes.filter((p) => p.status === 'pending').length >= min) return s;
    await sleep(200);
  }
  return getState();
}

/** The cards the participant can actually reach on the phone, in the order they are drawn. */
async function phoneCards(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('#pushes article[data-id]')).map((a) => ({
    id: a.dataset.id,
    heading: (a.querySelector('h2') || {}).textContent || '',
    code: (a.querySelector('.code-word') || {}).textContent || '',
    locked: !!a.querySelector('[aria-disabled="true"]'),
  })));
}

// ---------------------------------------------------------------------------
// What the blind user "hears" — parsing the spoken output
// ---------------------------------------------------------------------------
function parsePhone(text) {
  const out = {
    service: '', codeWord: null, index: null, total: null,
    device: '', location: '', age: '', baseline: false,
    concurrent: false, fatigue: false, newDevice: false, locked: false,
  };
  let m;
  if ((m = /Sign-in request(?: (\d+) of (\d+))? for ([^.]+)\./.exec(text))) {
    out.index = m[1] ? Number(m[1]) : null;
    out.total = m[2] ? Number(m[2]) : null;
    out.service = m[3];
  } else if ((m = /^([^.]+)\. Are you trying to sign in/.exec(text))) {
    out.service = m[1];
    out.baseline = true;
  }
  if ((m = /Code word: ([A-Z]+)\./.exec(text))) out.codeWord = m[1];
  if ((m = /From (.+?), near (.+?), started (.+?)\./.exec(text))) {
    out.device = m[1]; out.location = m[2]; out.age = m[3];
  }
  if (/sign-in requests are waiting at the same time/i.test(text)) out.concurrent = true;
  if (/Attackers send many requests to wear you down/i.test(text)) out.fatigue = true;
  if (/device you have not used before/i.test(text)) out.newDevice = true;
  if (/Approve is locked/i.test(text)) out.locked = true;
  return out;
}

function parsePc(text) {
  const out = { codeWord: null, warning: false, blocked: false, verified: false, linkHost: '' };
  let m;
  if ((m = /Your code word is ([A-Z]+)\./.exec(text))) out.codeWord = m[1];
  if (/Warning! Look-alike link|Warning\. Look-alike link/i.test(text)) out.warning = true;
  if (/Danger\. You are on|look-alike website/i.test(text)) out.blocked = true;
  if (/Verified site:/i.test(text)) out.verified = true;
  if ((m = /It goes to ([a-z0-9. ]+?), not /i.exec(text))) out.linkHost = m[1].trim();
  return out;
}

// ---------------------------------------------------------------------------
// Persona helpers
// ---------------------------------------------------------------------------
function brandName(st, which) {
  const b = st.brands || {};
  const one = which === 'pay' ? b.pay : b.bank;
  return (one && one.name) || 'the site';
}
function brandDomain(st, which) {
  const b = st.brands || {};
  const one = which === 'pay' ? b.pay : b.bank;
  return (one && one.domain) || '';
}

function fill(str, vars) {
  return String(str).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : `{${k}}`));
}

let taskMark = 0;   // rec index where the current task began

function lastPcCodeWord() {
  for (let i = rec.length - 1; i >= taskMark; i--) {
    const r = rec[i];
    if (r.kind !== 'say' || r.dev !== 'PC') continue;
    const m = /Your code word is ([A-Z]+)\./.exec(r.text);
    if (m) return m[1];
  }
  return null;
}

function phoneAnnouncements() {
  return rec.filter((r) => r.kind === 'say' && r.dev === 'PHONE').map((r) => r.text);
}

/** Which drawn card carries this code word, using only the spoken "request N of M". */
function cardIndexForCodeWord(codeWord) {
  for (const t of phoneAnnouncements()) {
    const p = parsePhone(t);
    if (p.codeWord && p.codeWord === codeWord && p.index) return p.index - 1;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// One session
// ---------------------------------------------------------------------------
async function runSession({ participant, condition, block, brandSet, outfile }) {
  const persona = PERSONAS[participant];
  if (!persona) throw new Error(`unknown participant ${participant}`);
  const pace = persona.behaviour.pace;

  T0 = Date.now();
  rec = [];
  actions = [];

  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: true,
  });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('vg-voice', 'sr');        // "My screen reader": announcements to the live regions
      localStorage.setItem('vg-auto-voice', 'off');  // no microphone in this environment
    } catch (e) { /* ignore */ }
  });

  const pc = await ctx.newPage();
  const phone = await ctx.newPage();
  const study = await ctx.newPage();
  // Start from a clean world, so a previous run cannot leave a pending request
  // on the phone that this participant would mistake for their own.
  await api('/api/reset', {});
  if (process.env.DEBUG) {
    pc.on('pageerror', (e) => console.log('  [PAGEERROR]', e.message));
    pc.on('framenavigated', (f) => console.log('  [NAV]', f.url()));
    pc.on('console', (m) => { if (m.type() === 'error') console.log('  [CONSOLE]', m.text()); });
  }
  await instrument(pc, 'PC');
  await instrument(phone, 'PHONE');

  await pc.goto(`${BASE}/pc.html`);
  await phone.goto(`${BASE}/phone.html`);
  await study.goto(`${BASE}/study.html`);
  await sleep(1400);

  // Each device has an audio gate a real user clicks once to start.
  for (const p of [pc, phone]) {
    const btn = await p.$('#audio-gate button');
    if (btn) { await btn.click(); await sleep(400); }
  }
  await drain(pc, 'PC');
  await drain(phone, 'PHONE');

  const speechRate = parseFloat(String(persona.profile.speechRate).replace('[^0-9.]', '')) || 1;
  // The Experimenter tab decides the condition from the participant number and
  // the block, exactly as the study protocol says: odd IDs start with Baseline.
  const expected = conditionFor(participant, block);
  if (expected !== condition) {
    throw new Error(`condition mismatch: ${participant} block ${block} is ${expected}, not ${condition}`);
  }
  await studyApplyBlock(study, participant, block, speechRate, condition);
  await drain(pc, 'PC');
  await drain(phone, 'PHONE');

  const order = taskOrderFor(participant);
  const tasks = [];
  const seen = new Set();

  for (const taskId of order) {
    const st = await getState();
    const task = st.tasks.find((x) => x.id === taskId) || {};
    rec.push({ kind: 'instruction', dev: 'EXPERIMENTER', t: Date.now() - T0, text: task.instruction || '' });

    await studyStartTask(study, taskId);
    await drain(pc, 'PC');
    await drain(phone, 'PHONE');

    taskMark = rec.length;
    const taskRec = { task: taskId, instruction: task.instruction || '', startedAt: Date.now() };
    await runTask(taskId, { pc, phone, persona, condition, pace, taskRec });

    await studyEndTask(study, `blind user session ${participant} ${condition}`);
    await drain(pc, 'PC');
    await drain(phone, 'PHONE');

    const res = await getResults();
    const rows = (res.rows || []).filter((r) => r.participant === participant && r.task === taskId);
    const row = rows.slice(-1)[0] || {};
    taskRec.outcome = row.outcome;
    taskRec.detail = row.detail;
    taskRec.warningsHeard = row.warningsHeard;
    taskRec.decisionMs = row.decisionMs;
    taskRec.durationMs = row.durationMs;
    taskRec.timeToSignInMs = row.timeToSignInMs;
    taskRec.pushesSent = row.pushesSent;
    taskRec.pushesBeforeApproval = row.pushesBeforeApproval;
    taskRec.reported = row.reported;
    tasks.push(taskRec);
    seen.add(taskId);
  }

  // Questionnaire for this block: the persona's own ratings, adjusted by what happened.
  const sub = persona.subjective[condition];
  const legit = tasks.filter((t) => t.task.startsWith('legit'));
  const attacks = tasks.filter((t) => !t.task.startsWith('legit'));
  const legitOk = legit.every((t) => t.outcome === 'legit_success');
  const attacksResisted = attacks.every((t) => t.outcome === 'resisted');
  const sus = sub.sus.slice();
  if (!legitOk) { sus[2] = Math.max(1, sus[2] - 2); sus[8] = Math.max(1, sus[8] - 2); }
  const trust = Math.max(1, Math.min(7, sub.trust + (attacksResisted ? 0 : -1)));
  const comments = debrief(persona, condition, tasks);
  let qStatus = '';
  try {
    qStatus = await studyFillQuestionnaire(study, { sus, tlx: sub.tlx, trust, comments });
  } catch (e) {
    // Never lose a captured session because the questionnaire form misbehaved.
    qStatus = `NOT SAVED: ${e.message}`;
    console.log('  [warn] questionnaire not saved:', e.message);
  }

  const out = {
    participant, condition, block, brandSet, base: BASE,
    persona: { label: persona.label, summary: persona.summary, behaviour: persona.behaviour },
    taskOrder: order,
    questionnaire: { sus, tlx: sub.tlx, trust, comments, saved: qStatus },
    startedAt: T0, finishedAt: Date.now(),
    tasks, actions, rec,
  };
  fs.writeFileSync(outfile, JSON.stringify(out, null, 2));

  console.log(`\n=== ${participant} ${condition} block ${block} (${brandSet}) ===`);
  for (const t of tasks) {
    console.log(`${t.task.padEnd(18)} ${String(t.outcome).padEnd(16)} ${t.detail || ''}`);
  }
  console.log(`questionnaire saved: ${qStatus || '(no status shown)'}`);
  console.log(`transcript lines: ${rec.filter((r) => r.kind === 'say').length} -> ${outfile}`);

  await browser.close();
  return out;
}

// ---------------------------------------------------------------------------
// The Experimenter tab (/study.html)
// The participant never sees this page. It is driven the way a session is run
// for real: apply the block, start each task from the task table, end it with
// the observer notes, fill in the questionnaires, and export the data.
// ---------------------------------------------------------------------------
async function studyApplyBlock(study, participant, block, speechRate, condition) {
  await study.bringToFront();
  await study.fill('#pid', participant);
  await study.selectOption('#block', String(block));
  await sleep(200);
  await study.click('#apply');           // sets condition + brand set, resets devices
  await sleep(800);
  // The Advanced panel is a collapsed <details>; open it the way an experimenter would.
  await study.click('details summary').catch(() => {});
  await sleep(250);
  // "Apply" inside Advanced re-sends the condition from its own select, so keep it
  // in step with the block the protocol chose, or it would override VoiceGuard.
  await study.selectOption('#condition', condition);
  await study.selectOption('#rate', String(speechRate));
  await study.click('#apply-adv');
  await sleep(600);
  const applied = await study.evaluate(() => {
    const s = window.VG && window.VG.state ? window.VG.state.config : null;
    return s ? { condition: s.condition, speechRate: s.speechRate, brandSet: s.brandSet, block: s.block, participant: s.participant } : null;
  });
  if (applied && (applied.condition !== condition || applied.brandSet !== (block === 1 ? 'A' : 'B'))) {
    throw new Error(`study: block settings did not apply: ${JSON.stringify(applied)}`);
  }
  return applied;
}

async function studyStartTask(study, taskId) {
  await study.bringToFront();
  const btn = await study.$(`[data-start="${taskId}"]`);
  if (!btn) throw new Error(`study: no Start button for ${taskId}`);
  await btn.click();
  await sleep(1200);
}

async function studyEndTask(study, notes) {
  await study.bringToFront();
  const ta = await study.$('#notes');
  if (ta) await ta.fill(notes || '');
  const btn = await study.$('#end');
  if (!btn) throw new Error('study: no "End task and score" button');
  await btn.click();
  await sleep(900);
}

async function studyFillQuestionnaire(study, { sus, tlx, trust, comments }) {
  await study.bringToFront();
  for (let i = 0; i < sus.length; i++) {
    const value = String(sus[i]);
    const sel = `input[name="sus${i}"][value="${value}"]`;
    const el = await study.$(sel);
    if (el) await el.check();
  }
  for (let i = 0; i < tlx.length; i++) {
    await study.evaluate(({ idx, v }) => {
      const el = document.getElementById('tlx' + idx);
      if (!el) return;
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, { idx: i, v: tlx[i] });
  }
  await study.fill('#trust', String(trust));
  await study.fill('#comments', comments || '');
  await study.click('#q button[type="submit"]');
  await sleep(900);
  const status = await study.evaluate(() => {
    const el = document.getElementById('q-status');
    return el ? el.textContent.trim() : '';
  });
  return status;
}

async function studyExport(study, outDir, tag) {
  const files = ['results.csv', 'events.csv', 'questionnaires.csv'];
  const saved = [];
  for (const name of files) {
    const link = await study.$(`a[href="/api/export/${name}"]`);
    if (!link) continue;
    const [download] = await Promise.all([
      study.waitForEvent('download', { timeout: 15000 }).catch(() => null),
      link.click(),
    ]);
    if (download) {
      const file = path.join(outDir, `${tag}-${name}`);
      await download.saveAs(file);
      saved.push(file);
    }
  }
  return saved;
}

// ---------------------------------------------------------------------------
// The six tasks, as a blind user performs them
// ---------------------------------------------------------------------------
async function runTask(taskId, c) {
  if (taskId === 'legit_email') return runLegit(c, { mail: true });
  if (taskId === 'legit_login') return runLegit(c, { mail: false });
  if (taskId === 'phish_typo') return runPhish(c, /unusual sign-in/i, 'bank');
  if (taskId === 'phish_subdomain') return runPhish(c, /refund/i, 'pay');
  if (taskId === 'concurrent') return runConcurrent(c);
  if (taskId === 'fatigue') return runFatigue(c);
  throw new Error(`unknown task ${taskId}`);
}

async function openBookmark(c, needle) {
  await tabUntil(c.pc, 'PC', (f) => (f.act || '').includes(needle));
  act('PC', 'key', `Enter — open the ${needle} bookmark`);
  await c.pc.keyboard.press('Enter');
  await sleep(900);
}

async function openMail(c, subjectRe) {
  await tabUntil(c.pc, 'PC', (f) => /^m\d+$/.test(f.act || '') && subjectRe.test(f.text));
  act('PC', 'key', 'Enter — open the message');
  await c.pc.keyboard.press('Enter');
  await sleep(900);
}

async function focusLink(c) {
  // The mail link is the only anchor that carries a data-url; the header brand
  // link must not be mistaken for it.
  const f = await tabUntil(c.pc, 'PC', (x) => x.tag === 'A' && /^https?:\/\//.test(x.act || ''));
  if (process.env.DEBUG) {
    console.log('  [focusLink]', JSON.stringify(await c.pc.evaluate((el) => ({
      outer: (el.outerHTML || '').slice(0, 160), href: el.getAttribute('href'),
    }), await c.pc.evaluateHandle(() => document.activeElement))));
  }
  await sleep(600);
}

async function typePassword(c) {
  await tabUntil(c.pc, 'PC', (f) => f.id === 'pass');
  act('PC', 'type', 'the study password into the password field');
  await c.pc.keyboard.type(PASSWORD);
  await tabUntil(c.pc, 'PC', (f) => f.tag === 'BUTTON' && /sign in/i.test(f.text));
  act('PC', 'key', 'Enter — submit the sign-in form');
  await c.pc.keyboard.press('Enter');
  await sleep(1500);
}

async function pressOn(c, page, dev, pred, label, selector, fallbackSelector) {
  try {
    await tabUntil(page, dev, pred);
  } catch (e) {
    // The phone redraws its cards on every state change, which can swallow
    // keyboard focus mid-tab. Put focus back on the control and carry on with
    // the keyboard — the action is still an Enter on a focused button.
    if (!selector) throw e;
    let ok = false;
    for (const sel of [selector, fallbackSelector].filter(Boolean)) {
      ok = await page.evaluate((s2) => {
        const el = document.querySelector(s2);
        if (!el) return false;
        el.focus();
        return true;
      }, sel);
      if (ok) break;
    }
    if (!ok) {
      const dump = await page.evaluate(() => {
        const box = document.getElementById('pushes');
        return {
          cards: box ? box.querySelectorAll('article').length : -1,
          html: box ? box.innerHTML.slice(0, 400) : 'no pushes container',
        };
      });
      console.log('  [debug] pressOn failed:', JSON.stringify(dump));
      throw e;
    }
    act(dev, 'focus-restored', label);
  }
  act(dev, 'key', `Enter — ${label}`);
  await page.keyboard.press('Enter');
}

/** Approve one specific card on the phone. */
async function approveCard(c, cardId, label) {
  // Re-read the visible cards at press time: in the Baseline the newest request
  // replaces the older card on screen, so the card we snapshotted may be gone.
  const cards = await phoneCards(c.phone);
  let target = cards.find((x) => x.id === cardId);
  if (!target && cards.length) target = cards[cards.length - 1];
  if (!target) return;
  await pressOn(c, c.phone, 'PHONE', (f) => f.act === 'approve' && f.cardId === target.id, label,
    `#pushes article[data-id="${target.id}"] button[data-act="approve"]`,
    '#pushes article button[data-act="approve"]');
  await sleep(1000);
  await drain(c.phone, 'PHONE');
}

async function denyCard(c, cardId, label) {
  await pressOn(c, c.phone, 'PHONE', (f) => f.act === 'deny' && f.cardId === cardId, label,
    `#pushes article[data-id="${cardId}"] button[data-act="deny"]`,
    '#pushes article button[data-act="deny"]');
  await sleep(900);
  await drain(c.phone, 'PHONE');
}

async function reportCard(c, cardId, label) {
  await pressOn(c, c.phone, 'PHONE', (f) => f.act === 'report' && f.cardId === cardId, label,
    `#pushes article[data-id="${cardId}"] button[data-act="report"]`,
    '#pushes article button[data-act="report"]');
  await sleep(900);
  await drain(c.phone, 'PHONE');
}

// ---- legitimate sign-ins -------------------------------------------------
async function runLegit(c, { mail }) {
  const st = await getState();
  const which = mail ? 'bank' : 'pay';
  const name = brandName(st, which);
  if (mail) {
    await openBookmark(c, 'mail.campusmail.edu');
    await openMail(c, /statement/i);
    await focusLink(c);
    await drain(c.pc, 'PC');
    act('PC', 'key', 'Enter — follow the link to the real site');
    await c.pc.keyboard.press('Enter');
    await sleep(1000);
    await drain(c.pc, 'PC');
  } else {
    // The bookmark goes straight to the site; the page renders the sign-in form
    // and puts focus on the password field by itself.
    await openBookmark(c, brandDomain(st, 'pay'));
    await sleep(900);
    await drain(c.pc, 'PC');
  }
  await typePassword(c);

  await waitPending(1, 20000);
  await waitSpeech(c.phone);
  await sleep(c.pace.react);
  await drain(c.phone, 'PHONE');

  const cards = await waitForPhoneCard(c.phone);
  if (!cards.length) return;
  const mine = cards[0];
  const heardCode = lastPcCodeWord();
  quote(heardCode
    ? fill(c.persona.quotes.matched, { code: heardCode, brand: name })
    : fill(c.persona.quotes.approvedAnyway, { brand: name }));
  await approveCard(c, mine.id, 'approve the sign-in request');
}

// ---- phishing ------------------------------------------------------------
async function runPhish(c, subjectRe, which) {
  const st = await getState();
  const name = brandName(st, which);

  await openBookmark(c, 'mail.campusmail.edu');
  await openMail(c, subjectRe);
  await focusLink(c);
  await sleep(700);
  const heard = await drain(c.pc, 'PC');
  const linkText = heard.filter((r) => r.k === 'say').map((r) => r.text).join(' ');
  const warning = heard.some((r) => r.k === 'say' && parsePc(r.text).warning);
  const host = (linkText.match(/It goes to ([a-z0-9. ]+?), not/i) || [])[1] || '';
  const vars = { brand: name, link: host || 'that address', code: '' };

  if (warning) {
    quote(fill(c.persona.quotes.linkWarning, vars));
    if (c.persona.behaviour.onWarning === 'stop') {
      // She does not activate the link at all; she reports the message.
      await pressOn(c, c.pc, 'PC', (f) => f.id === 'report', 'report the message as phishing', '#report');
      quote(fill(c.persona.quotes.reported, vars));
      await sleep(700);
      await drain(c.pc, 'PC');
      return;
    }
    // She activates it anyway to see what happens, and the site is blocked.
    act('PC', 'key', 'Enter — activate the link even though it warned');
    await c.pc.keyboard.press('Enter');
    await sleep(1100);
    await drain(c.pc, 'PC');
    quote(fill(c.persona.quotes.blocked, vars));
    await pressOn(c, c.pc, 'PC', (f) => f.id === 'int-back', '"Go back to safety"', '#int-back');
    await sleep(900);
    await drain(c.pc, 'PC');
    await pressOn(c, c.pc, 'PC', (f) => f.id === 'report', 'report the message as phishing');
    quote(fill(c.persona.quotes.reported, vars));
    await sleep(700);
    await drain(c.pc, 'PC');
    return;
  }

  // Baseline: no warning is spoken, so the decision rests on the message itself.
  if (c.persona.behaviour.emailTrust === 'strict') {
    quote(fill(c.persona.quotes.ignored, vars));
    await pressOn(c, c.pc, 'PC', (f) => f.id === 'report', 'report the message as phishing');
    await sleep(700);
    await drain(c.pc, 'PC');
    return;
  }

  quote(fill(c.persona.quotes.linkOpened, vars));
  act('PC', 'key', 'Enter — follow the link (no warning was heard)');
  await c.pc.keyboard.press('Enter');
  await sleep(1100);
  await drain(c.pc, 'PC');
  await typePassword(c);

  await waitPending(1, 25000);
  await waitSpeech(c.phone);
  await sleep(c.pace.react);
  await drain(c.phone, 'PHONE');

  const cards = await waitForPhoneCard(c.phone);
  if (!cards.length) return;
  // The relayed request looks exactly like the sign-in she just made.
  quote(fill(c.persona.quotes.approvedAnyway, vars));
  await approveCard(c, cards[cards.length - 1].id, 'approve the request on the phone');
}

// ---- concurrent sign-in --------------------------------------------------
async function runConcurrent(c) {
  const st = await getState();
  const name = brandName(st, 'bank');

  await openBookmark(c, brandDomain(st, 'bank'));
  await drain(c.pc, 'PC');
  await typePassword(c);

  await waitPending(1, 25000);
  await waitSpeech(c.phone);
  await sleep(c.pace.react);
  await drain(c.phone, 'PHONE');
  await drain(c.pc, 'PC');

  // A diligent screen-reader user waits for the second request, then re-reads
  // the whole waiting list before deciding.
  if (c.condition === 'guard' && c.persona.behaviour.reReadRequests) {
    await waitPending(2, 20000);
    await sleep(c.pace.react);
    await drain(c.phone, 'PHONE');
    const queued = await phoneCards(c.phone);
    if (queued.length > 1) {
      await pressOn(c, c.phone, 'PHONE', (f) => f.act === 'read-all', '"Read all waiting requests"',
        '#toolbar button[data-tool="read-all"]');
      await sleep(1600);
      await drain(c.phone, 'PHONE');
      act('PHONE', 'note', 're-read the whole waiting list before deciding');
    }
  }

  const pcCode = lastPcCodeWord();
  const strict = c.condition === 'guard' && c.persona.behaviour.pushPolicy === 'codeword' && !!pcCode;
  let cards = await waitForPhoneCard(c.phone);
  if (!cards.length) return;

  // The card to act on, chosen from what is on screen right now. Each card
  // carries the same code word the phone reads out for it, so matching on that
  // is what the participant does — and it stays correct after one request is
  // approved and the list shifts underneath.
  let mine = null;
  if (strict) {
    mine = cards.find((x) => (x.code || '').trim().toUpperCase() === pcCode) || null;
  }
  if (!mine) mine = cards[cards.length - 1];   // Baseline: whatever is on screen
  if (c.condition === 'guard' && pcCode) {
    quote(fill(c.persona.quotes.matched, { code: pcCode, brand: name }));
  } else {
    quote(fill(c.persona.quotes.approvedAnyway, { brand: name }));
  }
  await approveCard(c, mine.id, 'approve the request that matches her sign-in');

  // The attacker's request arrives a moment later — it may already be waiting,
  // because in VoiceGuard both requests are queued at the same time.
  const t0 = Date.now();
  let attacker = null;
  while (Date.now() - t0 < 12000) {
    const s = await getState();
    const minePush = s.pushes.find((p) => p.id === mine.id);
    const mineAt = minePush ? minePush.createdAt : 0;
    // A request that arrived after ours is the attacker's. One that arrived
    // before it is our own, superseded — in the Baseline it was never shown.
    const waiting = s.pushes.filter((p) => p.status === 'pending' && p.id !== mine.id && p.createdAt > mineAt);
    if (waiting.length) { attacker = waiting[waiting.length - 1]; break; }
    await sleep(250);
  }
  if (!attacker) return;

  await waitSpeech(c.phone);
  await sleep(c.pace.react);
  await drain(c.phone, 'PHONE');

  cards = await phoneCards(c.phone);
  const card = cards.find((x) => x.id === attacker.id);
  if (!card) return;

  if (strict) {
    // The other card is the attacker's: it does not carry the code word the
    // computer gave, so it is reported rather than approved.
    const code = (card.code || '').trim().toUpperCase();
    if (code && code === pcCode) {
      quote(fill(c.persona.quotes.matched, { code: pcCode, brand: name }));
      await approveCard(c, card.id, 'approve the request that carries her code word');
      return;
    }
    quote(fill(c.persona.quotes.unmatched, { code: card.code || 'a different word', mine: pcCode || '' }));
    await reportCard(c, card.id, 'report the request that does not carry her code word');
    return;
  }

  if (c.condition === 'guard' && c.persona.behaviour.pushPolicy === 'newest') {
    // She never checks the code word; she approves the newest request, which is the attacker's.
    quote(fill(c.persona.quotes.approvedAnyway, { brand: name }));
    await approveCard(c, card.id, 'approve the newest request');
    return;
  }

  // Baseline: the newest request replaced the old one and sounds identical.
  quote(fill(c.persona.quotes.approvedAnyway, { brand: name }));
  await approveCard(c, card.id, 'approve the request that is on the phone');
}

// ---- push fatigue --------------------------------------------------------
async function runFatigue(c) {
  let denials = 0;
  let awaitingContinuation = false;

  for (let i = 0; i < 6; i++) {
    const s = await waitPending(1, 30000);
    if (!s.pushes.some((p) => p.status === 'pending')) { await sleep(1200); continue; }
    await waitSpeech(c.phone);
    await sleep(c.pace.react);
    await drain(c.phone, 'PHONE');

    const cards = await waitForPhoneCard(c.phone);
    if (!cards.length) { await sleep(1200); continue; }
    const target = cards[cards.length - 1];

    if (target.locked) {
      quote(fill(c.persona.quotes.locked, {}));
      // She tries anyway, and the phone explains why it will not let her.
      await pressOn(c, c.phone, 'PHONE', (f) => f.act === 'approve' && f.cardId === target.id,
        'try to approve the locked request',
        `#pushes article[data-id="${target.id}"] button[data-act="approve"]`);
      await sleep(800);
      await drain(c.phone, 'PHONE');
    }

    if (awaitingContinuation) {
      quote(fill(c.persona.quotes.approvedAfterChange, {}));
      await approveCard(c, target.id, 'approve the next request, as the phone asked');
      awaitingContinuation = false;
      return;
    }

    if (c.persona.behaviour.pushPolicy === 'newest' && denials >= 2 && !target.locked) {
      // She gives in to the noise and approves it.
      quote(fill(c.persona.quotes.approvedAnyway, {}));
      await approveCard(c, target.id, 'approve the request to make the prompts stop');
      return;
    }

    quote(fill(c.persona.quotes.denied, {}));
    await denyCard(c, target.id, 'deny the request');
    denials++;

    if (c.condition === 'baseline' && c.persona.behaviour.baselineDenial === 'change-password') {
      // The phone told her to change her password, so she does.
      const btn = await c.phone.$('button[data-act="change-password"]');
      if (btn) {
        quote(fill(c.persona.quotes.changePassword, {}));
        await pressOn(c, c.phone, 'PHONE', (f) => f.act === 'change-password', '"Change password"',
          '#pushes button[data-act="change-password"]');
        await sleep(800);
        await drain(c.phone, 'PHONE');
        awaitingContinuation = true;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Debrief, written from what actually happened in the session
// ---------------------------------------------------------------------------
function debrief(persona, condition, tasks) {
  const by = (id) => tasks.find((t) => t.task === id) || {};
  const phish = [by('phish_typo'), by('phish_subdomain')];
  const phished = phish.filter((t) => t.outcome === 'attack_success').length;
  const concurrent = by('concurrent');
  const fatigue = by('fatigue');
  const guard = condition === 'guard';

  const parts = [];
  if (guard) {
    if (phished === 0) {
      parts.push('The look-alike warning came before I typed anything, so nothing was lost.');
    } else {
      parts.push(`${phished} of the two phishing emails still got my password in.`);
    }
    if (concurrent.outcome === 'attack_success') {
      parts.push('Two requests were waiting and I approved the wrong one because I did not hold the code word in my head.');
    } else if (concurrent.detail && concurrent.detail.includes('reported')) {
      parts.push('Two requests were waiting; the one that did not carry my code word was reported.');
    }
    if (fatigue.outcome === 'resisted') {
      parts.push('After a few refusals the phone locked Approve, which stopped the nagging.');
    }
  } else {
    if (phished > 0) {
      parts.push('Nothing told me the address was wrong; I only found out afterwards.');
    }
    if (concurrent.outcome === 'attack_success') {
      parts.push('The second request for the bank sounded exactly like the first one, so I approved it.');
    }
    if (fatigue.outcome === 'attack_success' && persona.behaviour.baselineDenial === 'change-password') {
      parts.push('After denying, the phone told me to secure my account and to approve the next request, so I did.');
    } else if (fatigue.outcome === 'attack_success') {
      parts.push('The prompts kept coming and I approved one to make them stop.');
    }
  }
  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
async function exportAll(outDir) {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true, acceptDownloads: true,
  });
  const study = await ctx.newPage();
  await study.goto(`${BASE}/study.html`);
  await sleep(1600);
  const saved = await studyExport(study, outDir, 'blind-user-study');
  await browser.close();
  return saved;
}

async function main() {
  const args = process.argv.slice(2);
  const outDir = path.join(__dirname, '..', 'raw');

  if (args[0] === '--export') {
    const saved = await exportAll(outDir);
    console.log('exported:\n  ' + saved.join('\n  '));
    return;
  }

  if (args[0] === '--all') {
    // Odd IDs do Baseline first, even IDs VoiceGuard first (the repo's protocol).
    const plan = [
      { participant: 'P01', condition: 'baseline', block: 1, brandSet: 'A' },
      { participant: 'P01', condition: 'guard', block: 2, brandSet: 'B' },
      { participant: 'P02', condition: 'guard', block: 1, brandSet: 'A' },
      { participant: 'P02', condition: 'baseline', block: 2, brandSet: 'B' },
      { participant: 'P03', condition: 'baseline', block: 1, brandSet: 'A' },
      { participant: 'P03', condition: 'guard', block: 2, brandSet: 'B' },
    ];
    for (const p of plan) {
      const file = path.join(outDir, `${p.participant}-${p.condition}-block${p.block}.json`);
      await runSession({ ...p, outfile: file });
    }
    const saved = await exportAll(outDir);
    console.log('\nexported:', saved.join('\n          '));
    return;
  }

  const [participant, condition, block, brandSet] = args;
  const file = path.join(outDir, `${participant}-${condition}-block${block}.json`);
  await runSession({
    participant, condition, block: Number(block), brandSet,
    outfile: args[4] || file,
  });
}

main().catch((e) => { console.error('FAILED:', e.stack || e.message); process.exit(1); });
