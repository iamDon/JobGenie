// Shared logic used by both the window (renderer) and the background process (main).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JobLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // kind: 'todo' = not applied yet, 'active' = in progress (follow-up reminders on), 'closed' = finished
  const DEFAULT_SETTINGS = {
    myName: '',
    defaultFollowUpDays: 3,
    notifications: true,
    interviewReminderMinutes: 60,
    openAtLogin: false,
    keepInTray: true,
    fontStep: 0,
    view: 'today',
    statuses: [
      { name: 'Saved', kind: 'todo' },
      { name: 'Applied', kind: 'active' },
      { name: 'Recruiter screen', kind: 'active' },
      { name: 'Interviewing', kind: 'active' },
      { name: 'Final round', kind: 'active' },
      { name: 'Offer', kind: 'active' },
      { name: 'Accepted', kind: 'closed' },
      { name: 'Rejected', kind: 'closed' },
      { name: 'Withdrawn', kind: 'closed' },
      { name: 'No response', kind: 'closed' }
    ],
    likelihoods: ['Very likely', 'Likely', '50/50', 'Unlikely', 'Long shot'],
    tags: [
      'Good benefits', 'Internal connection', 'Below desired salary', 'Within desired salary range',
      'Above desired salary', 'Equity', 'Hourly', 'Requires travel', 'Strong parental leave',
      'Weak parental leave', 'Requires relocation', 'Part-time', 'Full-time', 'Remote',
      'Internship', 'Not desired'
    ]
  };

  const ACTIVITY_TYPES = ['Email', 'Phone call', 'Voicemail', 'Text message', 'LinkedIn message', 'Video call',
    'In person', 'Application submitted', 'Interview', 'Note'];
  // Activity types that count as "reaching out / being in touch" and reset the follow-up clock.
  const CONTACT_TYPES = new Set(['Email', 'Phone call', 'Voicemail', 'Text message', 'LinkedIn message',
    'Video call', 'In person', 'Interview']);
  const OUTCOMES = ['', 'Sent / no reply yet', 'Left voicemail', 'No answer', 'Replied', 'Spoke with them',
    'Scheduled interview', 'Asked to wait', 'Rejected', 'Other'];
  const INTERVIEW_TYPES = ['Phone screen', 'Recruiter call', 'Hiring manager', 'Technical', 'Panel',
    'Take-home / assignment', 'On-site', 'Final round', 'Other'];

  const CONTACT_CATEGORIES = ['Networking event', 'From a job', 'Recruiter', 'Hiring manager', 'Reference'];
  const REFERENCE_TYPES = ['Professional', 'Personal', 'Family', 'Other'];

  const DEFAULT_TEMPLATES = [
    {
      id: 't-follow', name: 'Follow-up after applying', subject: 'Following up on my {{position}} application',
      body: 'Hi {{contact_first_name}},\n\nI hope you\'re doing well. I applied for the {{position}} role at {{company}} on {{applied_date}} and wanted to follow up to reiterate my interest. I\'d love to learn more about the team and next steps.\n\nThank you for your time,\n{{my_name}}'
    },
    {
      id: 't-recruiter', name: 'Reply to a recruiter', subject: 'Re: {{position}} at {{company}}',
      body: 'Hi {{contact_first_name}},\n\nThanks for reaching out about the {{position}} role at {{company}}. I\'m interested and would be glad to talk. Here are a few times that work for me this week:\n\n- \n- \n\nBest,\n{{my_name}}'
    },
    {
      id: 't-thanks', name: 'Thank you after interview', subject: 'Thank you — {{position}} interview',
      body: 'Hi {{contact_first_name}},\n\nThank you for taking the time to speak with me on {{interview_date}} about the {{position}} role. I enjoyed learning about {{company}} and I\'m even more excited about the opportunity.\n\nPlease let me know if there\'s anything else I can provide.\n\nBest regards,\n{{my_name}}'
    },
    {
      id: 't-network', name: 'Networking introduction', subject: 'Introduction — interested in {{company}}',
      body: 'Hi {{contact_first_name}},\n\nMy name is {{my_name}}. I\'m exploring the {{position}} role at {{company}} and would really value 15 minutes of your time to hear about your experience there.\n\nWould you be open to a quick call in the next week or two?\n\nThank you,\n{{my_name}}'
    },
    {
      id: 't-withdraw', name: 'Withdraw application', subject: 'Withdrawing my application — {{position}}',
      body: 'Hi {{contact_first_name}},\n\nThank you for considering me for the {{position}} role at {{company}}. After careful thought, I\'ve decided to withdraw my application. I truly appreciate your time and hope our paths cross again.\n\nBest wishes,\n{{my_name}}'
    }
  ];

  function pad(n) { return String(n).padStart(2, '0'); }
  function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function nowLocal(d = new Date()) { return `${todayStr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function parseDate(s) {
    if (!s) return null;
    const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }
  function parseDateTime(s) {
    const d = parseDate(s);
    if (!d) return null;
    const t = String(s).slice(11, 16);
    if (t) { const [h, mi] = t.split(':').map(Number); d.setHours(h || 0, mi || 0); }
    return d;
  }
  function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return todayStr(d); }
  function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function withDefaults(data) {
    data = data && typeof data === 'object' ? data : {};
    const s = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
    for (const k of ['statuses', 'likelihoods', 'tags']) {
      if (!Array.isArray(s[k]) || !s[k].length) s[k] = JSON.parse(JSON.stringify(DEFAULT_SETTINGS[k]));
    }
    const jobs = (Array.isArray(data.jobs) ? data.jobs : []).map(j => Object.assign({
      tags: [], contactIds: [], activities: [], interviews: [], resume: {}, coverLetter: {}
    }, j));
    return {
      version: 1,
      jobs,
      contacts: Array.isArray(data.contacts) ? data.contacts : [],
      templates: Array.isArray(data.templates) ? data.templates : JSON.parse(JSON.stringify(DEFAULT_TEMPLATES)),
      settings: s
    };
  }

  function statusKind(status, settings) {
    const s = settings.statuses.find(x => x.name === status);
    return s ? s.kind : 'active';
  }

  // Most recent contact attempt (date+time string) recorded on this job, or ''.
  function lastContact(job) {
    let best = '';
    for (const a of job.activities || []) if (CONTACT_TYPES.has(a.type) && a.at > best) best = a.at;
    for (const iv of job.interviews || []) if (iv.at && iv.at <= nowLocal() && iv.at > best) best = iv.at;
    return best;
  }

  // Next date (YYYY-MM-DD) you should reach out, or null if this job doesn't need follow-ups.
  function nextFollowUp(job, settings) {
    if (statusKind(job.status, settings) !== 'active') return null;
    const base = lastContact(job) || job.dateApplied;
    if (!parseDate(base)) return null;
    const days = Number(job.followUpDays) || Number(settings.defaultFollowUpDays) || 3;
    let due = addDays(base, days);
    // An upcoming interview means you're already in touch: hold off until the day after it.
    const upcoming = (job.interviews || []).filter(iv => iv.at && iv.at > nowLocal()).map(iv => iv.at).sort()[0];
    if (upcoming) { const after = addDays(upcoming, 1); if (after > due) due = after; }
    if (job.snoozedUntil && job.snoozedUntil > due) due = job.snoozedUntil;
    return due;
  }

  function dueFollowUps(data, today = todayStr()) {
    return data.jobs.filter(j => { const n = nextFollowUp(j, data.settings); return n && n <= today; });
  }

  // Interviews that already happened (in the last 14 days) without a thank-you note marked sent.
  function thankYousOwed(data, now = nowLocal()) {
    const cutoff = addDays(now, -14);
    const out = [];
    for (const job of data.jobs) for (const iv of job.interviews || []) {
      if (iv.at && iv.at <= now && iv.at.slice(0, 10) >= cutoff && !iv.thankYouSent) out.push({ job, iv });
    }
    return out;
  }

  function fillTemplate(text, ctx) {
    return String(text || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (ctx[k] != null && ctx[k] !== '' ? ctx[k] : m));
  }

  return {
    DEFAULT_SETTINGS, DEFAULT_TEMPLATES, ACTIVITY_TYPES, CONTACT_CATEGORIES, REFERENCE_TYPES, CONTACT_TYPES, OUTCOMES, INTERVIEW_TYPES,
    todayStr, nowLocal, parseDate, parseDateTime, addDays, daysBetween, uid, withDefaults, statusKind,
    lastContact, nextFollowUp, dueFollowUps, thankYousOwed, fillTemplate
  };
});
