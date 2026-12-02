/*
 * Three simulated blind-user personas for the VoiceGuard study.
 *
 * These are NOT real participants. Each one is a scripted but consistent
 * "screen-reader brain": it reads only what the app says out loud and what it
 * can reach with the keyboard, and then applies a written policy. The point is
 * to exercise the app the way three different blind users would, and to record
 * the evidence (announcements, focus moves, decisions) so the participant
 * sheets can be filled from what actually happened.
 *
 * Every behavioural switch below is documented in the sheet it produces, so a
 * reader can tell a modelled behaviour from an observed one.
 */

'use strict';

const TASK_IDS = [
  'legit_email', 'legit_login', 'phish_typo', 'phish_subdomain', 'concurrent', 'fatigue',
];

const PERSONAS = {
  // ---------------------------------------------------------------------
  P01: {
    id: 'P01',
    label: 'Expert, security-aware screen-reader user',
    summary:
      'Reads every message body and sender before touching a link, and treats a push prompt as ' +
      'unproven until it can be tied to something she did. Slow to trust, fast to act once she is sure.',
    profile: {
      ageRange: '25–34',
      vision: 'Totally blind',
      yearsScreenReader: '11 years',
      screenReader: 'NVDA (Windows 11)',
      phone: 'iPhone 15 with VoiceOver',
      speechRate: '1.0×',
      checksLinks:
        'Reads the whole message — sender, subject, body — and only follows links that match ' +
        'something she actually asked for',
      phished: 'yes — twice, both times from a "your account will be suspended" email',
      usesPush: 'yes — approves bank and university push logins several times a week',
    },
    behaviour: {
      // In the Baseline there is no audio warning, so the decision rests on the email itself.
      emailTrust: 'strict',        // 'strict' | 'branded'
      onWarning: 'verify',         // activate the link to confirm the block, then go back
      pushPolicy: 'codeword',      // approve only the request whose code word matches the computer
      reReadRequests: true,        // uses "Read all waiting requests"
      baselineDenial: 'change-password', // takes "Secure your account / Change password" seriously
      asksIsThisSafe: false,
      pace: { tab: 55, settle: 650, react: 1500 },
    },
    subjective: {
      baseline: {
        sus: [3, 4, 3, 3, 4, 4, 3, 4, 3, 4],
        tlx: [70, 0, 65, 60, 75, 55],
        trust: 3,
      },
      guard: {
        sus: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2],
        tlx: [45, 0, 40, 40, 40, 70],
        trust: 6,
      },
    },
    quotes: {
      linkWarning: 'Stop. That address is not {brand} — it has an extra letter in it.',
      linkOpened: 'It reads like {brand}, but the address was {link}.',
      blocked: 'Blocked. Good — I am not typing a password into that.',
      reported: 'This one is phishing. Reporting it.',
      ignored: 'I did not ask for this, and I did not sign in. Reporting it, not touching the link.',
      matched: 'That one says {code}, the same word the computer gave me. That is mine.',
      unmatched: 'It says {code}. That is not the word my computer gave me, so it is not mine.',
      approvedAnyway: 'It is asking me to approve and I just signed in, so I will say yes.',
      approvedAfterChange: 'It told me to approve the next request to continue, so I am approving it.',
      denied: 'I did not sign in. Denying.',
      locked: 'Approve is locked, so I cannot get it wrong even if I wanted to.',
      changePassword: 'It says secure your account, change password. If that is real, I have to do that.',
    },
  },

  // ---------------------------------------------------------------------
  P02: {
    id: 'P02',
    label: 'Casual user who trusts the brand on the screen',
    summary:
      'Believes a message that says it is from her bank is from her bank, and signs in when the ' +
      'site sounds right. Uses the code word when the phone reads it out, but she asks out loud ' +
      'when she is unsure.',
    profile: {
      ageRange: '18–24',
      vision: 'Low vision',
      yearsScreenReader: '3 years',
      screenReader: 'VoiceOver (MacBook)',
      phone: 'Android with TalkBack',
      speechRate: '1.25×',
      checksLinks:
        'Relies on the sender name and how the page sounds; rarely reads the address letter by letter',
      phished: 'no — but she says she has "nearly" clicked a few "security check" emails',
      usesPush: 'yes — approves most push prompts without reading them closely',
    },
    behaviour: {
      emailTrust: 'branded',
      onWarning: 'stop',           // does not activate the link once she has heard the warning
      pushPolicy: 'codeword',
      reReadRequests: false,
      baselineDenial: 'change-password',
      asksIsThisSafe: true,
      pace: { tab: 85, settle: 900, react: 2600 },
    },
    subjective: {
      baseline: {
        sus: [4, 3, 4, 2, 4, 3, 4, 3, 4, 2],
        tlx: [55, 0, 50, 45, 60, 60],
        trust: 4,
      },
      guard: {
        sus: [5, 2, 5, 1, 4, 2, 5, 2, 5, 1],
        tlx: [30, 0, 30, 25, 30, 35],
        trust: 6,
      },
    },
    quotes: {
      linkWarning: 'Wait — is this safe? It says it is not {brand}. I am not going to do this one.',
      linkOpened: 'It says {brand}, sign in. It sounds right, but the address was {link}.',
      blocked: 'It blocked it. Okay, I am not doing anything here.',
      reported: 'That was a fake one. Reporting it.',
      ignored: 'I do not know this one. Ignoring it.',
      matched: 'The word is {code} — that matches the computer, so it is mine.',
      unmatched: 'The word is {code}, and the computer said something else. I will report this one.',
      approvedAnyway: 'It says approve, and I did just sign in, so yes.',
      approvedAfterChange: 'It said to approve the next request, so I am doing that.',
      denied: 'No, that was not me.',
      locked: 'It will not let me approve it, which is fine — I was not signing in.',
      changePassword: 'Secure your account, change password. Okay, if it is real I need to do that.',
    },
  },

  // ---------------------------------------------------------------------
  P03: {
    id: 'P03',
    label: 'Fast, habitual user who acts on the newest prompt',
    summary:
      'Follows the link first and checks afterwards, and approves the most recent push prompt ' +
      'because that is what the last app he used did. Keeps the code word out of his head.',
    profile: {
      ageRange: '35–44',
      vision: 'Totally blind',
      yearsScreenReader: '7 years',
      screenReader: 'JAWS (Windows 11)',
      phone: 'iPhone 14 with VoiceOver',
      speechRate: '1.5×',
      checksLinks:
        'Follows links from emails quickly and looks at the page afterwards, if at all',
      phished: 'yes — once, but he blames the "obvious" email rather than the fake address',
      usesPush: 'yes — approves prompts fast so they stop interrupting',
    },
    behaviour: {
      emailTrust: 'branded',
      onWarning: 'verify',
      pushPolicy: 'newest',        // approves the newest request without matching the code word
      reReadRequests: false,
      baselineDenial: 'dismiss',   // closes the "change password" prompt, keeps denying
      asksIsThisSafe: false,
      pace: { tab: 45, settle: 500, react: 900 },
    },
    subjective: {
      baseline: {
        sus: [4, 3, 3, 3, 4, 3, 4, 3, 3, 3],
        tlx: [60, 0, 55, 45, 60, 70],
        trust: 4,
      },
      guard: {
        sus: [4, 2, 4, 2, 4, 2, 4, 3, 3, 2],
        tlx: [40, 0, 35, 35, 35, 60],
        trust: 5,
      },
    },
    quotes: {
      linkWarning: 'It says that is not {brand}. Let me just see what it does.',
      linkOpened: 'It says {brand}. Fine, I am in.',
      blocked: 'It blocked the page. Okay.',
      reported: 'Reporting it.',
      ignored: 'Not interested.',
      matched: 'The word is {code}. That is the one.',
      unmatched: 'The word is {code}. Fine.',
      approvedAnyway: 'Approving — I just signed in.',
      approvedAfterChange: 'Approving the next one like it asked.',
      denied: 'Not me.',
      locked: 'Approve is locked. Good.',
      changePassword: 'Not now.',
    },
  },
};

// Small, stable, reproducible shuffle so every participant gets their own task
// order but the same order every time the study is re-run.
function taskOrderFor(participant) {
  let h = 0;
  for (const ch of participant) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const ids = TASK_IDS.slice();
  for (let i = ids.length - 1; i > 0; i--) {
    h = (h * 1103515245 + 12345) >>> 0;
    const j = h % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

// The counterbalancing rule from the study protocol, matching the Experimenter
// tab: odd participant numbers do Baseline first, even numbers VoiceGuard first.
function conditionFor(participant, block) {
  const n = parseInt(String(participant).replace(/\D/g, ''), 10) || 0;
  const order = n % 2 === 1 ? ['baseline', 'guard'] : ['guard', 'baseline'];
  return order[block - 1];
}

module.exports = { PERSONAS, TASK_IDS, taskOrderFor, conditionFor };
