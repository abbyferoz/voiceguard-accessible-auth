/*
 * Shared client code: server connection, logging, and the speech layer that
 * stands in for a screen reader during the study.
 *
 * Voice modes (chosen per device, remembered in localStorage):
 *   tts  — built-in speech synthesis (for pilot participants without a screen reader)
 *   sr   — aria-live only, so the participant's own NVDA/JAWS/VoiceOver/TalkBack speaks
 *   both — both of the above
 *   off  — transcript only
 */
const VG = (() => {
  let state = null;
  let clockOffset = 0;
  const handlers = { state: [], event: [], command: [] };
  const page = document.body.dataset.page || 'unknown';

  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch (e) { /* storage unavailable: use defaults */ }
    return null;
  }

  // ---------- server ----------
  async function api(path, body) {
    const res = await fetch(path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }

  function log(type, data) {
    return api('/api/log', { type, page, ...(data || {}) }).catch(() => {});
  }

  function connect() {
    const es = new EventSource('/api/stream');
    es.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.kind === 'state') {
        state = msg.state;
        clockOffset = state.now - Date.now();
      }
      (handlers[msg.kind] || []).forEach((fn) => fn(msg[msg.kind] || msg));
    };
    es.onerror = () => setStatus('Reconnecting to the study server…');
    es.onopen = () => setStatus('');
  }

  function on(kind, fn) { handlers[kind].push(fn); }
  function now() { return Date.now() + clockOffset; }
  function guard(component) {
    return !!state && state.config.condition === 'guard' && state.config.components[component] !== false;
  }

  function setStatus(text) {
    const el = document.getElementById('conn-status');
    if (el) el.textContent = text;
  }

  // ---------- earcons ----------
  let audioCtx = null;
  function tone(freq, start, dur, type) {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + start + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(audioCtx.currentTime + start);
    o.stop(audioCtx.currentTime + start + dur + 0.05);
  }
  function earcon(kind) {
    if (voiceMode() === 'off') return 0;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (kind === 'danger') { tone(880, 0, 0.18, 'square'); tone(440, 0.22, 0.3, 'square'); return 600; }
      if (kind === 'ok') { tone(523, 0, 0.12); tone(784, 0.13, 0.18); return 350; }
      tone(660, 0, 0.15);
      return 200;
    } catch (e) { return 0; }
  }

  // ---------- speech ----------
  function voiceMode() { return store('vg-voice') || 'tts'; }

  function transcript(text, level) {
    const box = document.getElementById('transcript');
    if (!box) return;
    const li = document.createElement('li');
    li.className = level || '';
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    li.innerHTML = `<time>${time}</time> ${esc(text)}`;
    box.prepend(li);
    while (box.children.length > 40) box.lastChild.remove();
  }

  // interrupt: true  → stop whatever is being said and say this now
  // interrupt: false → say this after everything already queued
  const pendingTimers = new Set();

  function later(fn, ms) {
    const id = setTimeout(() => { pendingTimers.delete(id); fn(); }, ms);
    pendingTimers.add(id);
  }

  function announceLive(text, o) {
    // Interrupting messages go to the assertive region; queued ones are appended to the
    // polite region so the screen reader reads them in order instead of dropping earlier ones.
    const live = document.getElementById(o.interrupt && o.level === 'danger' ? 'live-assertive' : 'live-polite');
    if (!live) return;
    if (o.interrupt) live.textContent = '';
    later(() => {
      const p = document.createElement('p');
      p.textContent = text;
      live.appendChild(p);
      while (live.children.length > 6) live.firstChild.remove();
    }, 60);
  }

  function speak(text, opts) {
    const o = { interrupt: true, earcon: null, level: '', ...(opts || {}) };
    if (!text) return;
    if (o.interrupt) stopSpeech();
    // Focus readouts are not app announcements: they stay out of the spoken-output log,
    // which the study records and scores against.
    if (o.record !== false) transcript(text, o.level);
    const mode = voiceMode();
    const delay = o.earcon ? earcon(o.earcon) : 0;
    if (mode === 'sr' || mode === 'both') announceLive(text, o);
    if ((mode === 'tts' || mode === 'both') && 'speechSynthesis' in window) {
      // Chrome's voices stop after roughly 15 s of continuous speech, so long
      // announcements are queued sentence by sentence.
      // Split only where a sentence really ends (punctuation followed by a space), so
      // addresses such as mail.campusmail.edu stay in one piece.
      const sentences = text.split(/(?<=[.!?])\s+/);
      later(() => {
        for (const s of sentences) {
          if (!s.trim()) continue;
          const u = new SpeechSynthesisUtterance(s.trim());
          u.rate = state ? state.config.speechRate : 1;
          u.lang = 'en-US';
          speechSynthesis.speak(u);
        }
      }, delay);
    }
  }

  function stopSpeech() {
    for (const id of pendingTimers) clearTimeout(id);
    pendingTimers.clear();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Header controls shared by every page: voice mode picker + "start audio" gate.
  function mountVoiceControls() {
    const sel = document.getElementById('voice-mode');
    if (sel) {
      sel.value = voiceMode();
      sel.addEventListener('change', () => { store('vg-voice', sel.value); speak(`Voice mode: ${sel.selectedOptions[0].text}`); });
    }
    const gate = document.getElementById('audio-gate');
    if (gate) {
      const btn = gate.querySelector('button');
      btn.addEventListener('click', () => {
        gate.hidden = true;
        earcon('ok');
        speak(gate.dataset.welcome || 'Audio is on.');
        document.dispatchEvent(new Event('vg-audio-ready'));
      });
      btn.focus();
    }
  }

  // ---------- focus reader ----------
  // With "Built-in voice" there is no screen reader running, so nothing would say where
  // Tab has landed. Read the focused control the way a screen reader does: its name,
  // its role and its state. With "My screen reader" or "Both" the participant's own
  // screen reader already does this, so it is left to it. Only focus moved by the
  // keyboard is read: when the app moves focus itself (a new request, a dialog), it has
  // just made its own announcement, and reading the focus would cut that off.
  let lastNavKeyAt = 0;
  let lastCard = null;
  const NAV_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  function textOf(el) {
    // All text inside, including text kept only for screen readers. Separate pieces from
    // different elements with a space ("VoiceGuard" + "Computer" must not run together),
    // and drop decorative symbols.
    const pieces = [];
    const walk = (n) => {
      if (n.nodeType === 3) pieces.push(n.textContent);
      else if (n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true') {
        pieces.push(' '); n.childNodes.forEach(walk); pieces.push(' ');
      }
    };
    walk(el);
    return clean(pieces.join('').replace(/[🎤←⌂▮]/gu, ''));
  }

  function accessibleName(el) {
    const label = el.getAttribute('aria-label');
    if (label) return clean(label);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(textOf).join(' ');
      if (t) return t;
    }
    if (el.labels && el.labels.length) {
      const t = clean(Array.from(el.labels).map((l) => Array.from(l.childNodes)
        .filter((n) => n.nodeType === 3 || (n.nodeType === 1 && n !== el && !n.contains(el))).map((n) => n.textContent).join(' ')).join(' '));
      if (t) return t;
    }
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return clean(el.placeholder || el.title || el.name || '');
    return textOf(el) || clean(el.title || '');
  }

  function describe(el) {
    const tag = el.tagName;
    const type = (el.getAttribute('type') || '').toLowerCase();
    const role = el.getAttribute('role');
    const name = accessibleName(el);
    const parts = [name];
    if (tag === 'BUTTON' || role === 'button') parts.push('button');
    else if (tag === 'A') parts.push('link');
    else if (tag === 'SELECT') parts.push('combo box', el.selectedOptions[0] ? el.selectedOptions[0].text : '');
    else if (tag === 'INPUT' && type === 'checkbox') parts.push('check box', el.checked ? 'checked' : 'not checked');
    else if (tag === 'INPUT' && type === 'radio') parts.push('radio button', el.checked ? 'checked' : 'not checked');
    else if (tag === 'INPUT' && type === 'range') parts.push('slider', el.value);
    else if (tag === 'INPUT' && type === 'password') parts.push('password edit', el.value ? 'protected text entered' : 'blank');
    else if (tag === 'INPUT' || tag === 'TEXTAREA' || role === 'textbox') {
      parts.push('edit');
      const v = el.value !== undefined ? el.value : textOf(el);
      parts.push(v ? v : 'blank');
      if (el.getAttribute('aria-readonly') === 'true' || el.readOnly) parts.push('read only');
    } else if (/^H[1-6]$/.test(tag)) parts.push(`heading level ${tag[1]}`);
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') parts.push('unavailable');
    if (el.getAttribute('aria-pressed')) parts.push(el.getAttribute('aria-pressed') === 'true' ? 'pressed' : 'not pressed');
    if (el.getAttribute('aria-expanded')) parts.push(el.getAttribute('aria-expanded') === 'true' ? 'expanded' : 'collapsed');
    return parts.filter(Boolean).join(', ') + '.';
  }

  // Entering a sign-in request from outside it: say which request this is first, so
  // "Approve, button" is never heard without knowing what it would approve.
  function cardContext(el) {
    const card = el.closest && el.closest('article.push, [data-card]');
    if (card === lastCard) return '';
    lastCard = card;
    if (!card) return '';
    const heading = card.querySelector('h2, h3');
    const code = card.querySelector('.code-word');
    const bits = [heading ? textOf(heading) : ''];
    if (code) bits.push(`code word ${textOf(code)}`);
    if (card.querySelector('[data-act="approve"][aria-disabled="true"]')) bits.push('Approve is locked');
    return bits.filter(Boolean).join(', ') + '. ';
  }

  function focusSpeechOn() {
    return voiceMode() === 'tts' && 'speechSynthesis' in window;
  }

  document.addEventListener('keydown', (e) => { if (NAV_KEYS.has(e.key)) lastNavKeyAt = Date.now(); }, true);

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el || !el.tagName || !focusSpeechOn()) return;
    if (Date.now() - lastNavKeyAt > 600) { lastCard = el.closest ? el.closest('article.push, [data-card]') : null; return; }
    // Controls that make their own announcement on focus (look-alike link checks).
    if (el.hasAttribute('data-speaks-on-focus')) { lastCard = null; return; }
    speak(cardContext(el) + describe(el), { record: false });
  });

  // Space on a check box changes it without moving focus: say the new state.
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!focusSpeechOn() || !el || el.tagName !== 'INPUT') return;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'checkbox' || type === 'radio') speak(el.checked ? 'Checked.' : 'Not checked.', { record: false });
  });

  document.addEventListener('DOMContentLoaded', () => { mountVoiceControls(); connect(); });

  return { api, log, on, now, guard, speak, stopSpeech, earcon, esc, get state() { return state; }, page };
})();
