// Biology Major Audit page.
// Reads a transcript PDF in the browser, runs the audit, and shows it. Nothing is stored:
// no localStorage, no cookies, no network requests except loading this site's own files.
(function () {
  const $ = id => document.getElementById(id);
  let RULES = null;

  // ---------- tiny DOM helper: all transcript text goes in as textContent, never HTML ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v; else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const LABEL = { done: 'Done', in_progress: 'In progress', missing: 'Missing', review: 'Review' };
  const pill = status => h('span', { class: `pill ${status}` }, LABEL[status] || status);
  const gradeEl = g => g == null ? h('span', { class: 'muted' }, 'in progress') : h('span', { class: `grade ${g}` }, g);
  const courseLine = c => h('div', { class: 'course' }, h('code', {}, c.code), ' ', c.title || '', ' · ', gradeEl(c.grade), c.term ? h('span', { class: 'muted' }, ' · ' + c.term) : null);

  // ---------- rules ----------
  async function loadRules() {
    try {
      const res = await fetch('rules-2026.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      setRules(await res.json());
    } catch (e) {
      // Opened by double-clicking (file://): browsers block reading files that way
      $('rulesInfo').textContent = 'Rules not loaded. Open this page from its website, or load the rules file below.';
      $('rulesPickLabel').hidden = false;
    }
  }
  function setRules(r) {
    RULES = r;
    $('rulesInfo').textContent = `${r._about.program} · rules ${r._about.rules_version}`;
    $('rulesPickLabel').hidden = true;
    AdvisingMap.setRules(r);
    if (!$('mapView').hidden) AdvisingMap.render();
  }

  // ---------- tabs ----------
  function showTab(which) {
    const map = which === 'map';
    $('auditView').hidden = map; $('mapView').hidden = !map;
    $('tabAudit').classList.toggle('active', !map); $('tabMap').classList.toggle('active', map);
    $('tabAudit').setAttribute('aria-selected', String(!map)); $('tabMap').setAttribute('aria-selected', String(map));
    if (map) AdvisingMap.render();
  }
  $('tabAudit').onclick = () => showTab('audit');
  $('tabMap').onclick = () => showTab('map');
  $('rulesFile').onchange = async e => {
    try { setRules(JSON.parse(await e.target.files[0].text())); } catch (err) { showError('That rules file could not be read: ' + err.message); }
  };

  // ---------- input ----------
  const drop = $('drop'), fileInput = $('file');
  drop.onclick = () => fileInput.click();
  drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) runPdf(e.dataTransfer.files[0]); };
  fileInput.onchange = () => { if (fileInput.files[0]) runPdf(fileInput.files[0]); fileInput.value = ''; };
  $('demoBtn').onclick = () => run(DEMO_STUDENT.terms, null, DEMO_STUDENT.label);
  $('clearBtn').onclick = clearAll;

  function showError(msg) { const e = $('error'); e.textContent = msg; e.hidden = !msg; }

  async function runPdf(file) {
    showError('');
    if (!RULES) return showError('Load the rules first.');
    drop.querySelector('strong').textContent = 'Reading…';
    try {
      const pages = await readPdfItems(file);
      const parsed = TranscriptParser.parseTranscript(pages);
      const n = parsed.terms.reduce((s, t) => s + t.courses.length, 0);
      if (!n) throw new Error('No courses were found. Is this a Rutgers unofficial transcript?');
      run(parsed.terms, parsed.reported, 'Transcript loaded');
    } catch (err) {
      showError(err.message || String(err));
    } finally {
      drop.querySelector('strong').textContent = 'Drop an unofficial transcript PDF here';
    }
  }

  function clearAll() {
    for (const id of ['summary', 'warnings', 'core', 'electives', 'next', 'transcript']) $(id).replaceChildren();
    $('results').hidden = true;
    $('start').hidden = false;
    AdvisingMap.setAudit(null);
    showError('');
  }

  // ---------- render ----------
  function run(terms, reported, label) {
    if (!RULES) return showError('Load the rules first.');
    const a = AdvisingEngine.audit(RULES, terms);
    AdvisingMap.setAudit(a);
    $('studentLabel').textContent = label;
    renderSummary(a, terms, reported);
    renderWarnings(a);
    renderCore(a);
    renderElectives(a);
    renderNext(a);
    renderTranscript(terms);
    $('start').hidden = true;
    $('results').hidden = false;
    window.scrollTo(0, 0);
  }

  function tile(label, value, note, cls) {
    return h('div', { class: `tile ${cls || ''}` }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), note ? h('div', { class: 'note' }, note) : null);
  }

  function renderSummary(a, terms, reported) {
    const tiles = [];
    // Parse check against the transcript's own totals
    if (reported && reported.cumAvg != null) {
      const g = TranscriptParser.computeGpa(terms.flatMap(t => t.courses));
      const ok = g.gpa != null && Math.abs(g.gpa - reported.cumAvg) < 0.0015;
      tiles.push(tile('Transcript read', ok ? 'Verified' : 'Mismatch',
        ok ? `GPA ${reported.cumAvg.toFixed(3)} matches` : `Read ${g.gpa?.toFixed(3)} vs printed ${reported.cumAvg.toFixed(3)}: a row was misread`, ok ? 'good' : 'bad'));
    } else if (reported) {
      tiles.push(tile('Transcript read', 'Unchecked', 'No cumulative GPA printed to check against'));
    }
    const coreSlots = a.core.flatMap(r => r.slots);
    const coreDone = coreSlots.filter(s => s.status === 'done').length;
    tiles.push(tile('Core', `${coreDone} / ${coreSlots.length}`, 'requirements complete', coreDone === coreSlots.length ? 'good' : ''));
    const tot = a.electives.checks.find(c => c.name === 'Total elective credits');
    tiles.push(tile('Elective credits', `${tot.have} / ${tot.need}`, tot.withInProgress > tot.have ? `${tot.withInProgress} with current courses` : null, tot.have >= tot.need ? 'good' : ''));
    tiles.push(tile('BioSci GPA', a.gpa.value == null ? '—' : a.gpa.value.toFixed(3), `${a.gpa.credits} credits · minimum ${a.gpa.min}`, a.gpa.belowMin ? 'bad' : ''));
    tiles.push(tile('D grades in major', `${a.dGrades.count} / ${a.dGrades.max}`, a.dGrades.courses.map(c => c.code).join(', ') || 'max allowed', a.dGrades.over ? 'bad' : ''));
    tiles.push(tile('Entry (Gen Bio, C or better)', LABEL[a.entry.status], a.entry.courses.map(c => `${c.code.slice(-3)}: ${c.grade || LABEL[c.status]}`).join(' · '), a.entry.status === 'done' ? 'good' : a.entry.status === 'missing' ? 'bad' : ''));
    $('summary').replaceChildren(...tiles);
  }

  function renderWarnings(a) {
    const out = a.warnings.map(w => h('div', { class: 'warn' }, w));
    const review = a.core.flatMap(r => r.slots).filter(s => s.status === 'review');
    if (review.length || a.electives.unlisted.length) {
      out.push(h('div', { class: 'warn soft' },
        `Needs your judgment: ${review.length ? review.length + ' core requirement(s) to review' : ''}${review.length && a.electives.unlisted.length ? ' and ' : ''}${a.electives.unlisted.length ? a.electives.unlisted.length + ' life-science course(s) not on the approved list' : ''}. Details below.`));
    }
    $('warnings').replaceChildren(...out);
  }

  function renderCore(a) {
    $('core').replaceChildren(...a.core.map(r => h('div', { class: 'card' },
      h('div', { class: 'card-head' }, `${r.id.replace('_', ' + ')}  ${r.name}`, r.suggestedYear ? h('span', { class: 'year' }, `suggested year ${r.suggestedYear}`) : null),
      r.slots.map(s => h('div', { class: 'row' },
        pill(s.status),
        h('div', {},
          h('div', { class: 'what' }, s.name),
          s.courses.length ? s.courses.map(courseLine) : h('div', { class: 'detail' }, s.status === 'missing' ? 'Not taken' : ''),
          s.note ? h('div', { class: 'flag' }, s.note) : null,
          s.status === 'missing' && s.substitution ? h('div', { class: 'detail' }, 'Substitution possible: ' + s.substitution) : null,
          s.status === 'missing' && s.recommended ? h('div', { class: 'detail' }, 'Recommended: ' + s.recommended) : null,
        ))),
    )));
  }

  // Widths are set through the style property: the page's security policy blocks inline style attributes
  function bar(pctDone, pctInProgress) {
    const d = h('div', { class: 'd' }), p = h('div', { class: 'p' });
    d.style.width = Math.max(0, pctDone) + '%';
    p.style.width = Math.max(0, pctInProgress) + '%';
    return h('div', { class: 'bar' }, d, p);
  }

  function renderElectives(a) {
    const E = a.electives;
    const checks = h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Requirements'),
      E.checks.map(c => {
        const pctD = Math.min(100, (c.have / c.need) * 100);
        const pctP = Math.min(100 - pctD, ((c.withInProgress - c.have) / c.need) * 100);
        return h('div', { class: 'row' }, pill(c.status), h('div', {},
          h('div', { class: 'what' }, c.name.replace('Distribution: ', '')),
          h('div', { class: 'detail' }, `${c.have} of ${c.need} ${c.unit === 'course' && c.need > 1 ? 'courses' : c.unit}` + (c.withInProgress > c.have ? ` · ${c.withInProgress} with current courses` : '') + (c.detail ? ` · ${c.detail}` : '')),
          c.need > 1 ? bar(pctD, pctP) : null,
        ));
      }));
    const counted = h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Courses counting as electives'),
      E.counted.length ? h('div', { class: 'row' }, h('span'), h('div', {}, E.counted.map(c => h('div', { class: 'course' },
        h('code', {}, c.code), ' ', c.title, ` · ${c.credits} cr · `, gradeEl(c.grade),
        c.lab ? h('span', { class: 'tag' }, 'LAB') : null, c.experiential ? h('span', { class: 'tag' }, 'EXP/LAB') : null)))) :
        h('div', { class: 'row' }, h('span'), h('div', { class: 'detail' }, 'None yet')));
    const notes = Object.entries(E.notes);
    const notCounted = notes.length ? h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Taken but not counted'),
      notes.map(([code, msgs]) => h('div', { class: 'row' }, h('code', {}, code), h('div', { class: 'detail' }, msgs.join('; '))))) : null;
    const unlisted = E.unlisted.length ? h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Not on the approved list: your call'),
      E.unlisted.map(c => h('div', { class: 'row' }, pill('review'), courseLine(c)))) : null;
    $('electives').replaceChildren(checks, counted, notCounted, unlisted);
  }

  function renderNext(a) {
    const N = a.eligibleNext;
    const cards = [];
    const coreReady = N.core.filter(o => o.courses.every(c => c.ok));
    const coreBlocked = N.core.filter(o => !o.courses.every(c => c.ok));
    // One line per requirement: the usual route first, other routes as "or …"
    const byReq = list => { const m = new Map(); for (const o of list) { if (!m.has(o.requirement)) m.set(o.requirement, []); m.get(o.requirement).push(o); } return [...m.entries()]; };
    const route = o => o.courses.map(c => c.code).join(' + ');
    if (coreReady.length) cards.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Core: ready to take'),
      h('ul', {}, byReq(coreReady).map(([req, opts]) => h('li', {},
        h('strong', {}, req.replace(/^\S+ /, '')), ': ', opts[0].courses.map(c => `${c.code} ${c.title || ''}`.trim()).join(' + '),
        opts.length > 1 ? h('div', { class: 'muted' }, 'or ' + opts.slice(1).map(route).join('; or ')) : null)))));
    const readyReqs = new Set(coreReady.map(o => o.requirement));
    const blocked = coreBlocked.filter(o => !readyReqs.has(o.requirement));
    if (blocked.length) cards.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Core: not yet (prereqs)'),
      h('ul', {}, byReq(blocked).map(([req, opts]) => h('li', {}, h('strong', {}, req.replace(/^\S+ /, '')), ': ',
        opts[0].courses.map(c => c.ok ? c.code : `${c.code} (needs ${c.missing.join(', ')})`).join(' + '))))));

    if (N.unmetElectiveChecks.length) {
      const multi = N.electives.filter(c => c.fills.length >= 3).sort((x, y) => y.fills.length - x.fills.length);
      if (multi.length) cards.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Electives that fill several gaps'),
        h('ul', {}, multi.slice(0, 12).map(electiveItem))));
      for (const need of N.unmetElectiveChecks.filter(n => n.startsWith('Distribution') || n.startsWith('Lab'))) {
        const opts = N.electives.filter(c => c.fills.includes(need));
        cards.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, need.replace('Distribution: ', ''), h('span', { class: 'year' }, `${opts.length} open`)),
          h('ul', {}, opts.slice(0, 10).map(electiveItem), opts.length > 10 ? h('li', { class: 'muted' }, `…and ${opts.length - 10} more`) : null)));
      }
    }
    if (!cards.length) cards.push(h('div', { class: 'card' }, h('div', { class: 'row' }, pill('done'), h('div', {}, 'Every requirement is done or in progress.'))));
    const assumed = N.electives.some(c => c.assumed);
    $('next').replaceChildren(h('div', { class: 'next-grid' }, cards),
      assumed ? h('p', { class: 'muted' }, 'Courses marked "prereqs assumed" aren\'t in the catalog data yet; they assume a year of General Biology.') : null);
  }
  function electiveItem(c) {
    return h('li', {}, h('code', {}, c.code), ' ', c.title, c.cr ? ` (${c.cr} cr)` : '',
      c.lab ? h('span', { class: 'tag' }, 'LAB') : null, c.offered ? h('span', { class: 'tag' }, c.offered) : null,
      c.takeWith && c.takeWith.length ? h('span', { class: 'tag with' }, 'take with ' + c.takeWith.join(' + ')) : null,
      c.assumed ? h('span', { class: 'tag assumed', title: 'Prerequisites not in the rules yet; assumed to be a year of General Biology' }, 'prereqs assumed') : null,
      c.note ? h('div', { class: 'muted small' }, c.note) : null);
  }

  function renderTranscript(terms) {
    const rows = terms.flatMap(t => t.courses.map(c => h('tr', {}, h('td', {}, `${t.term} ${t.year}`), h('td', {}, h('code', {}, c.code)), h('td', {}, c.title), h('td', {}, c.credits ?? ''), h('td', {}, c.grade ?? 'in progress'))));
    $('transcript').replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ['Term', 'Course', 'Title', 'Cr', 'Grade'].map(x => h('th', {}, x)))), h('tbody', {}, rows)));
  }

  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  loadRules();
})();
