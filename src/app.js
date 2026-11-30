/* Job Tracker — window logic. Works inside the desktop app (window.desktop) or a plain browser (localStorage). */
(function () {
  'use strict';
  const L = window.JobLogic;
  const D = window.desktop || null;
  const STORAGE_KEY = 'job-tracker-data';
  const FONT_SIZES = [12, 13.5, 15, 16.5, 18, 20, 22.5];
  const FONT_ZERO = 2; // index of the default size

  let data = null;
  const ui = {
    view: 'today',
    search: '',
    sheetSort: { key: 'lastContact', dir: -1 },
    sheetStatus: '', sheetTag: '', sheetLikelihood: '',
    contactSort: { key: 'name', dir: 1 },
    contactCat: ''
  };

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const today = () => L.todayStr();

  function fmtDate(s) {
    const d = L.parseDate(s);
    return d ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  }
  function fmtDT(s) {
    const d = L.parseDateTime(s);
    if (!d) return '';
    if (String(s).length <= 10) return fmtDate(s);
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function fmtTime(s) {
    const d = L.parseDateTime(s);
    return d ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
  }
  function rel(s) {
    if (!L.parseDate(s)) return '';
    const n = L.daysBetween(today(), s);
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n === -1) return 'yesterday';
    return n > 0 ? `in ${n} days` : `${-n} days ago`;
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2200);
  }
  function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
  function setPath(o, p, v) {
    const ks = p.split('.');
    let cur = o;
    ks.slice(0, -1).forEach(k => { if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {}; cur = cur[k]; });
    cur[ks[ks.length - 1]] = v;
  }
  function options(list, selected, blank) {
    let h = blank != null ? `<option value="">${esc(blank)}</option>` : '';
    for (const it of list) {
      const v = typeof it === 'object' ? it.value : it;
      const label = typeof it === 'object' ? it.label : it;
      h += `<option value="${esc(v)}"${String(v) === String(selected == null ? '' : selected) ? ' selected' : ''}>${esc(label)}</option>`;
    }
    return h;
  }
  async function copyText(text) {
    try { if (D) await D.copy(text); else await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
    catch (e) { toast('Could not copy'); }
  }
  function openLink(link) {
    if (!link) return;
    if (D) D.openLink(link).then(ok => { if (!ok) toast('Could not open — check the link or file path'); });
    else if (/^(https?:|mailto:|tel:)/i.test(link)) window.open(link, '_blank', 'noopener');
    else toast('Opening files on your computer works in the desktop app');
  }
  function href(url) {
    url = String(url || '').trim();
    if (!url) return '';
    return /^[a-z]+:/i.test(url) ? url : 'https://' + url;
  }

  // ---------- data ----------
  async function load() {
    let raw = null;
    if (D) raw = await D.load();
    else { try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) { raw = null; } }
    data = L.withDefaults(raw);
  }
  let saveTimer = null;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        if (D) await D.save(data);
        else localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch (e) { toast('Save failed: ' + e.message); }
    }, 150);
  }
  function commit() { persist(); render(); }

  const S = () => data.settings;
  const jobById = (id) => data.jobs.find(j => j.id === id);
  const contactById = (id) => data.contacts.find(c => c.id === id);
  const jobContacts = (job) => (job.contactIds || []).map(contactById).filter(Boolean);
  const mainContact = (job) => jobContacts(job)[0] || null;
  const statusIndex = (s) => { const i = S().statuses.findIndex(x => x.name === s); return i < 0 ? 999 : i; };
  const likelihoodIndex = (s) => { const i = S().likelihoods.indexOf(s); return i < 0 ? 999 : i; };
  const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';

  function statusClass(name) {
    const kind = L.statusKind(name, S());
    if (/accept|hired|offer/i.test(name)) return 'good';
    if (/reject|declin|not selected/i.test(name)) return 'bad';
    return kind;
  }
  const statusPill = (name) => name ? `<span class="pill ${statusClass(name)}">${esc(name)}</span>` : '';
  const tagsHtml = (tags) => (tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');

  function contactLastTouch(contactId) {
    let best = '';
    for (const j of data.jobs) for (const a of j.activities || []) {
      if (a.contactId === contactId && L.CONTACT_TYPES.has(a.type) && a.at > best) best = a.at;
    }
    return best;
  }

  function jobMatches(job, q) {
    if (!q) return true;
    const hay = [job.company, job.position, job.location, job.status, job.likelihood, job.salary, job.notes, job.url,
      (job.tags || []).join(' '), jobContacts(job).map(c => `${c.name} ${c.email} ${c.phone}`).join(' ')].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every(w => hay.includes(w));
  }
  const visibleJobs = () => data.jobs.filter(j => jobMatches(j, ui.search));

  // ---------- rendering ----------
  function render() {
    applyFont();
    $$('.nav[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === ui.view));
    const dueCount = L.dueFollowUps(data).length + L.thankYousOwed(data).length + todaysInterviews().length;
    $('#countToday').textContent = dueCount ? String(dueCount) : '';
    const v = $('#view');
    const scroll = v.scrollTop;
    ({ today: renderToday, dashboard: renderDashboard, sheet: renderSheet, contacts: renderContacts, templates: renderTemplates }[ui.view] || renderToday)(v);
    v.scrollTop = scroll;
  }

  function todaysInterviews() {
    const t = today();
    const out = [];
    for (const job of data.jobs) for (const iv of job.interviews || []) if (iv.at && iv.at.slice(0, 10) === t) out.push({ job, iv });
    return out.sort((a, b) => a.iv.at.localeCompare(b.iv.at));
  }

  function contactLine(job) {
    const c = mainContact(job);
    if (!c) return '';
    const bits = [esc(c.name)];
    if (c.email) bits.push(`<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`);
    if (c.phone) bits.push(`<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>`);
    return `<div class="small">${bits.join(' · ')}</div>`;
  }

  function renderToday(v) {
    const t = today();
    const due = L.dueFollowUps(data).map(job => ({ job, due: L.nextFollowUp(job, S()) })).sort((a, b) => a.due.localeCompare(b.due));
    const ivs = todaysInterviews();
    const thanks = L.thankYousOwed(data);
    const todo = data.jobs.filter(j => L.statusKind(j.status, S()) === 'todo')
      .sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
    const horizon = L.addDays(t, 7);
    const upcoming = [];
    for (const job of data.jobs) {
      for (const iv of job.interviews || []) if (iv.at && iv.at.slice(0, 10) > t && iv.at.slice(0, 10) <= horizon) upcoming.push({ when: iv.at, label: `${iv.type || 'Interview'}`, job });
      if (job.deadline && job.deadline >= t && job.deadline <= L.addDays(t, 14)) upcoming.push({ when: job.deadline, label: 'Application deadline', job });
      const n = L.nextFollowUp(job, S());
      if (n && n > t && n <= L.addDays(t, 3)) upcoming.push({ when: n, label: 'Follow-up due', job });
    }
    upcoming.sort((a, b) => a.when.localeCompare(b.when));

    const d = new Date();
    const head = `<div class="section"><h1>Today</h1><div class="muted">${esc(d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</div></div>`;
    const jobTitle = (job) => `<span class="title">${esc(job.company || 'Untitled')}</span> <span class="muted">— ${esc(job.position || '')}</span>`;

    const dueHtml = due.map(({ job, due }) => {
      const late = L.daysBetween(due, t);
      const lc = L.lastContact(job);
      return `<div class="card item">
        <div>
          <div>${jobTitle(job)} ${statusPill(job.status)}</div>
          <div class="small muted">${lc ? 'Last contacted ' + esc(fmtDT(lc)) + ' (' + esc(rel(lc)) + ')' : 'Applied ' + esc(fmtDate(job.dateApplied))}
            · <span class="badge ${late > 0 ? 'warn' : 'accent'}">${late > 0 ? `overdue by ${late} day${late > 1 ? 's' : ''}` : 'due today'}</span></div>
          ${contactLine(job)}
        </div>
        <div class="actions">
          <button class="sm primary" data-act="log" data-id="${job.id}">I reached out</button>
          <button class="sm" data-act="template" data-id="${job.id}" data-tpl="t-follow">Write follow-up</button>
          <button class="sm" data-act="snooze" data-id="${job.id}">Snooze 1 day</button>
          <button class="sm" data-act="open" data-id="${job.id}">Open</button>
        </div></div>`;
    }).join('') || '<div class="empty">Nothing overdue. Nice work.</div>';

    const ivHtml = ivs.map(({ job, iv }) => `<div class="card item">
        <div><div><strong>${esc(fmtTime(iv.at))}</strong> · ${jobTitle(job)}</div>
          <div class="small">${esc(iv.type || 'Interview')}${iv.participants ? ' with ' + esc(iv.participants) : ''}</div>
          ${iv.prep ? `<div class="small muted">Prep: ${esc(iv.prep.slice(0, 160))}${iv.prep.length > 160 ? '…' : ''}</div>` : ''}</div>
        <div class="actions">
          ${iv.link ? `<button class="sm primary" data-act="link" data-link="${esc(iv.link)}">Join / open link</button>` : ''}
          <button class="sm" data-act="interview" data-id="${job.id}" data-iv="${iv.id}">Details</button>
        </div></div>`).join('') || '<div class="empty">No interviews today.</div>';

    const tyHtml = thanks.map(({ job, iv }) => `<div class="card item">
        <div><div>${jobTitle(job)}</div><div class="small muted">${esc(iv.type || 'Interview')} on ${esc(fmtDT(iv.at))}${iv.participants ? ' with ' + esc(iv.participants) : ''}</div></div>
        <div class="actions">
          <button class="sm primary" data-act="template" data-id="${job.id}" data-tpl="t-thanks">Write thank-you</button>
          <button class="sm" data-act="tysent" data-id="${job.id}" data-iv="${iv.id}">Mark sent</button>
        </div></div>`).join('') || '<div class="empty">No thank-you notes owed.</div>';

    const todoHtml = todo.map(job => `<div class="card item">
        <div><div>${jobTitle(job)}</div>
        <div class="small muted">${job.deadline ? `Deadline ${esc(fmtDate(job.deadline))} (${esc(rel(job.deadline))})` : 'No deadline set'}${job.location ? ' · ' + esc(job.location) : ''}</div></div>
        <div class="actions">
          ${job.url ? `<button class="sm" data-act="link" data-link="${esc(href(job.url))}">Posting</button>` : ''}
          <button class="sm primary" data-act="applied" data-id="${job.id}">Mark applied</button>
          <button class="sm" data-act="open" data-id="${job.id}">Open</button>
        </div></div>`).join('') || '<div class="empty">No saved jobs waiting for an application.</div>';

    const upHtml = upcoming.map(u => `<div class="card item">
        <div><div><span class="badge accent">${esc(rel(u.when))}</span> <strong>${esc(u.label)}</strong> · ${jobTitle(u.job)}</div>
        <div class="small muted">${esc(fmtDT(u.when))}</div></div>
        <div class="actions"><button class="sm" data-act="open" data-id="${u.job.id}">Open</button></div></div>`).join('') || '<div class="empty">Nothing scheduled for the coming week.</div>';

    v.innerHTML = head + `
      ${data.jobs.length ? '' : `<div class="card section"><h2>Welcome!</h2><p>Start by adding a job you've applied for (or want to apply for). Follow-up reminders, interviews and deadlines will show up here.</p><button class="primary" data-act="new">+ Add your first job</button></div>`}
      <div class="section"><h2>Follow-ups due (${due.length})</h2><div class="list">${dueHtml}</div></div>
      <div class="section"><h2>Today's interviews (${ivs.length})</h2><div class="list">${ivHtml}</div></div>
      <div class="section"><h2>Thank-you notes to send (${thanks.length})</h2><div class="list">${tyHtml}</div></div>
      <div class="section"><h2>Applications to finish (${todo.length})</h2><div class="list">${todoHtml}</div></div>
      <div class="section"><h2>Coming up</h2><div class="list">${upHtml}</div></div>`;
    bindActions(v);
  }

  function renderDashboard(v) {
    const jobs = visibleJobs();
    const active = jobs.filter(j => L.statusKind(j.status, S()) === 'active');
    const upcomingIv = jobs.reduce((n, j) => n + (j.interviews || []).filter(iv => iv.at && iv.at >= L.nowLocal()).length, 0);
    const offers = jobs.filter(j => /offer|accept/i.test(j.status)).length;
    const stats = [['Total jobs', jobs.length], ['Active applications', active.length], ['Follow-ups due', L.dueFollowUps({ jobs, settings: S() }).length],
      ['Upcoming interviews', upcomingIv], ['Offers', offers]];
    const cols = S().statuses.map(s => s.name);
    const other = jobs.filter(j => !cols.includes(j.status));

    const card = (job) => {
      const n = L.nextFollowUp(job, S());
      const lc = L.lastContact(job);
      return `<div class="jobcard" draggable="true" data-id="${job.id}">
        <div class="co">${esc(job.company || 'Untitled')}</div>
        <div class="small">${esc(job.position || '')}</div>
        <div class="meta">${[job.location, job.likelihood].filter(Boolean).map(esc).join(' · ')}</div>
        ${lc ? `<div class="meta">Contacted ${esc(rel(lc))}</div>` : ''}
        ${n ? `<div class="meta"><span class="badge ${n <= today() ? 'warn' : ''}">Follow up ${esc(rel(n))}</span></div>` : ''}
      </div>`;
    };
    const column = (name, list) => `<div class="column" data-status="${esc(name)}"><h3><span>${statusPill(name) || 'Other'}</span><span class="muted">${list.length}</span></h3>${list.map(card).join('')}</div>`;

    const recent = [];
    for (const j of jobs) for (const a of j.activities || []) recent.push({ j, a });
    recent.sort((x, y) => y.a.at.localeCompare(x.a.at));

    v.innerHTML = `<div class="section row between"><h1>Dashboard</h1><span class="muted small">Drag cards between columns to change status</span></div>
      <div class="stats">${stats.map(([l, n]) => `<div class="card stat"><div class="num">${n}</div><div class="lbl">${esc(l)}</div></div>`).join('')}</div>
      <div class="section board">${cols.map(c => column(c, jobs.filter(j => j.status === c))).join('')}${other.length ? column('', other) : ''}</div>
      <div class="section"><h2>Recent activity</h2><div class="card">${recent.length ? `<ul class="timeline">${recent.slice(0, 12).map(({ j, a }) => `
        <li class="kind-${a.type === 'Note' ? 'note' : 'contact'}"><div class="when">${esc(fmtDT(a.at))}</div>
        <div class="what">${esc(a.type)} · <button class="link" data-act="open" data-id="${j.id}">${esc(j.company)}</button>${a.outcome ? ` <span class="badge">${esc(a.outcome)}</span>` : ''}</div>
        ${a.note ? `<div class="note small">${esc(a.note)}</div>` : ''}</li>`).join('')}</ul>` : '<div class="empty">Activity you log on jobs will appear here.</div>'}</div></div>`;

    $$('.jobcard', v).forEach(el => {
      el.addEventListener('click', () => openJob(el.dataset.id));
      el.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', el.dataset.id); });
    });
    $$('.column', v).forEach(col => {
      col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drop'); });
      col.addEventListener('dragleave', () => col.classList.remove('drop'));
      col.addEventListener('drop', e => {
        e.preventDefault();
        col.classList.remove('drop');
        const job = jobById(e.dataTransfer.getData('text/plain'));
        if (job && col.dataset.status && job.status !== col.dataset.status) setStatus(job, col.dataset.status);
      });
    });
    bindActions(v);
  }

  function setStatus(job, status) {
    job.status = status;
    if (L.statusKind(status, S()) === 'active' && !job.dateApplied) job.dateApplied = today();
    job.updatedAt = L.nowLocal();
    commit();
    toast(`${job.company || 'Job'} → ${status}`);
  }

  // Generic Excel-like sortable table.
  function sheetHtml(cols, rows, sort, rowAttr) {
    const head = `<tr><th class="rownum">#</th>${cols.map(c => `<th data-sort="${c.key}" title="Sort by ${esc(c.label)}">${esc(c.label)} <span class="arrow">${sort.key === c.key ? (sort.dir > 0 ? '▲' : '▼') : ''}</span></th>`).join('')}</tr>`;
    const body = rows.map((r, i) => `<tr ${rowAttr(r)}><td class="rownum">${i + 1}</td>${cols.map(c => `<td class="${c.cls ? c.cls(r) : ''}">${c.render(r)}</td>`).join('')}</tr>`).join('');
    return `<div class="sheet-wrap"><table class="sheet"><thead>${head}</thead><tbody>${body || `<tr><td colspan="${cols.length + 1}" class="empty">No rows match.</td></tr>`}</tbody></table></div>`;
  }
  function sortRows(rows, cols, sort) {
    const col = cols.find(c => c.key === sort.key) || cols[0];
    return rows.slice().sort((a, b) => {
      const x = col.sort(a), y = col.sort(b);
      const ex = x === '' || x == null, ey = y === '' || y == null;
      if (ex && ey) return 0;
      if (ex) return 1; // blanks always last
      if (ey) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true })) * sort.dir;
    });
  }
  function bindSort(v, sort, cols) {
    $$('th[data-sort]', v).forEach(th => th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (sort.key === key) sort.dir = -sort.dir;
      else { sort.key = key; sort.dir = cols.find(c => c.key === key).defaultDir || 1; }
      render();
    }));
  }

  const JOB_COLS = () => [
    { key: 'company', label: 'Company', sort: j => j.company || '', render: j => `<strong>${esc(j.company)}</strong>` },
    { key: 'position', label: 'Role / position', sort: j => j.position || '', render: j => esc(j.position) },
    { key: 'status', label: 'Status', sort: j => statusIndex(j.status), render: j => `<select data-inline="status" data-id="${j.id}" aria-label="Status">${options(S().statuses.map(s => s.name).concat(S().statuses.some(s => s.name === j.status) || !j.status ? [] : [j.status]), j.status)}</select>` },
    { key: 'likelihood', label: 'Likelihood of hiring', sort: j => j.likelihood ? likelihoodIndex(j.likelihood) : '', render: j => `<select data-inline="likelihood" data-id="${j.id}" aria-label="Likelihood">${options(S().likelihoods, j.likelihood, '—')}</select>` },
    { key: 'location', label: 'Location', sort: j => j.location || '', render: j => esc(j.location) },
    { key: 'lastContact', label: 'Last contacted', defaultDir: -1, sort: j => L.lastContact(j), render: j => { const lc = L.lastContact(j); return lc ? `${esc(fmtDT(lc))}` : '<span class="muted">—</span>'; } },
    { key: 'next', label: 'Next follow-up', sort: j => L.nextFollowUp(j, S()) || '', cls: j => { const n = L.nextFollowUp(j, S()); return n && n <= today() ? 'due' : ''; }, render: j => { const n = L.nextFollowUp(j, S()); return n ? esc(fmtDate(n)) : ''; } },
    { key: 'dateApplied', label: 'Date applied', defaultDir: -1, sort: j => j.dateApplied || '', render: j => esc(fmtDate(j.dateApplied)) },
    { key: 'contact', label: 'Main contact', sort: j => (mainContact(j) || {}).name || '', render: j => esc((mainContact(j) || {}).name) },
    { key: 'phone', label: 'Contact phone', sort: j => (mainContact(j) || {}).phone || '', render: j => esc((mainContact(j) || {}).phone) },
    { key: 'email', label: 'Contact email', sort: j => (mainContact(j) || {}).email || '', render: j => esc((mainContact(j) || {}).email) },
    { key: 'salary', label: 'Salary', sort: j => j.salary || '', render: j => esc(j.salary) },
    { key: 'resume', label: 'Resume used', sort: j => (j.resume || {}).label || '', render: j => esc((j.resume || {}).label) },
    { key: 'cover', label: 'Cover letter used', sort: j => (j.coverLetter || {}).label || '', render: j => esc((j.coverLetter || {}).label) },
    { key: 'tags', label: 'Tags', sort: j => (j.tags || []).join(', '), cls: () => 'wrap', render: j => tagsHtml(j.tags) },
    { key: 'website', label: 'Website', sort: j => j.url || '', render: j => j.url ? `<a href="${esc(href(j.url))}" data-stop>link</a>` : '' }
  ];

  function renderSheet(v) {
    const cols = JOB_COLS();
    let rows = visibleJobs();
    if (ui.sheetStatus) rows = rows.filter(j => j.status === ui.sheetStatus);
    if (ui.sheetTag) rows = rows.filter(j => (j.tags || []).includes(ui.sheetTag));
    if (ui.sheetLikelihood) rows = rows.filter(j => j.likelihood === ui.sheetLikelihood);
    rows = sortRows(rows, cols, ui.sheetSort);
    const sortable = ['lastContact', 'status', 'location', 'likelihood', 'company', 'position', 'next', 'dateApplied'];
    v.innerHTML = `<div class="section row between"><h1>Spreadsheet</h1><span class="muted small">${rows.length} of ${data.jobs.length} jobs · click a column header to sort · click a row to open</span></div>
      <div class="row section">
        <label class="row small">Sort by <select id="sortKey" style="width:auto">${options(sortable.map(k => ({ value: k, label: cols.find(c => c.key === k).label })), ui.sheetSort.key)}</select></label>
        <button id="sortDir" class="sm">${ui.sheetSort.dir > 0 ? '▲ Ascending' : '▼ Descending'}</button>
        <select id="fStatus" style="width:auto">${options(S().statuses.map(s => s.name), ui.sheetStatus, 'All statuses')}</select>
        <select id="fLike" style="width:auto">${options(S().likelihoods, ui.sheetLikelihood, 'Any likelihood')}</select>
        <select id="fTag" style="width:auto">${options(allTags(), ui.sheetTag, 'All tags')}</select>
        <button id="csv" class="sm">Export to Excel (CSV)</button>
      </div>
      ${sheetHtml(cols, rows, ui.sheetSort, j => `data-id="${j.id}"`)}`;
    bindSort(v, ui.sheetSort, cols);
    $('#sortKey', v).onchange = e => { ui.sheetSort.key = e.target.value; render(); };
    $('#sortDir', v).onclick = () => { ui.sheetSort.dir = -ui.sheetSort.dir; render(); };
    $('#fStatus', v).onchange = e => { ui.sheetStatus = e.target.value; render(); };
    $('#fLike', v).onchange = e => { ui.sheetLikelihood = e.target.value; render(); };
    $('#fTag', v).onchange = e => { ui.sheetTag = e.target.value; render(); };
    $('#csv', v).onclick = exportCsv;
    $$('tbody tr[data-id]', v).forEach(tr => tr.addEventListener('click', e => {
      if (e.target.closest('select, a, [data-stop]')) return;
      openJob(tr.dataset.id);
    }));
    $$('select[data-inline]', v).forEach(sel => sel.addEventListener('change', () => {
      const job = jobById(sel.dataset.id);
      if (sel.dataset.inline === 'status') setStatus(job, sel.value);
      else { job.likelihood = sel.value; commit(); }
    }));
  }

  function allTags() {
    const set = new Set(S().tags);
    data.jobs.forEach(j => (j.tags || []).forEach(t => set.add(t)));
    return Array.from(set);
  }

  function contactMatches(c, q) {
    if (!q) return true;
    const hay = [c.name, c.company, c.title, c.email, c.phone, c.metAt, c.notes, (c.categories || []).join(' '), c.referenceType].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every(w => hay.includes(w));
  }
  const contactJobs = (c) => data.jobs.filter(j => (j.contactIds || []).includes(c.id));

  function renderContacts(v) {
    const cols = [
      { key: 'name', label: 'Name', sort: c => c.name || '', render: c => `<strong>${esc(c.name)}</strong>` },
      { key: 'categories', label: 'Type', sort: c => (c.categories || []).join(', '), cls: () => 'wrap', render: c => (c.categories || []).map(x => `<span class="tag">${esc(x)}${x === 'Reference' && c.referenceType ? ' · ' + esc(c.referenceType) : ''}</span>`).join('') },
      { key: 'company', label: 'Company', sort: c => c.company || '', render: c => esc(c.company) },
      { key: 'title', label: 'Title', sort: c => c.title || '', render: c => esc(c.title) },
      { key: 'email', label: 'Email', sort: c => c.email || '', render: c => c.email ? `<a href="mailto:${esc(c.email)}" data-stop>${esc(c.email)}</a>` : '' },
      { key: 'phone', label: 'Phone', sort: c => c.phone || '', render: c => c.phone ? `<a href="tel:${esc(c.phone)}" data-stop>${esc(c.phone)}</a>` : '' },
      { key: 'last', label: 'Last contacted', defaultDir: -1, sort: c => contactLastTouch(c.id), render: c => esc(fmtDT(contactLastTouch(c.id))) },
      { key: 'jobs', label: 'Linked jobs', sort: c => contactJobs(c).length, cls: () => 'wrap', render: c => contactJobs(c).map(j => esc(j.company)).join(', ') },
      { key: 'metAt', label: 'Where we met', sort: c => c.metAt || '', render: c => esc(c.metAt) }
    ];
    let rows = data.contacts.filter(c => contactMatches(c, ui.search));
    if (ui.contactCat) rows = rows.filter(c => ui.contactCat.startsWith('ref:') ? (c.categories || []).includes('Reference') && c.referenceType === ui.contactCat.slice(4) : (c.categories || []).includes(ui.contactCat));
    rows = sortRows(rows, cols, ui.contactSort);
    const catOpts = L.CONTACT_CATEGORIES.map(c => ({ value: c, label: c })).concat(L.REFERENCE_TYPES.map(r => ({ value: 'ref:' + r, label: `Reference — ${r}` })));
    v.innerHTML = `<div class="section row between"><h1>Contacts</h1><div class="row"><select id="fCat" style="width:auto">${options(catOpts, ui.contactCat, 'All types')}</select><button class="primary" id="newContact">+ Add contact</button></div></div>
      ${sheetHtml(cols, rows, ui.contactSort, c => `data-id="${c.id}"`)}`;
    bindSort(v, ui.contactSort, cols);
    $('#fCat', v).onchange = e => { ui.contactCat = e.target.value; render(); };
    $('#newContact', v).onclick = () => openContact(null);
    $$('tbody tr[data-id]', v).forEach(tr => tr.addEventListener('click', e => { if (!e.target.closest('a,[data-stop]')) openContact(tr.dataset.id); }));
  }

  function renderTemplates(v) {
    v.innerHTML = `<div class="section row between"><h1>Message templates</h1><button class="primary" id="newTpl">+ New template</button></div>
      <p class="muted small">Use placeholders and they'll be filled in automatically: {{company}}, {{position}}, {{contact_name}}, {{contact_first_name}}, {{my_name}}, {{applied_date}}, {{interview_date}}, {{today}}.
      Open a job and choose <em>Use template</em> to copy a personalized version.</p>
      <div class="list">${data.templates.map(t => `<div class="card">
        <div class="row between"><h3>${esc(t.name)}</h3><div class="row">
          <button class="sm" data-tpl-use="${t.id}">Use…</button>
          <button class="sm" data-tpl-edit="${t.id}">Edit</button>
          <button class="sm danger" data-tpl-del="${t.id}">Delete</button></div></div>
        ${t.subject ? `<div class="small"><strong>Subject:</strong> ${esc(t.subject)}</div>` : ''}
        <pre class="preview small">${esc(t.body)}</pre></div>`).join('') || '<div class="empty">No templates yet.</div>'}</div>`;
    $('#newTpl', v).onclick = () => openTemplate(null);
    $$('[data-tpl-edit]', v).forEach(b => b.onclick = () => openTemplate(b.dataset.tplEdit));
    $$('[data-tpl-use]', v).forEach(b => b.onclick = () => useTemplate(null, b.dataset.tplUse));
    $$('[data-tpl-del]', v).forEach(b => b.onclick = () => {
      if (!confirm('Delete this template?')) return;
      data.templates = data.templates.filter(t => t.id !== b.dataset.tplDel);
      commit();
    });
  }

  // Shared buttons used in Today / Dashboard lists.
  function bindActions(root) {
    $$('[data-act]', root).forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const job = b.dataset.id ? jobById(b.dataset.id) : null;
      switch (b.dataset.act) {
        case 'open': openJob(job.id); break;
        case 'new': openJob(null); break;
        case 'link': openLink(b.dataset.link); break;
        case 'log': logActivity(job, null, (a) => { job.activities.push(a); job.snoozedUntil = ''; commit(); toast('Logged'); }); break;
        case 'snooze': job.snoozedUntil = L.addDays(today(), 1); commit(); toast('Snoozed until tomorrow'); break;
        case 'template': useTemplate(job, b.dataset.tpl); break;
        case 'applied':
          job.dateApplied = today();
          job.activities.push({ id: L.uid(), type: 'Application submitted', at: L.nowLocal(), note: '' });
          setStatus(job, (S().statuses.find(s => s.kind === 'active') || {}).name || 'Applied');
          break;
        case 'tysent': { const iv = job.interviews.find(x => x.id === b.dataset.iv); iv.thankYouSent = true; commit(); toast('Marked as sent'); break; }
        case 'interview': editInterview(job, job.interviews.find(x => x.id === b.dataset.iv), () => commit()); break;
      }
    }));
  }

  // ---------- Job editor ----------
  function newJob() {
    return {
      id: L.uid(), company: '', position: '', status: (S().statuses.find(s => s.kind === 'active') || S().statuses[0]).name,
      dateApplied: today(), deadline: '', likelihood: '', location: '', salary: '', url: '', postingText: '', tags: [],
      contactIds: [], activities: [], interviews: [], resume: {}, coverLetter: {}, folder: '', notes: '', followUpDays: '',
      createdAt: L.nowLocal(), updatedAt: L.nowLocal()
    };
  }

  function openJob(id) {
    const existing = id ? jobById(id) : null;
    const draft = existing ? clone(existing) : newJob();
    const dlg = $('#jobDialog');
    let tab = 'details';

    const field = (label, f, type = 'text', extra = '') => `<div class="field ${extra}"><label>${esc(label)}</label><input type="${type}" data-f="${f}" value="${esc(getPath(draft, f) || '')}"></div>`;
    const select = (label, f, list, blank) => `<div class="field"><label>${esc(label)}</label><select data-f="${f}">${options(list, getPath(draft, f), blank)}</select></div>`;
    const docBlock = (label, key) => `<div class="field wide"><label>${esc(label)}</label>
      <div class="doc-row"><input type="text" data-f="${key}.label" placeholder="Which version? e.g. “Resume – Product v3”" value="${esc((draft[key] || {}).label || '')}"></div>
      <div class="doc-row" style="margin-top:.35rem"><input type="text" data-f="${key}.link" placeholder="Paste a link (Google Drive, Dropbox…) or a file path on your computer" value="${esc((draft[key] || {}).link || '')}">
      <div class="row"><button type="button" class="sm" data-doc-attach="${key}" title="Copy a file into the tracker so it stays with this job">Upload file…</button>
      <button type="button" class="sm" data-doc-pick="${key}" title="Point to a file where it already lives on your computer">Link file…</button>
      <button type="button" class="sm" data-doc-open="${key}">Open</button></div></div></div>`;

    function detailsHtml() {
      const statuses = S().statuses.map(s => s.name);
      if (draft.status && !statuses.includes(draft.status)) statuses.push(draft.status);
      const tagList = Array.from(new Set(S().tags.concat(draft.tags || [])));
      const contacts = jobContacts(draft);
      const lc = L.lastContact(draft);
      const n = L.nextFollowUp(draft, S());
      return `
      <fieldset><legend>Job</legend><div class="grid2">
        ${field('Company name', 'company')}
        ${field('Position / role', 'position')}
        ${select('Status', 'status', statuses)}
        ${select('Likelihood of hiring', 'likelihood', S().likelihoods, '—')}
        ${field('Location', 'location')}
        ${field('Salary / pay', 'salary')}
        ${field('Date applied', 'dateApplied', 'date')}
        ${field('Application deadline', 'deadline', 'date')}
        ${field('Job posting website', 'url', 'url', 'wide')}
      </div></fieldset>

      <fieldset><legend>Follow-up</legend><div class="grid2">
        <div class="field"><label>Last contacted</label><div>${lc ? esc(fmtDT(lc)) + ` <span class="muted small">(${esc(rel(lc))})</span>` : '<span class="muted">Not yet</span>'}</div>
          <button type="button" class="sm primary" data-log style="margin-top:.35rem">Log a contact (pick date &amp; time)…</button></div>
        <div class="field"><label>Remind me to follow up every … days</label><input type="number" min="1" max="60" data-f="followUpDays" placeholder="${esc(S().defaultFollowUpDays)} (default)" value="${esc(draft.followUpDays || '')}"></div>
        <div class="field"><label>Next follow-up</label><div>${n ? `${esc(fmtDate(n))} <span class="badge ${n <= today() ? 'warn' : ''}">${esc(rel(n))}</span>` : '<span class="muted">No reminder for this status</span>'}</div></div>
      </div></fieldset>

      <fieldset><legend>Contacts</legend>
        <div class="list">${contacts.map((c, i) => `<div class="item"><div><strong>${esc(c.name)}</strong> ${i === 0 ? '<span class="badge accent">Main contact</span>' : ''}
          <div class="small">${[c.title, c.email && `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`, c.phone && `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>`].filter(Boolean).map(x => x.startsWith('<') ? x : esc(x)).join(' · ')}</div></div>
          <div class="actions">${i ? `<button type="button" class="sm" data-main="${c.id}">Make main</button>` : ''}
          <button type="button" class="sm" data-editc="${c.id}">Edit</button><button type="button" class="sm danger" data-unlink="${c.id}">Remove</button></div></div>`).join('') || '<div class="empty">No contacts linked yet.</div>'}</div>
        <div class="row" style="margin-top:.5rem">
          <select id="pickContact" style="width:auto;max-width:18rem">${options(data.contacts.filter(c => !(draft.contactIds || []).includes(c.id)).map(c => ({ value: c.id, label: c.name + (c.company ? ` (${c.company})` : '') })), '', 'Link an existing contact…')}</select>
          <button type="button" class="sm" data-newc>+ New contact</button>
        </div>
      </fieldset>

      <fieldset><legend>Resume, cover letter &amp; files</legend><div class="grid2">
        ${docBlock('Resume used', 'resume')}
        ${docBlock('Cover letter used', 'coverLetter')}
        <div class="field wide"><label>Folder for this job (on your computer)</label><div class="doc-row"><input type="text" data-f="folder" value="${esc(draft.folder || '')}" placeholder="e.g. /Users/you/Documents/Job search/Acme">
          <div class="row"><button type="button" class="sm" data-folder-pick>Choose folder…</button><button type="button" class="sm" data-folder-open>Open</button></div></div></div>
      </div></fieldset>

      <fieldset><legend>Tags</legend>
        <div class="chips">${tagList.map(t => `<button type="button" class="chip ${(draft.tags || []).includes(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <div class="row" style="margin-top:.5rem"><input type="text" id="newTag" placeholder="Add your own tag…" style="max-width:16rem"><button type="button" class="sm" id="addTag">Add tag</button></div>
      </fieldset>

      <fieldset><legend>Notes</legend><textarea data-f="notes" rows="4">${esc(draft.notes || '')}</textarea></fieldset>`;
    }

    function postingHtml() {
      return `<p class="muted small" style="margin-top:0">Copy the job description from the website and paste it here, so you never have to reopen the link (postings often disappear once they close).</p>
        <div class="row" style="margin-bottom:.5rem">${draft.url ? `<button type="button" class="sm" data-open-url>Open posting website</button>` : ''}<button type="button" class="sm" data-paste>Paste from clipboard</button></div>
        <textarea class="posting" data-f="postingText" placeholder="Paste the full job posting here…">${esc(draft.postingText || '')}</textarea>`;
    }

    function timelineItems() {
      const items = [];
      (draft.activities || []).forEach(a => items.push({ at: a.at, kind: a.type === 'Note' ? 'note' : 'contact', a }));
      (draft.interviews || []).forEach(iv => items.push({ at: iv.at || '', kind: 'interview', iv }));
      if (draft.dateApplied && !(draft.activities || []).some(a => a.type === 'Application submitted')) items.push({ at: draft.dateApplied, kind: 'applied' });
      return items.sort((x, y) => String(y.at).localeCompare(String(x.at)));
    }

    function timelineHtml() {
      const items = timelineItems();
      return `<div class="row between section"><span class="muted small">Every email, call, application, interview and note — newest first. Contact attempts are kept forever; logging a new one never erases the old.</span>
        <div class="row"><button type="button" class="sm primary" data-log>+ Log activity</button><button type="button" class="sm" data-lognote>+ Note</button></div></div>
        ${items.length ? `<ul class="timeline">${items.map(it => {
          if (it.kind === 'applied') return `<li><div class="when">${esc(fmtDate(it.at))}</div><div class="what">Applied</div></li>`;
          if (it.kind === 'interview') {
            const iv = it.iv;
            return `<li class="kind-interview"><div class="when">${esc(fmtDT(iv.at))}</div><div class="what">${esc(iv.type || 'Interview')}${iv.participants ? ' with ' + esc(iv.participants) : ''}
              ${iv.at && iv.at > L.nowLocal() ? '<span class="badge accent">upcoming</span>' : iv.thankYouSent ? '<span class="badge ok">thank-you sent</span>' : ''}</div>
              <button type="button" class="link small" data-editiv="${iv.id}">Interview details</button></li>`;
          }
          const a = it.a;
          const who = a.contactId ? (contactById(a.contactId) || {}).name : a.recipient;
          return `<li class="kind-${it.kind}"><div class="when">${esc(fmtDT(a.at))}</div>
            <div class="what">${esc(a.type)}${who ? ' · ' + esc(who) : ''}${a.outcome ? ` <span class="badge">${esc(a.outcome)}</span>` : ''}</div>
            ${a.note ? `<div class="note small">${esc(a.note)}</div>` : ''}
            <div class="row small"><button type="button" class="link" data-edita="${a.id}">Edit</button><button type="button" class="link" data-dela="${a.id}">Delete</button></div></li>`;
        }).join('')}</ul>` : '<div class="empty">Nothing logged yet.</div>'}`;
    }

    function interviewsHtml() {
      const ivs = (draft.interviews || []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
      return `<div class="row between section"><span class="muted small">Phone screens and each interview round, with who you met, links, prep and questions.</span>
        <button type="button" class="sm primary" data-newiv>+ Add interview</button></div>
        <div class="list">${ivs.map((iv, i) => `<div class="card">
          <div class="row between"><div><strong>${esc(iv.type || 'Interview')}</strong> <span class="muted">· Round ${i + 1}</span>
            ${iv.at && iv.at > L.nowLocal() ? '<span class="badge accent">upcoming</span>' : ''}
            ${iv.at && iv.at <= L.nowLocal() ? (iv.thankYouSent ? '<span class="badge ok">thank-you sent</span>' : '<span class="badge warn">thank-you not sent</span>') : ''}</div>
            <div class="row">${iv.link ? `<button type="button" class="sm" data-ivlink="${esc(iv.link)}">Open link</button>` : ''}
              ${iv.at && iv.at <= L.nowLocal() && !iv.thankYouSent ? `<button type="button" class="sm" data-ivthanks="${iv.id}">Write thank-you</button>` : ''}
              <button type="button" class="sm" data-editiv="${iv.id}">Edit</button></div></div>
          <div class="small">${esc(fmtDT(iv.at))}${iv.duration ? ` · ${esc(iv.duration)} min` : ''}${iv.participants ? ` · with ${esc(iv.participants)}` : ''}</div>
          ${iv.prep ? `<div class="small" style="margin-top:.35rem"><strong>Prep:</strong> <span class="note">${esc(iv.prep)}</span></div>` : ''}
          ${iv.questions ? `<div class="small"><strong>Questions asked:</strong> ${esc(iv.questions)}</div>` : ''}
        </div>`).join('') || '<div class="empty">No interviews yet.</div>'}</div>`;
    }

    function draw() {
      const isNew = !existing;
      const counts = { timeline: timelineItems().length, interviews: (draft.interviews || []).length };
      dlg.innerHTML = `<form method="dialog">
        <div class="dlg-head"><div class="row between"><h2 style="margin:0">${isNew ? 'Add a job' : esc(draft.company || 'Job')}${draft.position ? ` <span class="muted">— ${esc(draft.position)}</span>` : ''}</h2>${statusPill(draft.status)}</div>
          <div class="tabs" role="tablist">
            ${[['details', 'Details'], ['posting', 'Job posting'], ['timeline', `Activity timeline (${counts.timeline})`], ['interviews', `Interviews (${counts.interviews})`]]
              .map(([k, l]) => `<button type="button" class="tab ${tab === k ? 'active' : ''}" data-tab="${k}" role="tab">${l}</button>`).join('')}
          </div></div>
        <div class="dlg-body">${{ details: detailsHtml, posting: postingHtml, timeline: timelineHtml, interviews: interviewsHtml }[tab]()}</div>
        <div class="dlg-foot">
          ${isNew ? '' : '<button type="button" class="danger left" data-delete>Delete job</button>'}
          <button type="button" data-usetpl>Use template…</button>
          <button type="button" data-cancel>Cancel</button>
          <button type="button" class="primary" data-save>Save</button>
        </div></form>`;
      wire();
    }

    function redraw() { const body = $('.dlg-body', dlg); const s = body ? body.scrollTop : 0; draw(); $('.dlg-body', dlg).scrollTop = s; }

    function wire() {
      $$('[data-f]', dlg).forEach(el => {
        const structural = el.tagName === 'SELECT' || el.type === 'date';
        el.addEventListener(structural ? 'change' : 'input', () => {
          setPath(draft, el.dataset.f, el.value);
          if (structural) redraw();
        });
      });
      $$('[data-tab]', dlg).forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
      $$('[data-tag]', dlg).forEach(b => b.onclick = () => {
        const t = b.dataset.tag;
        draft.tags = draft.tags.includes(t) ? draft.tags.filter(x => x !== t) : draft.tags.concat(t);
        b.classList.toggle('on');
      });
      const addTag = () => {
        const inp = $('#newTag', dlg);
        const t = inp.value.trim();
        if (!t) return;
        if (!S().tags.includes(t)) { S().tags.push(t); persist(); }
        if (!draft.tags.includes(t)) draft.tags.push(t);
        redraw();
      };
      if ($('#addTag', dlg)) { $('#addTag', dlg).onclick = addTag; $('#newTag', dlg).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }; }

      // documents
      $$('[data-doc-attach]', dlg).forEach(b => b.onclick = async () => {
        if (!D) return toast('Uploading files works in the desktop app — paste a link instead');
        const r = await D.attachDoc(draft.id);
        if (r) { const k = b.dataset.docAttach; draft[k] = Object.assign({}, draft[k], { link: r.path, label: (draft[k] || {}).label || r.name }); redraw(); toast('File saved with this job'); }
      });
      $$('[data-doc-pick]', dlg).forEach(b => b.onclick = async () => {
        if (!D) return toast('Linking files works in the desktop app — paste a link instead');
        const r = await D.pickPath(false);
        if (r) { const k = b.dataset.docPick; draft[k] = Object.assign({}, draft[k], { link: r.path, label: (draft[k] || {}).label || r.name }); redraw(); }
      });
      $$('[data-doc-open]', dlg).forEach(b => b.onclick = () => {
        const link = (draft[b.dataset.docOpen] || {}).link;
        if (!link) return toast('Add a link or file first');
        openLink(/^[a-z]+:|^[\/\\~]|^[A-Za-z]:\\/.test(link) ? link : href(link));
      });
      if ($('[data-folder-pick]', dlg)) $('[data-folder-pick]', dlg).onclick = async () => {
        if (!D) return toast('Choosing folders works in the desktop app');
        const r = await D.pickPath(true);
        if (r) { draft.folder = r.path; redraw(); }
      };
      if ($('[data-folder-open]', dlg)) $('[data-folder-open]', dlg).onclick = () => draft.folder ? openLink(draft.folder) : toast('Choose a folder first');

      // contacts
      const pick = $('#pickContact', dlg);
      if (pick) pick.onchange = () => { if (pick.value) { draft.contactIds.push(pick.value); redraw(); } };
      $$('[data-main]', dlg).forEach(b => b.onclick = () => { draft.contactIds = [b.dataset.main].concat(draft.contactIds.filter(x => x !== b.dataset.main)); redraw(); });
      $$('[data-unlink]', dlg).forEach(b => b.onclick = () => { draft.contactIds = draft.contactIds.filter(x => x !== b.dataset.unlink); redraw(); });
      $$('[data-editc]', dlg).forEach(b => b.onclick = () => openContact(b.dataset.editc, () => redraw()));
      if ($('[data-newc]', dlg)) $('[data-newc]', dlg).onclick = () => openContact(null, (c) => { draft.contactIds.push(c.id); redraw(); }, { company: draft.company, categories: ['From a job'] });

      // posting
      if ($('[data-open-url]', dlg)) $('[data-open-url]', dlg).onclick = () => openLink(href(draft.url));
      if ($('[data-paste]', dlg)) $('[data-paste]', dlg).onclick = async () => {
        try { const t = await navigator.clipboard.readText(); const ta = $('textarea.posting', dlg); ta.value = (ta.value ? ta.value + '\n\n' : '') + t; draft.postingText = ta.value; }
        catch (e) { toast('Click in the box and press Cmd/Ctrl + V'); }
      };

      // timeline
      $$('[data-log]', dlg).forEach(b => b.onclick = () => logActivity(draft, null, (a) => { draft.activities.push(a); draft.snoozedUntil = ''; redraw(); }));
      if ($('[data-lognote]', dlg)) $('[data-lognote]', dlg).onclick = () => logActivity(draft, { type: 'Note' }, (a) => { draft.activities.push(a); redraw(); });
      $$('[data-edita]', dlg).forEach(b => b.onclick = () => {
        const a = draft.activities.find(x => x.id === b.dataset.edita);
        logActivity(draft, a, (na) => { Object.assign(a, na); redraw(); });
      });
      $$('[data-dela]', dlg).forEach(b => b.onclick = () => { if (confirm('Delete this entry?')) { draft.activities = draft.activities.filter(x => x.id !== b.dataset.dela); redraw(); } });

      // interviews
      if ($('[data-newiv]', dlg)) $('[data-newiv]', dlg).onclick = () => editInterview(draft, null, (iv) => { draft.interviews.push(iv); maybeAdvance(draft); redraw(); });
      $$('[data-editiv]', dlg).forEach(b => b.onclick = () => editInterview(draft, draft.interviews.find(x => x.id === b.dataset.editiv), () => redraw(), (id) => { draft.interviews = draft.interviews.filter(x => x.id !== id); redraw(); }));
      $$('[data-ivlink]', dlg).forEach(b => b.onclick = () => openLink(href(b.dataset.ivlink)));
      $$('[data-ivthanks]', dlg).forEach(b => b.onclick = () => useTemplate(draft, 't-thanks', () => { const iv = draft.interviews.find(x => x.id === b.dataset.ivthanks); iv.thankYouSent = true; redraw(); }));

      // footer
      $('[data-cancel]', dlg).onclick = () => dlg.close();
      $('[data-usetpl]', dlg).onclick = () => useTemplate(draft, null, null, (a) => { draft.activities.push(a); redraw(); });
      $('[data-save]', dlg).onclick = () => {
        if (!draft.company.trim()) { tab = 'details'; draw(); toast('Please enter a company name'); $('[data-f=company]', dlg).focus(); return; }
        draft.updatedAt = L.nowLocal();
        if (existing) Object.assign(existing, draft); else data.jobs.push(draft);
        dlg.close();
        commit();
        toast('Saved');
      };
      if ($('[data-delete]', dlg)) $('[data-delete]', dlg).onclick = () => {
        if (!confirm(`Delete ${draft.company || 'this job'}? This can't be undone.`)) return;
        data.jobs = data.jobs.filter(j => j.id !== draft.id);
        dlg.close();
        commit();
      };
    }

    dlg.oncancel = (e) => { if (!confirm('Close without saving changes?')) e.preventDefault(); };
    draw();
    dlg.showModal();
    if (!existing) setTimeout(() => $('[data-f=company]', dlg).focus(), 30);
  }

  // When the first interview is added to a job that's only "Applied", nudge the status forward.
  function maybeAdvance(job) {
    const idx = statusIndex(job.status);
    const iv = S().statuses.findIndex(s => /interview/i.test(s.name));
    if (iv >= 0 && idx < iv) job.status = S().statuses[iv].name;
  }

  // ---------- Activity (contact attempt) dialog ----------
  function logActivity(job, existing, onSave) {
    const dlg = $('#activityDialog');
    const a = Object.assign({ type: 'Email', at: L.nowLocal(), contactId: (mainContact(job) || {}).id || '', recipient: '', outcome: '', note: '' }, existing || {});
    const contacts = jobContacts(job);
    dlg.innerHTML = `<form method="dialog">
      <div class="dlg-head"><h2>${existing && existing.id ? 'Edit entry' : a.type === 'Note' ? 'Add a note' : 'Log a contact attempt'}</h2><div class="muted small">${esc(job.company || '')}</div></div>
      <div class="dlg-body"><div class="grid2">
        <div class="field"><label>What happened</label><select name="type">${options(L.ACTIVITY_TYPES, a.type)}</select></div>
        <div class="field"><label>Date &amp; time</label><input type="datetime-local" name="at" value="${esc(a.at)}" required></div>
        <div class="field"><label>With / to</label><select name="contactId">${options(contacts.map(c => ({ value: c.id, label: c.name })), a.contactId, 'Someone else / nobody')}</select></div>
        <div class="field"><label>Name (if not a saved contact)</label><input name="recipient" value="${esc(a.recipient || '')}"></div>
        <div class="field wide"><label>Outcome</label><select name="outcome">${options(L.OUTCOMES.map(o => ({ value: o, label: o || '—' })), a.outcome)}</select></div>
        <div class="field wide"><label>Notes</label><textarea name="note" rows="4" placeholder="What did you say? What did they say? Any next steps?">${esc(a.note || '')}</textarea></div>
      </div></div>
      <div class="dlg-foot"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">Save</button></div></form>`;
    $('[data-cancel]', dlg).onclick = () => dlg.close();
    $('form', dlg).onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const out = { id: (existing && existing.id) || L.uid() };
      for (const k of ['type', 'at', 'contactId', 'recipient', 'outcome', 'note']) out[k] = String(f.get(k) || '');
      dlg.close();
      onSave(out);
    };
    dlg.showModal();
  }

  // ---------- Interview dialog ----------
  function editInterview(job, existing, onSave, onDelete) {
    const dlg = $('#interviewDialog');
    const iv = Object.assign({ type: 'Phone screen', at: '', duration: '', participants: '', link: '', prep: '', questions: '', notes: '', thankYouSent: false }, existing || {});
    const ta = (label, name, ph) => `<div class="field wide"><label>${label}</label><textarea name="${name}" rows="3" placeholder="${esc(ph)}">${esc(iv[name] || '')}</textarea></div>`;
    dlg.innerHTML = `<form method="dialog">
      <div class="dlg-head"><h2>${existing ? 'Interview details' : 'Add an interview'}</h2><div class="muted small">${esc(job.company || '')} — ${esc(job.position || '')}</div></div>
      <div class="dlg-body"><div class="grid2">
        <div class="field"><label>Type</label><select name="type">${options(L.INTERVIEW_TYPES, iv.type)}</select></div>
        <div class="field"><label>Date &amp; time</label><input type="datetime-local" name="at" value="${esc(iv.at)}"></div>
        <div class="field"><label>Length (minutes)</label><input type="number" name="duration" min="5" step="5" value="${esc(iv.duration)}"></div>
        <div class="field"><label>Who you're meeting</label><input name="participants" value="${esc(iv.participants)}" placeholder="Names and titles"></div>
        <div class="field wide"><label>Meeting link or address</label><input name="link" value="${esc(iv.link)}" placeholder="Zoom / Teams / Google Meet link, or office address"></div>
        ${ta('Preparation notes', 'prep', 'Research, stories to tell, questions you want to ask them…')}
        ${ta('Questions they asked', 'questions', 'Write these down right after — great for the next round')}
        ${ta('How it went', 'notes', 'Impressions, next steps, timeline they gave…')}
        <label class="row field wide"><input type="checkbox" name="thankYouSent" ${iv.thankYouSent ? 'checked' : ''}> Thank-you note sent</label>
      </div></div>
      <div class="dlg-foot">${existing && onDelete ? '<button type="button" class="danger left" data-del>Delete</button>' : ''}<button type="button" data-cancel>Cancel</button><button type="submit" class="primary">Save</button></div></form>`;
    $('[data-cancel]', dlg).onclick = () => dlg.close();
    if ($('[data-del]', dlg)) $('[data-del]', dlg).onclick = () => { if (confirm('Delete this interview?')) { dlg.close(); onDelete(existing.id); } };
    $('form', dlg).onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const out = existing || { id: L.uid() };
      for (const k of ['type', 'at', 'duration', 'participants', 'link', 'prep', 'questions', 'notes']) out[k] = String(f.get(k) || '');
      out.thankYouSent = f.get('thankYouSent') === 'on';
      dlg.close();
      onSave(out);
    };
    dlg.showModal();
  }

  // ---------- Contact dialog ----------
  function openContact(id, onSaved, preset) {
    const dlg = $('#contactDialog');
    const existing = id ? contactById(id) : null;
    const c = existing ? clone(existing) : Object.assign({ id: L.uid(), name: '', title: '', company: '', email: '', phone: '', linkedin: '', categories: [], referenceType: '', metAt: '', notes: '' }, preset || {});
    const history = [];
    for (const j of data.jobs) for (const a of j.activities || []) if (a.contactId === c.id) history.push({ j, a });
    history.sort((x, y) => y.a.at.localeCompare(x.a.at));
    const linked = existing ? contactJobs(existing) : [];
    const inp = (label, name, type = 'text', ph = '') => `<div class="field"><label>${label}</label><input type="${type}" name="${name}" value="${esc(c[name] || '')}" placeholder="${esc(ph)}"></div>`;

    function draw() {
      const isRef = c.categories.includes('Reference');
      dlg.innerHTML = `<form method="dialog">
        <div class="dlg-head"><h2>${existing ? esc(c.name) : 'New contact'}</h2></div>
        <div class="dlg-body"><div class="grid2">
          ${inp('Name', 'name')}${inp('Title', 'title')}${inp('Company', 'company')}${inp('Email', 'email', 'email')}${inp('Phone', 'phone', 'tel')}${inp('LinkedIn', 'linkedin', 'text', 'linkedin.com/in/…')}
          <div class="field wide"><label>Who is this?</label><div class="chips">${L.CONTACT_CATEGORIES.map(k => `<button type="button" class="chip ${c.categories.includes(k) ? 'on' : ''}" data-cat="${esc(k)}">${esc(k)}</button>`).join('')}</div></div>
          ${isRef ? `<div class="field"><label>Reference type</label><select name="referenceType">${options(L.REFERENCE_TYPES, c.referenceType, 'Choose…')}</select></div>` : ''}
          ${inp('Where you met / event', 'metAt', 'text', 'e.g. Tech Meetup, May 2026')}
          <div class="field wide"><label>Notes</label><textarea name="notes" rows="3">${esc(c.notes || '')}</textarea></div>
        </div>
        ${linked.length ? `<h3 style="margin-top:1rem">Linked jobs</h3><div class="row">${linked.map(j => `<span class="tag">${esc(j.company)} — ${esc(j.position || '')}</span>`).join('')}</div>` : ''}
        ${history.length ? `<h3 style="margin-top:1rem">Contact history</h3><ul class="timeline">${history.map(({ j, a }) => `<li><div class="when">${esc(fmtDT(a.at))} · ${esc(j.company)}</div><div class="what">${esc(a.type)}${a.outcome ? ` <span class="badge">${esc(a.outcome)}</span>` : ''}</div>${a.note ? `<div class="note small">${esc(a.note)}</div>` : ''}</li>`).join('')}</ul>` : ''}
        </div>
        <div class="dlg-foot">${existing ? '<button type="button" class="danger left" data-del>Delete contact</button>' : ''}<button type="button" data-cancel>Cancel</button><button type="submit" class="primary">Save</button></div></form>`;
      $$('input[name], select[name], textarea[name]', dlg).forEach(el => el.addEventListener('input', () => { c[el.name] = el.value; }));
      $$('[data-cat]', dlg).forEach(b => b.onclick = () => {
        const k = b.dataset.cat;
        c.categories = c.categories.includes(k) ? c.categories.filter(x => x !== k) : c.categories.concat(k);
        draw();
      });
      $('[data-cancel]', dlg).onclick = () => dlg.close();
      if ($('[data-del]', dlg)) $('[data-del]', dlg).onclick = () => {
        if (!confirm(`Delete ${c.name}? They'll be removed from any linked jobs.`)) return;
        data.contacts = data.contacts.filter(x => x.id !== c.id);
        data.jobs.forEach(j => { j.contactIds = (j.contactIds || []).filter(x => x !== c.id); });
        dlg.close();
        commit();
        if (onSaved) onSaved(null);
      };
      $('form', dlg).onsubmit = (e) => {
        e.preventDefault();
        if (!c.name.trim()) { toast('Please enter a name'); return; }
        if (!c.categories.includes('Reference')) c.referenceType = '';
        if (existing) Object.assign(existing, c); else data.contacts.push(c);
        dlg.close();
        commit();
        if (onSaved) onSaved(existing || c);
      };
    }
    draw();
    dlg.showModal();
  }

  // ---------- Templates ----------
  function openTemplate(id) {
    const dlg = $('#templateDialog');
    const existing = id ? data.templates.find(t => t.id === id) : null;
    const t = existing ? clone(existing) : { id: L.uid(), name: '', subject: '', body: '' };
    dlg.innerHTML = `<form method="dialog">
      <div class="dlg-head"><h2>${existing ? 'Edit template' : 'New template'}</h2></div>
      <div class="dlg-body"><div class="grid2">
        <div class="field wide"><label>Template name</label><input name="name" value="${esc(t.name)}" required></div>
        <div class="field wide"><label>Email subject</label><input name="subject" value="${esc(t.subject)}"></div>
        <div class="field wide"><label>Message</label><textarea name="body" rows="12">${esc(t.body)}</textarea></div>
        <div class="field wide muted small">Placeholders: {{company}} {{position}} {{contact_name}} {{contact_first_name}} {{my_name}} {{applied_date}} {{interview_date}} {{today}}</div>
      </div></div>
      <div class="dlg-foot"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">Save</button></div></form>`;
    $('[data-cancel]', dlg).onclick = () => dlg.close();
    $('form', dlg).onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      t.name = String(f.get('name')).trim(); t.subject = String(f.get('subject')); t.body = String(f.get('body'));
      if (existing) Object.assign(existing, t); else data.templates.push(t);
      dlg.close();
      commit();
    };
    dlg.showModal();
  }

  function templateContext(job, contact) {
    const past = (job && job.interviews || []).filter(iv => iv.at && iv.at <= L.nowLocal()).map(iv => iv.at).sort().pop();
    const next = (job && job.interviews || []).filter(iv => iv.at && iv.at > L.nowLocal()).map(iv => iv.at).sort()[0];
    return {
      company: job ? job.company : '', position: job ? job.position : '',
      contact_name: contact ? contact.name : '', contact_first_name: contact ? firstName(contact.name) : '',
      my_name: S().myName, applied_date: job ? fmtDate(job.dateApplied) : '',
      interview_date: fmtDate(past || next || ''), today: fmtDate(today())
    };
  }

  // Pick a template, personalize it, then copy / open in email. onSent is called after "mark as sent".
  function useTemplate(job, tplId, onSent, onLog) {
    const dlg = $('#useTemplateDialog');
    let jobRef = job;
    let tpl = data.templates.find(t => t.id === tplId) || data.templates[0];
    let contact = jobRef ? mainContact(jobRef) : null;
    if (!tpl) { toast('Create a template first'); return; }

    function draw() {
      const ctx = templateContext(jobRef, contact);
      const subject = L.fillTemplate(tpl.subject, ctx);
      const body = L.fillTemplate(tpl.body, ctx);
      const contacts = jobRef ? jobContacts(jobRef) : [];
      dlg.innerHTML = `<form method="dialog">
        <div class="dlg-head"><h2>Use a template</h2></div>
        <div class="dlg-body"><div class="grid2">
          <div class="field"><label>Template</label><select id="ut-tpl">${options(data.templates.map(t => ({ value: t.id, label: t.name })), tpl.id)}</select></div>
          ${job ? '' : `<div class="field"><label>For which job?</label><select id="ut-job">${options(data.jobs.map(j => ({ value: j.id, label: `${j.company} — ${j.position || ''}` })), jobRef && jobRef.id, 'Choose a job…')}</select></div>`}
          <div class="field"><label>To</label><select id="ut-contact">${options(contacts.map(c => ({ value: c.id, label: c.name + (c.email ? ` <${c.email}>` : '') })), contact && contact.id, 'Nobody selected')}</select></div>
          <div class="field wide"><label>Subject</label><input id="ut-subject" value="${esc(subject)}"></div>
          <div class="field wide"><label>Message (you can edit before copying)</label><textarea id="ut-body" rows="12">${esc(body)}</textarea></div>
          ${/\{\{/.test(subject + body) ? '<div class="field wide small" style="color:var(--warn)">Some {{placeholders}} couldn\'t be filled — add the missing info (e.g. your name in Settings, a contact) or edit the text.</div>' : ''}
        </div></div>
        <div class="dlg-foot">
          <button type="button" data-cancel class="left">Close</button>
          <button type="button" data-copy>Copy message</button>
          <button type="button" data-mail>Open in email app</button>
          ${jobRef ? '<button type="button" class="primary" data-sent>Mark as sent (add to timeline)</button>' : ''}
        </div></form>`;
      $('#ut-tpl', dlg).onchange = e => { tpl = data.templates.find(t => t.id === e.target.value); draw(); };
      if ($('#ut-job', dlg)) $('#ut-job', dlg).onchange = e => { jobRef = jobById(e.target.value) || null; contact = jobRef ? mainContact(jobRef) : null; draw(); };
      $('#ut-contact', dlg).onchange = e => { contact = contactById(e.target.value) || null; draw(); };
      $('[data-cancel]', dlg).onclick = () => dlg.close();
      $('[data-copy]', dlg).onclick = () => copyText(`Subject: ${$('#ut-subject', dlg).value}\n\n${$('#ut-body', dlg).value}`);
      $('[data-mail]', dlg).onclick = () => {
        const to = contact && contact.email ? encodeURIComponent(contact.email) : '';
        openLink(`mailto:${to}?subject=${encodeURIComponent($('#ut-subject', dlg).value)}&body=${encodeURIComponent($('#ut-body', dlg).value)}`);
      };
      if ($('[data-sent]', dlg)) $('[data-sent]', dlg).onclick = () => {
        const a = { id: L.uid(), type: 'Email', at: L.nowLocal(), contactId: contact ? contact.id : '', recipient: '', outcome: 'Sent / no reply yet', note: `${tpl.name}: ${$('#ut-subject', dlg).value}` };
        dlg.close();
        if (onLog) onLog(a);
        else { jobRef.activities.push(a); jobRef.snoozedUntil = ''; }
        if (onSent) onSent();
        if (!onLog) commit();
        toast('Added to the activity timeline');
      };
    }
    draw();
    dlg.showModal();
  }

  // ---------- Settings ----------
  function openSettings() {
    const dlg = $('#settingsDialog');
    const s = S();
    const listEditor = (id, items, withKind) => `<div class="listedit" id="${id}">${items.map(it => listRow(withKind, it)).join('')}</div>
      <button type="button" class="sm" data-add="${id}" data-kind="${withKind ? 1 : ''}" style="margin-top:.4rem">+ Add</button>`;
    function listRow(withKind, it) {
      const name = typeof it === 'object' ? it.name : it;
      return `<div class="le-row" data-orig="${esc(name)}"><input type="text" value="${esc(name)}" aria-label="Name">
        ${withKind ? `<select aria-label="Kind">${options([{ value: 'todo', label: 'Not applied yet' }, { value: 'active', label: 'In progress — remind me' }, { value: 'closed', label: 'Closed — no reminders' }], it.kind)}</select>` : ''}
        <button type="button" class="sm" data-up title="Move up">↑</button><button type="button" class="sm" data-down title="Move down">↓</button><button type="button" class="sm danger" data-rm title="Remove">✕</button></div>`;
    }
    dlg.innerHTML = `<form method="dialog">
      <div class="dlg-head"><h2>Settings</h2></div>
      <div class="dlg-body">
        <fieldset><legend>General</legend><div class="grid2">
          <div class="field"><label>Your name (used in templates)</label><input name="myName" value="${esc(s.myName)}"></div>
          <div class="field"><label>Follow up every … days (default)</label><input type="number" min="1" max="60" name="defaultFollowUpDays" value="${esc(s.defaultFollowUpDays)}"></div>
          <div class="field"><label>Remind me before interviews (minutes)</label><input type="number" min="5" max="1440" name="interviewReminderMinutes" value="${esc(s.interviewReminderMinutes)}"></div>
        </div>
        <div style="margin-top:.75rem" class="list">
          <label class="row"><input type="checkbox" name="notifications" ${s.notifications ? 'checked' : ''}> Show computer notifications for follow-ups, interviews and thank-you notes</label>
          <label class="row"><input type="checkbox" name="keepInTray" ${s.keepInTray ? 'checked' : ''}> Keep running in the menu bar when the window is closed (so reminders still arrive)</label>
          <label class="row"><input type="checkbox" name="openAtLogin" ${s.openAtLogin ? 'checked' : ''}> Start Job Tracker when I log in to my computer</label>
        </div></fieldset>
        <fieldset><legend>Statuses</legend><p class="small muted" style="margin-top:0">Rename, reorder, add or remove. “In progress” statuses get follow-up reminders.</p>${listEditor('le-status', s.statuses, true)}</fieldset>
        <div class="settings-lists">
          <div>
            <fieldset><legend>Likelihood of hiring</legend>${listEditor('le-like', s.likelihoods, false)}</fieldset>
            <fieldset><legend>Tags</legend>${listEditor('le-tags', s.tags, false)}</fieldset>
          </div>
        </div>
        <fieldset><legend>Your data</legend>
          <p class="small muted" id="dataPath">${D ? 'Everything is saved on this computer.' : 'Running in a browser: data is saved in this browser only.'}</p>
          <div class="row">
            <button type="button" data-export>Save a backup…</button>
            <button type="button" data-import>Restore from backup…</button>
            <button type="button" data-csv>Export to Excel (CSV)…</button>
            ${D ? '<button type="button" data-showdata>Show data file</button>' : ''}
          </div>
        </fieldset>
      </div>
      <div class="dlg-foot"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">Save settings</button></div></form>`;

    if (D) D.info().then(i => { const p = $('#dataPath', dlg); if (p) p.textContent = `Everything is saved on this computer in: ${i.dataFile}`; });

    dlg.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || !dlg.contains(b)) return;
      const row = b.closest('.le-row');
      if (b.dataset.add) { $('#' + b.dataset.add, dlg).insertAdjacentHTML('beforeend', listRow(!!b.dataset.kind, b.dataset.kind ? { name: '', kind: 'active' } : '')); $('#' + b.dataset.add + ' .le-row:last-child input', dlg).focus(); }
      else if (row && b.hasAttribute('data-rm')) row.remove();
      else if (row && b.hasAttribute('data-up') && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
      else if (row && b.hasAttribute('data-down') && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
    };
    $('[data-cancel]', dlg).onclick = () => dlg.close();
    $('[data-export]', dlg).onclick = exportBackup;
    $('[data-import]', dlg).onclick = () => importBackup(() => dlg.close());
    $('[data-csv]', dlg).onclick = exportCsv;
    if ($('[data-showdata]', dlg)) $('[data-showdata]', dlg).onclick = () => D.info().then(i => D.showInFolder(i.dataFile));

    $('form', dlg).onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const rows = (id) => $$(`#${id} .le-row`, dlg).map(r => ({ orig: r.dataset.orig, name: $('input', r).value.trim(), kind: $('select', r) ? $('select', r).value : undefined })).filter(r => r.name);
      const st = rows('le-status'), lk = rows('le-like'), tg = rows('le-tags');
      if (!st.length) { toast('Keep at least one status'); return; }
      // Renaming an option renames it on every job too.
      for (const r of st) if (r.orig && r.orig !== r.name) data.jobs.forEach(j => { if (j.status === r.orig) j.status = r.name; });
      for (const r of lk) if (r.orig && r.orig !== r.name) data.jobs.forEach(j => { if (j.likelihood === r.orig) j.likelihood = r.name; });
      for (const r of tg) if (r.orig && r.orig !== r.name) data.jobs.forEach(j => { j.tags = (j.tags || []).map(t => t === r.orig ? r.name : t); });
      Object.assign(s, {
        myName: String(f.get('myName') || '').trim(),
        defaultFollowUpDays: Math.max(1, Number(f.get('defaultFollowUpDays')) || 3),
        interviewReminderMinutes: Math.max(5, Number(f.get('interviewReminderMinutes')) || 60),
        notifications: f.get('notifications') === 'on',
        keepInTray: f.get('keepInTray') === 'on',
        openAtLogin: f.get('openAtLogin') === 'on',
        statuses: st.map(r => ({ name: r.name, kind: r.kind })),
        likelihoods: lk.map(r => r.name),
        tags: tg.map(r => r.name)
      });
      if (s.notifications && !D && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      dlg.close();
      commit();
      toast('Settings saved');
    };
    dlg.showModal();
  }

  // ---------- Import / export ----------
  async function download(name, content, type) {
    if (D) { if (await D.exportFile(name, content)) toast('Saved'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function exportBackup() { download(`job-tracker-backup-${today()}.json`, JSON.stringify(data, null, 2), 'application/json'); }
  function exportCsv() {
    const cols = ['Company', 'Position', 'Status', 'Likelihood', 'Location', 'Salary', 'Date applied', 'Deadline', 'Last contacted', 'Next follow-up',
      'Main contact', 'Contact phone', 'Contact email', 'Resume used', 'Cover letter used', 'Tags', 'Website', 'Interviews', 'Notes'];
    const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [cols.map(q).join(',')];
    for (const j of data.jobs) {
      const c = mainContact(j) || {};
      lines.push([j.company, j.position, j.status, j.likelihood, j.location, j.salary, j.dateApplied, j.deadline, L.lastContact(j), L.nextFollowUp(j, S()) || '',
        c.name, c.phone, c.email, (j.resume || {}).label, (j.coverLetter || {}).label, (j.tags || []).join('; '), j.url, (j.interviews || []).length, j.notes].map(q).join(','));
    }
    download(`job-tracker-${today()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
  }
  async function importBackup(done) {
    let text = null;
    if (D) text = await D.importFile();
    else {
      text = await new Promise(res => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); f.text().then(res); };
        inp.click();
      });
    }
    if (!text) return;
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) { toast('That file is not a Job Tracker backup'); return; }
    if (!parsed || !Array.isArray(parsed.jobs)) { toast('That file is not a Job Tracker backup'); return; }
    if (!confirm(`Replace your current data (${data.jobs.length} jobs) with this backup (${parsed.jobs.length} jobs)?`)) return;
    data = L.withDefaults(parsed);
    if (done) done();
    commit();
    toast('Backup restored');
  }

  // ---------- font size ----------
  function applyFont() {
    const i = Math.min(FONT_SIZES.length - 1, Math.max(0, FONT_ZERO + (Number(S().fontStep) || 0)));
    document.documentElement.style.setProperty('--font-base', FONT_SIZES[i] + 'px');
    $('#fontDown').disabled = i === 0;
    $('#fontUp').disabled = i === FONT_SIZES.length - 1;
  }
  function changeFont(delta) {
    const step = (Number(S().fontStep) || 0) + delta;
    S().fontStep = delta === 0 ? 0 : Math.min(FONT_SIZES.length - 1 - FONT_ZERO, Math.max(-FONT_ZERO, step));
    persist();
    applyFont();
  }

  // ---------- startup ----------
  function go(view) { ui.view = view; S().view = view; persist(); render(); $('#view').focus(); }

  async function init() {
    await load();
    ui.view = S().view || 'today';
    $$('.nav[data-view]').forEach(b => b.onclick = () => go(b.dataset.view));
    $('#openSettings').onclick = openSettings;
    $('#addJob').onclick = () => openJob(null);
    $('#fontUp').onclick = () => changeFont(1);
    $('#fontDown').onclick = () => changeFont(-1);
    $('#search').addEventListener('input', e => {
      ui.search = e.target.value.trim();
      if (ui.view === 'today' || ui.view === 'templates') ui.view = 'sheet';
      render();
    });
    document.addEventListener('keydown', e => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); changeFont(1); }
      else if (mod && e.key === '-') { e.preventDefault(); changeFont(-1); }
      else if (mod && e.key === '0') { e.preventDefault(); changeFont(0); }
      else if (mod && e.key.toLowerCase() === 'n' && !document.querySelector('dialog[open]')) { e.preventDefault(); openJob(null); }
      else if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#search').focus(); }
    });
    // Links inside the app open in the browser / mail app / phone app.
    document.addEventListener('click', e => {
      const a = e.target.closest('a[href]');
      if (!a) return;
      e.preventDefault();
      openLink(a.getAttribute('href'));
    });
    if (D) D.onNavigate(v => { document.querySelectorAll('dialog[open]').length || go(v); });
    render();
    setInterval(render, 5 * 60 * 1000); // keep "today"/overdue labels fresh if the app stays open
    if (!D) startBrowserReminders();
  }

  // Basic reminders when running in a browser tab (the desktop app does this in the background instead).
  function startBrowserReminders() {
    const shown = new Set();
    setInterval(() => {
      if (!S().notifications || !('Notification' in window) || Notification.permission !== 'granted') return;
      const due = L.dueFollowUps(data);
      const key = today() + due.map(j => j.id).join();
      if (due.length && !shown.has(key)) { shown.add(key); new Notification(`${due.length} follow-up${due.length > 1 ? 's' : ''} due`, { body: due.map(j => j.company).join(', ') }); }
    }, 60000);
  }

  init();
})();
