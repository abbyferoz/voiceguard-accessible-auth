/*
 * Trims the exported CSVs to the sessions that are actually in raw/.
 *
 * The app appends every task to its data folder, so retried runs leave extra
 * rows behind. Each final session is the most recent attempt for that
 * participant and condition, so anything older is dropped.
 *
 * usage: npm run clean-exports
 */

'use strict';

const fs = require('fs');
const path = require('path');

const RAW = path.join(__dirname, '..', 'raw');

function parseCsv(text) {
  const lines = text.split('\n').filter((l) => l.length);
  if (!lines.length) return { head: [], rows: [] };
  const head = lines[0].split(',');
  const rows = lines.slice(1).map((l) => l.split(','));
  return { head, rows };
}

function writeCsv(file, head, rows) {
  const out = [head.join(',')];
  for (const r of rows) out.push(r.join(','));
  fs.writeFileSync(file, out.join('\n') + '\n');
  // The app's own export ends every file with a newline.
}

// The final attempt for each participant + condition, from the raw sessions.
const finals = {};
for (const f of fs.readdirSync(RAW).filter((x) => x.endsWith('.json') && !x.includes('blind-user-study'))) {
  const j = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
  const key = `${j.participant}|${j.condition}`;
  if (!finals[key] || finals[key].startedAt < j.startedAt) finals[key] = j;
}
const keepFrom = {};
for (const [key, j] of Object.entries(finals)) keepFrom[key] = j.startedAt;

const resultsFile = path.join(RAW, 'blind-user-study-results.csv');
if (fs.existsSync(resultsFile)) {
  const { head, rows } = parseCsv(fs.readFileSync(resultsFile, 'utf8'));
  const pi = head.indexOf('participant');
  const ci = head.indexOf('condition');
  const ti = head.indexOf('startedAt');
  // Every session contributes exactly six task rows, so the last six rows for
  // a participant + condition are the final attempt — whatever else a retried
  // run left behind in the folder.
  const groups = new Map();
  for (const r of rows) {
    const key = `${r[pi]}|${r[ci]}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const kept = [];
  for (const list of groups.values()) {
    list.sort((a, b) => Number(a[ti]) - Number(b[ti]));
    kept.push(...list.slice(-6));
  }
  kept.sort((a, b) => Number(a[ti]) - Number(b[ti]));
  writeCsv(resultsFile, head, kept);
  console.log(`results.csv: ${rows.length} -> ${kept.length} rows`);
}

const qFile = path.join(RAW, 'blind-user-study-questionnaires.csv');
if (fs.existsSync(qFile)) {
  const { head, rows } = parseCsv(fs.readFileSync(qFile, 'utf8'));
  const pi = head.indexOf('participant');
  const ci = head.indexOf('condition');
  const ti = head.indexOf('t');
  const groups = new Map();
  for (const r of rows) {
    const key = `${r[pi]}|${r[ci]}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const kept = [];
  for (const list of groups.values()) {
    list.sort((a, b) => Number(a[ti]) - Number(b[ti]));
    kept.push(...list.slice(-1));
  }
  kept.sort((a, b) => Number(a[ti]) - Number(b[ti]));
  writeCsv(qFile, head, kept);
  console.log(`questionnaires.csv: ${rows.length} -> ${kept.length} rows`);
}

const eFile = path.join(RAW, 'blind-user-study-events.csv');
if (fs.existsSync(eFile)) {
  const { head, rows } = parseCsv(fs.readFileSync(eFile, 'utf8'));
  const pi = head.indexOf('participant');
  const ci = head.indexOf('condition');
  const ti = head.indexOf('t');
  const kept = rows.filter((r) => {
    const key = `${r[pi]}|${r[ci]}`;
    const from = keepFrom[key];
    if (from == null) return false;
    return Number(r[ti]) >= from;
  });
  writeCsv(eFile, head, kept);
  console.log(`events.csv: ${rows.length} -> ${kept.length} rows`);
}
