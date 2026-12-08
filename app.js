// Biology Major Audit page.
// Reads a transcript PDF in the browser, runs the audit, and shows it. Nothing is stored:
// no localStorage, no cookies, no network requests except loading this site's own files.
(function () {
  const $ = id => document.getElementById(id);
  let RULES = null;
  let INTERESTS = [];                 // career goals and subject interests (interests.json)
  const GOALS = new Set();            // the student's picks, this session only; never saved
  let MAX_PER_TERM = 4;
  let CURRENT = null;                 // { terms, audit, reported, label, plan }

  // ---------- tiny DOM helper: all transcript text goes in as textContent, never HTML ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);   // never an inline handler (blocked by the page's policy)
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) {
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
      try {
        const ir = await fetch('interests.json', { cache: 'no-store' });
        if (ir.ok) INTERESTS = (await ir.json()).interests || [];
      } catch (e) { INTERESTS = []; }       // the audit works without interests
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
    for (const id of ['summary', 'warnings', 'goals', 'core', 'electives', 'plan', 'next', 'transcript']) $(id).replaceChildren();
    $('results').hidden = true;
    $('start').hidden = false;
    GOALS.clear(); CURRENT = null;
    AdvisingMap.setAudit(null, null);
    AdvisingMap.setPlan(null);
    showError('');
  }

  // ---------- render ----------
  function run(terms, reported, label) {
    if (!RULES) return showError('Load the rules first.');
    const a = AdvisingEngine.audit(RULES, terms);
    CURRENT = { terms, audit: a, reported, label, plan: null };
    AdvisingMap.setAudit(a, terms);
    $('studentLabel').textContent = label;
    renderSummary(a, terms, reported);
    renderWarnings(a);
    renderCore(a);
    renderElectives(a);
    refreshGoals();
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

  // ---------- goals & interests ----------
  const selectedInterests = () => INTERESTS.filter(i => GOALS.has(i.id));
  const interestScore = code => selectedInterests().reduce((s, it) => s + ((it.key || []).includes(code) ? 3 : (it.related || []).includes(code) ? 1 : 0), 0);
  const interestMatches = code => selectedInterests().filter(it => (it.key || []).includes(code) || (it.related || []).includes(code))
    .map(it => ({ name: it.name, key: (it.key || []).includes(code) }));

  // Everything that depends on the chosen goals
  function refreshGoals() {
    if (!CURRENT) return;
    renderPlan();          // first: the goal cards show each course's planned semester
    renderGoals();
    renderNext(CURRENT.audit);
    if (!$('mapView').hidden) AdvisingMap.render();
  }

  // Where a course stands for this student
  function courseStatus(code) {
    const rec = CURRENT.audit.record, r = rec[code];
    if (r && r.status === 'done') return { cls: 'done', text: `Done (${r.grade})` };
    if (r && r.status === 'in_progress') return { cls: 'in_progress', text: 'In progress' };
    for (const [name, opts] of Object.entries(RULES.conflict_sets)) {
      if (name.startsWith('_') || !opts.flat().includes(code)) continue;
      const other = opts.flat().find(x => x !== code && rec[x] && (rec[x].status === 'done' || rec[x].status === 'in_progress') && !opts.some(o => o.includes(x) && o.includes(code)));
      if (other) return { cls: 'review', text: `Covered by ${other}` };
    }
    const planned = CURRENT.plan && CURRENT.plan.semesterOf[code];
    const sem = planned ? CURRENT.plan.semesters[planned - 1].label : null;
    if (!RULES.courses[code]) return { cls: 'missing', text: 'Not taken' };
    const pm = AdvisingEngine.prereqsMet(RULES, rec, code);
    if (pm.ok) return { cls: 'open', text: sem ? `Open now · planned ${sem}` : 'Open now' };
    return { cls: sem ? 'later' : 'missing', text: `Needs ${AdvisingEngine.describeMissing(pm).join(', ')}${sem ? ` · planned ${sem}` : ''}` };
  }

  function renderGoals() {
    const box = $('goals');
    if (!INTERESTS.length) { box.replaceChildren(); return; }
    const chipBtn = it => h('button', { type: 'button', class: 'goal-chip' + (GOALS.has(it.id) ? ' on' : ''), 'aria-pressed': String(GOALS.has(it.id)),
      onclick: () => { GOALS.has(it.id) ? GOALS.delete(it.id) : GOALS.add(it.id); refreshGoals(); } }, it.name);
    const picker = h('div', { class: 'card' },
      h('div', { class: 'card-head' }, 'Goals & interests', h('span', { class: 'year' }, 'Pick what the student is aiming for. Nothing is saved.')),
      h('div', { class: 'goal-body' },
        h('div', { class: 'goal-group' }, h('span', { class: 'goal-label' }, 'Careers'), INTERESTS.filter(i => i.kind === 'career').map(chipBtn)),
        h('div', { class: 'goal-group' }, h('span', { class: 'goal-label' }, 'Subjects'), INTERESTS.filter(i => i.kind === 'subject').map(chipBtn))));
    box.replaceChildren(picker, selectedInterests().length ? h('div', { class: 'goal-grid' }, selectedInterests().map(goalCard)) : null);
  }

  function goalCard(it) {
    const rec = CURRENT.audit.record;
    const line = code => {
      const st = courseStatus(code);
      return h('li', {}, h('code', {}, code), ' ', (RULES.courses[code] || {}).title || '', ' ', h('span', { class: `pill ${st.cls}` }, st.text));
    };
    const outside = (it.outside_major || []).map(o => {
      const r = o.code && rec[o.code];
      const st = r && r.status === 'done' ? h('span', { class: 'pill done' }, `Done (${r.grade})`) : r && r.status === 'in_progress' ? h('span', { class: 'pill in_progress' }, 'In progress') : h('span', { class: 'pill missing' }, 'Not taken');
      return h('li', {}, o.code ? h('code', {}, o.code) : null, o.code ? ' ' : null, o.title, ' ', st, o.verify ? h('span', { class: 'muted small' }, ' (number unconfirmed)') : null, h('div', { class: 'muted small' }, o.why));
    });
    return h('div', { class: 'card goal-card' },
      h('div', { class: 'card-head' }, it.name, h('span', { class: 'year' }, it.kind === 'career' ? 'Career goal' : 'Subject')),
      h('div', { class: 'goal-content' },
        it.description ? h('p', { class: 'muted' }, it.description) : null,
        h('h5', {}, 'Key electives'), h('ul', {}, (it.key || []).map(line)),
        (it.related || []).length ? h('details', {}, h('summary', {}, `Related electives (${it.related.length})`), h('ul', {}, it.related.map(line))) : null,
        (it.core_choices || []).length ? [h('h5', {}, 'Core-course choices'), h('ul', {}, it.core_choices.map(t => h('li', {}, t)))] : null,
        outside.length ? [h('h5', {}, 'Outside the major'), h('ul', {}, outside)] : null,
        (it.notes || []).length ? [h('h5', {}, 'Notes'), h('ul', {}, it.notes.map(t => h('li', {}, t)))] : null));
  }

  // ---------- semester plan ----------
  const SHORT_CHECK = { 'Total elective credits': 'credits', 'Credits at 300-400 level': '300-400 credits', 'Lab courses (300-400 level)': 'a lab' };
  function reasonTag(c) {
    if (c.kind === 'retake') return h('span', { class: 'tag k-retake' }, c.reasons.find(r => r.startsWith('Retake')).replace('Retake: ', 'Retake · '));
    if (c.kind === 'core') return h('span', { class: 'tag k-core' }, c.reasons[0].replace('Core: ', 'Core · '));
    if (c.kind === 'goal') return h('span', { class: 'tag k-goal' }, c.reasons.filter(r => r.startsWith('Goal: ')).map(r => r.slice(6)).join(', '));
    if (c.kind === 'fill') {
      const parts = c.reasons[0].replace('Elective: ', '').split(', ').map(x => SHORT_CHECK[x] || x.replace(/ \(.*\)/, ' group'));
      return h('span', { class: 'tag k-fill' }, 'Elective · ' + parts.join(', '));
    }
    return h('span', { class: 'tag k-pre' }, c.reasons[0].replace('Needed for ', 'needed for ').replace('Goes with ', 'goes with '));
  }

  function renderPlan() {
    const sel = selectedInterests();
    const p = AdvisingPlanner.plan(RULES, CURRENT.terms, { targets: AdvisingPlanner.interestTargets(sel), interests: sel, maxPerTerm: MAX_PER_TERM });
    CURRENT.plan = p;
    AdvisingMap.setPlan(p, sel.map(i => i.name));
    const per = h('select', { 'aria-label': 'Major courses per semester' }, [2, 3, 4, 5, 6].map(n => { const o = h('option', { value: String(n) }, `${n} major courses a semester`); if (n === MAX_PER_TERM) o.selected = true; return o; }));
    per.onchange = () => { MAX_PER_TERM = +per.value; refreshGoals(); };
    const mapBtn = h('button', { type: 'button' }, 'Show on the prereq map');
    mapBtn.onclick = () => { AdvisingMap.setMode('plan'); showTab('map'); };
    const controls = h('div', { class: 'plan-controls' }, per, p.semesters.length ? mapBtn : null,
      sel.length ? h('span', { class: 'muted small' }, `Planning toward: ${sel.map(i => i.name).join(', ')}`) : h('span', { class: 'muted small' }, 'Pick goals above to plan toward them; without goals this plans the rest of the major.'));
    const cards = p.semesters.map(s => {
      const cr = s.courses.reduce((t, c) => t + (c.cr || 0), 0);
      return h('div', { class: 'card plan-card' },
        h('div', { class: 'card-head' }, s.label, h('span', { class: 'year' }, `${s.courses.length} course${s.courses.length > 1 ? 's' : ''} · ${cr} cr`)),
        h('ul', {}, s.courses.map(c => h('li', {}, h('code', {}, c.code), ' ', c.title || h('span', { class: 'muted' }, 'not in the rules'), c.cr ? h('span', { class: 'muted' }, ` (${c.cr})`) : null,
          h('div', {}, reasonTag(c),
            c.coreq.length ? h('span', { class: 'tag with' }, 'with ' + c.coreq.join(' + ')) : null,
            c.offered ? h('span', { class: 'tag' }, c.offered) : null,
            c.assumed ? h('span', { class: 'tag assumed' }, 'prereqs assumed') : null)))));
    });
    const extras = [];
    if (p.remaining.length) extras.push(h('div', { class: 'warn soft' }, 'After this plan the electives are still short: ' + p.remaining.map(r => `${r.name.replace('Distribution: ', '')} (${r.have} of ${r.need})`).join('; ') + '. Add courses by hand.'));
    if (p.skipped.length) extras.push(h('p', { class: 'muted small' }, 'Left out because they overlap: ' + p.skipped.map(x => `${x.code} (${x.why})`).join('; ') + '.'));
    p.notes.forEach(n => extras.push(h('p', { class: 'muted small' }, n)));
    const outside = [...new Map(sel.flatMap(it => (it.outside_major || []).map(o => [o.code || o.title, o]))).values()]
      .filter(o => !(o.code && CURRENT.audit.record[o.code]));
    if (outside.length) extras.push(h('p', { class: 'small' }, h('strong', {}, 'Also fit in (outside the major): '), outside.map(o => `${o.code ? o.code + ' ' : ''}${o.title}`).join('; ')));
    $('plan').replaceChildren(controls,
      cards.length ? h('div', { class: 'plan-grid' }, cards) : h('div', { class: 'card' }, h('div', { class: 'row' }, pill('done'), h('div', {}, 'Nothing left to plan: every requirement is done or in progress.'))),
      ...extras,
      h('p', { class: 'muted small' }, `Major courses only, up to ${MAX_PER_TERM} a semester (a small lab rides along with its lecture), leaving room for general education. Fall and spring only. Check the Schedule of Classes for when each course actually runs.`));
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
        opts[0].courses.map(c => c.ok ? c.code : `${c.code} (needs ${AdvisingEngine.describeMissing(c).join(', ')})`).join(' + '))))));

    if (N.unmetElectiveChecks.length) {
      // With goals picked, courses that match them come first
      const rank = (x, y) => interestScore(y.code) - interestScore(x.code) || y.fills.length - x.fills.length;
      const multi = N.electives.filter(c => c.fills.length >= 3).sort(rank);
      if (multi.length) cards.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, 'Electives that fill several gaps'),
        h('ul', {}, multi.slice(0, 12).map(electiveItem))));
      for (const need of N.unmetElectiveChecks.filter(n => n.startsWith('Distribution') || n.startsWith('Lab'))) {
        const opts = N.electives.filter(c => c.fills.includes(need)).sort(rank);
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
      c.note ? h('div', { class: 'muted small' }, c.note) : null,
      c.tentative && c.tentative.length ? h('div', { class: 'muted small' }, 'Counts if they earn ' + c.tentative.map(t => `${t.need} or better in ${t.code}`).join(' and ')) : null,
      CURRENT ? interestMatches(c.code).map(m => h('span', { class: 'tag k-goal' }, (m.key ? '★ ' : '') + m.name)) : null);
  }

  function renderTranscript(terms) {
    const rows = terms.flatMap(t => t.courses.map(c => h('tr', {}, h('td', {}, `${t.term} ${t.year}`), h('td', {}, h('code', {}, c.code)), h('td', {}, c.title), h('td', {}, c.credits ?? ''), h('td', {}, c.grade ?? 'in progress'))));
    $('transcript').replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ['Term', 'Course', 'Title', 'Cr', 'Grade'].map(x => h('th', {}, x)))), h('tbody', {}, rows)));
  }

  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  loadRules();
})();
