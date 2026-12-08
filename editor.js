// Rules editor: edit courses (prerequisites, corequisites, flags, interest tags), interests,
// and program requirements; check everything; then download the files or commit them to GitHub.
// Drafts are kept in this browser (localStorage) so closing the tab doesn't lose work.
// The GitHub token is only held in memory for this tab.
(function () {
  const RULES_FILE = 'rules-2026.json', INTERESTS_FILE = 'interests.json';
  const DRAFT_KEY = 'advising-editor-draft-v1';
  const M = window.RulesModel;
  const $ = id => document.getElementById(id);
  const main = $('editorMain');
  const clone = x => JSON.parse(JSON.stringify(x));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const serialize = obj => JSON.stringify(obj, null, 2) + '\n';

  const S = {
    base: null, rules: null, interests: null,
    tab: 'courses', course: null, interest: null,
    q: '', view: 'attention', iq: '',
    token: '', gh: { owner: 'gabevillegas628', repo: 'advising', branch: 'main' },
    saveResult: null,
  };

  // ---------- DOM helper: text always goes in as text, never HTML ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    kids.flat(Infinity).forEach(k => { if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k))); });
    return el;
  }
  const titleOf = code => (S.rules.courses[code] || {}).title || '';
  const GRADES = ['A', 'B+', 'B', 'C+', 'C', 'D'];
  const gradeLabel = g => g === 'D' ? 'D (any passing grade)' : `${g} or better`;
  const defaultGrade = () => (S.rules.grade_policy || {}).prereq_min_grade_default || 'C';

  // ---------- loading and drafts ----------
  async function load() {
    try {
      const texts = await Promise.all([RULES_FILE, INTERESTS_FILE].map(f =>
        fetch(f, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.text(); })));
      S.base = { rules: JSON.parse(texts[0]), interests: JSON.parse(texts[1]) };
    } catch (e) {
      main.replaceChildren(h('div', { class: 'err-box' }, `Couldn't load the rules files (${e.message}). Open the editor from the website, or run "npx serve" in the repository folder and open the address it prints.`));
      return;
    }
    S.rules = clone(S.base.rules); S.interests = clone(S.base.interests);
    $('rulesInfo').textContent = `${S.rules._about.program} · rules ${S.rules._about.rules_version}`;
    buildDatalist();
    checkDraft();
    document.querySelectorAll('.tab').forEach(t => t.onclick = () => { S.tab = t.dataset.tab; render(); });
    render();
  }

  const changes = () => M.diff(S.base.rules, S.rules, S.base.interests, S.interests);

  function saveDraft() {
    if (S.draftPending) return;      // an older draft is waiting for Restore/Discard: don't overwrite it
    try {
      if (!changes().length) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ rules: S.rules, interests: S.interests, savedAt: new Date().toISOString(), base: S.base.rules._about.rules_version }));
    } catch (e) { /* storage unavailable: drafts just aren't kept */ }
  }
  function checkDraft() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return; }
    if (!d || !d.rules || !d.interests) return;
    const n = M.diff(S.base.rules, d.rules, S.base.interests, d.interests).length;
    if (!n) { try { localStorage.removeItem(DRAFT_KEY); } catch (e) {} return; }
    const b = $('draftBanner');
    b.replaceChildren(
      h('span', {}, `You have ${n} unsaved change${n > 1 ? 's' : ''} from ${new Date(d.savedAt).toLocaleString()}.`,
        d.base !== S.base.rules._about.rules_version ? ' The published rules have changed since then, so look over the Save tab before saving.' : ''),
      h('button', { type: 'button', onclick: () => { S.draftPending = false; S.rules = d.rules; S.interests = d.interests; b.hidden = true; buildDatalist(); render(); } }, 'Restore them'),
      h('button', { type: 'button', onclick: () => { S.draftPending = false; try { localStorage.removeItem(DRAFT_KEY); } catch (e) {} b.hidden = true; saveDraft(); } }, 'Discard'));
    b.hidden = false;
    S.draftPending = true;
  }

  let draftTimer = null;
  function touched() {
    const n = changes().length;
    const badge = $('changeCount');
    badge.textContent = n; badge.hidden = !n;
    clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300);
    if (S.tab === 'courses' && $('courseList')) renderCourseList();
    if (S.tab === 'interests' && $('interestList')) renderInterestList();
  }

  function buildDatalist() {
    $('courseCodes').replaceChildren(...Object.keys(S.rules.courses).sort().map(c => h('option', { value: c }, titleOf(c))));
  }

  // Turn what someone typed into a course number: "01:146:270", "146:270", or a unique title match
  function resolveCode(text) {
    const t = (text || '').trim(); if (!t) return null;
    const first = t.split(/\s+/)[0];
    if (M.CODE_RE.test(first)) return first;
    const codes = Object.keys(S.rules.courses);
    if (/^\d{3}:\d{3}$/.test(first)) { const m = codes.filter(c => c.endsWith(':' + first)); if (m.length === 1) return m[0]; }
    const q = t.toLowerCase();
    const byTitle = codes.filter(c => titleOf(c).toLowerCase().includes(q));
    return byTitle.length === 1 ? byTitle[0] : null;
  }

  // ---------- reusable pieces ----------
  function chip(code, onRemove) {
    const known = !!S.rules.courses[code];
    return h('span', { class: 'chip-c' + (known ? '' : ' unknown'), title: known ? titleOf(code) : 'Not in the rules (a course outside the major?)' },
      h('code', {}, code), known ? h('span', { class: 'nm' }, titleOf(code)) : h('span', { class: 'nm' }, 'not in rules'),
      onRemove ? h('button', { type: 'button', 'aria-label': `Remove ${code}`, onclick: onRemove }, '×') : null);
  }

  function codeInput(placeholder, onCode) {
    const input = h('input', { type: 'text', list: 'courseCodes', placeholder, 'aria-label': placeholder });
    const commit = () => {
      if (!input.value.trim()) return;
      const code = resolveCode(input.value);
      if (!code) { input.title = 'Type a course number like 01:146:270, or pick from the list'; input.style.color = 'var(--missing)'; return; }
      input.value = ''; input.style.color = ''; onCode(code);
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    return input;
  }

  // Alternatives ("routes"), each a list of courses that are all required
  function routesEditor(routes, onChange, { addLabel = '+ Add another route (OR)' } = {}) {
    const wrap = h('div', { class: 'routes' });
    const data = clone(routes);
    const emit = () => onChange(clone(data));
    const draw = (focusRoute) => {
      const kids = [];
      data.forEach((route, i) => {
        if (i > 0) kids.push(h('div', { class: 'or' }, 'OR'));
        const input = codeInput(route.length ? 'and…' : 'add a course (number or name)', code => {
          if (!route.includes(code)) route.push(code);
          emit(); draw(i);
        });
        kids.push(h('div', { class: 'route' + (route.length ? '' : ' empty') },
          route.map((code, j) => [j > 0 ? h('span', { class: 'plus' }, '+') : null, chip(code, () => { route.splice(j, 1); emit(); draw(); })]),
          input,
          h('button', { type: 'button', class: 'del-route', title: 'Remove this route', 'aria-label': 'Remove this route', onclick: () => { data.splice(i, 1); emit(); draw(); } }, '×')));
        if (focusRoute === i) setTimeout(() => input.focus(), 0);
      });
      kids.push(h('button', { type: 'button', class: 'add-route', onclick: () => { data.push([]); emit(); draw(data.length - 1); } }, addLabel));
      wrap.replaceChildren(...kids.flat());
    };
    draw();
    return wrap;
  }

  function listEditor(codes, onChange, placeholder = 'add a course') {
    const wrap = h('div', { class: 'route' });
    const draw = () => {
      wrap.replaceChildren(...codes.map((code, j) => chip(code, () => { codes.splice(j, 1); onChange(); draw(); })),
        codeInput(placeholder, code => { if (!codes.includes(code)) codes.push(code); onChange(); draw(); }));
    };
    draw();
    return wrap;
  }

  function textField(label, obj, key, { hint, multiline, placeholder } = {}) {
    const input = multiline
      ? h('textarea', { value: obj[key] || '', placeholder })
      : h('input', { type: 'text', value: obj[key] || '', placeholder });
    input.addEventListener('change', () => { const v = input.value.trim(); if (v) obj[key] = v; else delete obj[key]; touched(); });
    return h('div', { class: 'field' }, h('label', {}, label, input), hint ? h('div', { class: 'hint' }, hint) : null);
  }
  function linesField(label, obj, key, hint) {
    const ta = h('textarea', { value: (obj[key] || []).join('\n') });
    ta.addEventListener('change', () => { obj[key] = ta.value.split('\n').map(s => s.trim()).filter(Boolean); touched(); });
    return h('div', { class: 'field' }, h('label', {}, label, ta), hint ? h('div', { class: 'hint' }, hint) : null);
  }
  function check(label, obj, key) {
    const cb = h('input', { type: 'checkbox', checked: !!obj[key] });
    cb.addEventListener('change', () => { if (cb.checked) obj[key] = true; else delete obj[key]; touched(); });
    return h('label', {}, cb, ' ', label);
  }
  function numField(label, obj, key, hint) {
    const input = h('input', { type: 'number', step: 'any', value: obj[key] ?? '' });
    input.addEventListener('change', () => { const v = parseFloat(input.value); if (!isNaN(v)) obj[key] = v; touched(); });
    return h('div', { class: 'field' }, h('label', {}, label, input), hint ? h('div', { class: 'hint' }, hint) : null);
  }

  // ---------- render ----------
  function render() {
    document.querySelectorAll('.tab').forEach(t => { const on = t.dataset.tab === S.tab; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
    if (S.tab === 'courses') renderCourses();
    else if (S.tab === 'interests') renderInterests();
    else if (S.tab === 'requirements') renderRequirements();
    else renderSave();
    touched();
  }

  // ===================== Courses =====================
  const coreCodes = () => new Set(S.rules.core_requirements.flatMap(r => r.slots.flatMap(s => s.options.flat())));
  function courseBadges(code) {
    const c = S.rules.courses[code], b = S.base.rules.courses[code], out = [];
    if (!b) out.push(['new', 'new']); else if (!same(b, c)) out.push(['changed', 'changed']);
    if (c.elective && c.prereqs === undefined) out.push(['assumed', 'prereqs?']);
    if (c.verify) out.push(['check', 'check']);
    return out;
  }
  function courseShown(code) {
    const c = S.rules.courses[code];
    const q = S.q.trim().toLowerCase();
    if (q && !`${code} ${c.title || ''}`.toLowerCase().includes(q)) return false;
    if (code === S.course) return true;        // don't let the course being edited vanish from the list
    if (S.view === 'attention') return (c.elective && c.prereqs === undefined) || !!c.verify;
    if (S.view === 'electives') return !!c.elective;
    if (S.view === 'core') return coreCodes().has(code);
    if (S.view === 'changed') return courseBadges(code).some(([k]) => k === 'changed' || k === 'new');
    return true;
  }

  function renderCourses() {
    const search = h('input', { type: 'search', placeholder: 'Search courses', value: S.q, 'aria-label': 'Search courses' });
    search.addEventListener('input', () => { S.q = search.value; renderCourseList(); });
    const view = h('select', { 'aria-label': 'Which courses' },
      [['attention', 'Needs attention'], ['electives', 'Approved electives'], ['core', 'Core courses'], ['changed', 'Changed'], ['all', 'All courses']]
        .map(([v, t]) => h('option', { value: v, selected: S.view === v }, t)));
    view.addEventListener('change', () => { S.view = view.value; renderCourseList(); });
    const newCode = h('input', { type: 'text', placeholder: 'New course number, e.g. 01:146:480', 'aria-label': 'New course number' });
    const newTitle = h('input', { type: 'text', placeholder: 'Title', 'aria-label': 'New course title' });
    const addMsg = h('div', { class: 'hint' });
    const addBox = h('details', {}, h('summary', { class: 'small' }, '+ Add a course'),
      h('div', { class: 'field' }, newCode), h('div', { class: 'field' }, newTitle),
      h('button', { type: 'button', onclick: () => {
        const code = newCode.value.trim();
        if (!M.CODE_RE.test(code)) { addMsg.textContent = 'Use the full number, like 01:146:480.'; return; }
        if (S.rules.courses[code]) { addMsg.textContent = 'That course is already in the rules.'; S.course = code; renderCourses(); return; }
        S.rules.courses[code] = { title: newTitle.value.trim() || code, cr: 3, elective: true };
        S.course = code; S.view = 'all'; buildDatalist(); touched(); renderCourses();
      } }, 'Add as an approved elective'), addMsg);
    main.replaceChildren(h('div', { class: 'split' },
      h('aside', { class: 'sidebar' },
        h('div', { class: 'tools' }, search, view, h('div', { class: 'list-count', id: 'courseListCount' }), addBox),
        h('div', { class: 'list', id: 'courseList' })),
      h('section', { id: 'coursePanel' })));
    renderCourseList();
    renderCoursePanel();
  }

  function renderCourseList() {
    const list = $('courseList'); if (!list) return;
    const codes = Object.keys(S.rules.courses).filter(courseShown).sort();
    $('courseListCount').textContent = `${codes.length} course${codes.length === 1 ? '' : 's'}` + (S.view === 'attention' ? ' with missing prerequisites or a check flag' : '');
    list.replaceChildren(...codes.map(code => h('button', { type: 'button', class: 'item' + (code === S.course ? ' sel' : ''), onclick: () => { S.course = code; renderCourseList(); renderCoursePanel(); } },
      h('code', {}, code), courseBadges(code).map(([k, t]) => h('span', { class: `badge ${k}` }, t)),
      h('span', { class: 't' }, titleOf(code)))));
    if (!codes.length) list.append(h('p', { class: 'hint', style: null }, S.view === 'attention' ? 'Nothing needs attention.' : 'No courses match.'));
  }

  function renderCoursePanel() {
    const panel = $('coursePanel'); if (!panel) return;
    const code = S.course;
    if (!code || !S.rules.courses[code]) {
      panel.replaceChildren(h('div', { class: 'panel' }, h('p', { class: 'hint' }, 'Pick a course on the left. "Needs attention" lists electives with no prerequisites entered yet and courses marked for checking.')));
      return;
    }
    const c = S.rules.courses[code];

    // Credits: "3" or a range "1-4"
    const crText = c.cr_range ? `${c.cr_range[0]}-${c.cr_range[1]}` : (c.cr ?? '');
    const cr = h('input', { type: 'text', value: String(crText), placeholder: 'e.g. 3 or 1-4' });
    cr.addEventListener('change', () => {
      const v = cr.value.trim(), m = v.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/);
      if (m) { c.cr_range = [parseFloat(m[1]), parseFloat(m[2])]; delete c.cr; }
      else if (v === '') { delete c.cr; delete c.cr_range; }
      else if (!isNaN(parseFloat(v))) { c.cr = parseFloat(v); delete c.cr_range; }
      touched();
    });

    // Prerequisites
    const preBox = h('div');
    const preview = h('div', { class: 'preview' });
    const drawPreview = () => {
      const st = c.prereqs === undefined ? 'unknown' : c.prereqs.length ? 'some' : 'none';
      preview.replaceChildren(h('b', {}, 'Advisors will see: '),
        st === 'unknown' ? (c.elective ? 'Not in the data yet; assumed to need a year of General Biology.' : 'Not entered.')
          : st === 'none' ? 'No course prerequisites.' : M.describeRoutes(c.prereqs.filter(r => r.length), titleOf) || '(add a course)',
        st === 'some' || st === 'unknown' ? `. ${gradeLabel(c.prereq_min_grade || defaultGrade())} in each` +
          (Object.keys(c.prereq_min_grades || {}).length ? ` (${Object.entries(c.prereq_min_grades).map(([p, g]) => `${gradeLabel(g)} in ${p}`).join('; ')})` : '') + '.' : '');
    };
    const drawPre = () => {
      const st = c.prereqs === undefined ? 'unknown' : (c.prereqs.length ? 'some' : 'none');
      const radio = (val, label) => {
        const r = h('input', { type: 'radio', name: 'preState', value: val, checked: st === val });
        r.addEventListener('change', () => {
          if (val === 'unknown') delete c.prereqs;
          else if (val === 'none') c.prereqs = [];
          else c.prereqs = c.prereqs && c.prereqs.length ? c.prereqs : [[]];
          touched(); drawPre();
        });
        return h('label', {}, r, ' ', label);
      };
      preBox.replaceChildren(...[
        h('div', { class: 'radio-row' }, radio('unknown', 'Not entered yet'), radio('none', 'No course prerequisites'), radio('some', 'Requires courses')),
        st === 'some' ? routesEditor(c.prereqs, r => { c.prereqs = r; touched(); drawPreview(); }) : null,
        preview].filter(Boolean));
      drawPreview();
    };
    drawPre();

    // Minimum grade in prerequisites, with exceptions for single prerequisites
    const minSel = h('select', { 'aria-label': 'Minimum grade in prerequisites' },
      h('option', { value: '', selected: !c.prereq_min_grade }, `Program default (${gradeLabel(defaultGrade())})`),
      GRADES.map(g => h('option', { value: g, selected: c.prereq_min_grade === g }, gradeLabel(g))));
    minSel.addEventListener('change', () => { if (minSel.value) c.prereq_min_grade = minSel.value; else delete c.prereq_min_grade; touched(); drawPreview(); });
    const exBox = h('div');
    const drawEx = () => {
      const rows = Object.entries(c.prereq_min_grades || {}).map(([p, g]) => {
        const sel = h('select', { 'aria-label': `Grade needed in ${p}` }, GRADES.map(x => h('option', { value: x, selected: g === x }, gradeLabel(x))));
        sel.addEventListener('change', () => { c.prereq_min_grades[p] = sel.value; touched(); drawPreview(); });
        return h('div', { class: 'ex-row' }, chip(p, null), h('span', {}, 'needs'), sel,
          h('button', { type: 'button', 'aria-label': `Remove the rule for ${p}`, onclick: () => {
            delete c.prereq_min_grades[p]; if (!Object.keys(c.prereq_min_grades).length) delete c.prereq_min_grades;
            touched(); drawEx(); drawPreview();
          } }, '×'));
      });
      exBox.replaceChildren(...rows, h('div', { class: 'route' }, codeInput('a different grade for one prerequisite…', code => {
        c.prereq_min_grades = c.prereq_min_grades || {}; c.prereq_min_grades[code] = 'B'; touched(); drawEx(); drawPreview();
      })));
    };
    drawEx();

    // Corequisites
    const coBox = h('div');
    const drawCo = () => {
      const cb = h('input', { type: 'checkbox', checked: c.coreqs !== undefined });
      cb.addEventListener('change', () => { if (cb.checked) c.coreqs = c.coreqs || [[]]; else delete c.coreqs; touched(); drawCo(); });
      coBox.replaceChildren(...[h('label', {}, cb, ' Has a corequisite (may be taken in the same semester)'),
        c.coreqs !== undefined ? routesEditor(c.coreqs, r => { c.coreqs = r; touched(); }) : null].filter(Boolean));
    };
    drawCo();

    // Interest tags (approved electives only)
    const tagRows = (S.interests.interests || []).map(it => {
      const cur = (it.key || []).includes(code) ? 'key' : (it.related || []).includes(code) ? 'related' : '';
      const sel = h('select', { class: cur, 'aria-label': `${it.name} tag` },
        h('option', { value: '', selected: cur === '' }, '—'), h('option', { value: 'related', selected: cur === 'related' }, 'related'), h('option', { value: 'key', selected: cur === 'key' }, 'key'));
      sel.addEventListener('change', () => {
        it.key = (it.key || []).filter(x => x !== code); it.related = (it.related || []).filter(x => x !== code);
        if (sel.value) it[sel.value].push(code);
        sel.className = sel.value; touched();
      });
      return h('div', { class: 'tag-row' }, h('span', {}, it.name), sel);
    });

    // Courses that list this one
    const usedBy = Object.entries(S.rules.courses).filter(([k, v]) => k !== code &&
      [...(v.prereqs || []), ...(v.coreqs || [])].some(r => r.includes(code))).map(([k]) => k).sort();

    const delArea = h('span');
    const drawDel = (confirming) => {
      const refs = usedBy.length;
      delArea.replaceChildren(confirming
        ? h('span', {}, `Delete ${code}?${refs ? ` ${refs} course${refs > 1 ? 's' : ''} still list it as a prerequisite.` : ''} `,
            h('button', { type: 'button', class: 'danger', onclick: () => {
              delete S.rules.courses[code];
              for (const it of S.interests.interests) { it.key = it.key.filter(x => x !== code); it.related = it.related.filter(x => x !== code); }
              S.course = null; buildDatalist(); touched(); renderCourses();
            } }, 'Yes, delete'), ' ', h('button', { type: 'button', onclick: () => drawDel(false) }, 'Cancel'))
        : h('button', { type: 'button', class: 'danger', onclick: () => drawDel(true) }, 'Delete course…'));
    };
    drawDel(false);

    panel.replaceChildren(h('div', { class: 'panel' },
      h('h2', {}, h('code', {}, code), ' ', c.title || ''),
      h('div', { class: 'hint' }, courseBadges(code).map(([k, t]) => h('span', { class: `badge ${k}` }, t)), coreCodes().has(code) ? ' Core requirement course' : ''),
      h('div', { class: 'fields' }, textField('Title', c, 'title'), h('div', { class: 'field' }, h('label', {}, 'Credits', cr)), textField('Offered', c, 'offered', { placeholder: 'e.g. odd years only' })),
      h('div', { class: 'checks' }, check('Approved elective', c, 'elective'), check('Lab', c, 'lab'), check('Counts as research/experiential lab', c, 'experiential_lab'), check('Out-of-classroom credit', c, 'out_of_classroom')),
      h('h3', {}, 'Prerequisites'),
      h('p', { class: 'hint' }, 'Each route is a set of courses that are all required. Add more routes when there are alternatives ("this OR that").'),
      preBox,
      h('div', { class: 'fields grade-fields' },
        h('div', { class: 'field' }, h('label', {}, 'Minimum grade in prerequisites', minSel)),
        h('div', { class: 'field' }, h('span', { class: 'lab' }, 'Exceptions for one prerequisite'), exBox)),
      h('h3', {}, 'Corequisites'),
      coBox,
      h('div', { class: 'fields' },
        textField('Note for advisors', c, 'prereq_note', { placeholder: 'e.g. Seniors only, or permission of instructor' }),
        textField('Source', c, 'prereq_source', { placeholder: 'Where the prerequisites came from' })),
      h('h3', {}, 'Checking'),
      h('div', { class: 'checks' }, check('Marked for checking', c, 'verify')),
      textField('What to check', c, '_verify_note', { multiline: true }),
      h('h3', {}, 'Interests'),
      c.elective ? h('div', { class: 'tags' }, tagRows) : h('p', { class: 'hint' }, 'Only approved electives can be tagged with interests.'),
      h('h3', {}, `Listed as a prerequisite by (${usedBy.length})`),
      usedBy.length ? h('div', { class: 'used-by' }, usedBy.map((k, i) => [i ? ', ' : '', h('a', { href: '#', onclick: e => { e.preventDefault(); S.course = k; renderCourseList(); renderCoursePanel(); } }, k)])) : h('p', { class: 'hint' }, 'None'),
      h('div', { class: 'row-actions' }, delArea)));
  }

  // ===================== Interests =====================
  function interestBadges(it) {
    const was = (S.base.interests.interests || []).find(x => x.id === it.id);
    return !was ? [['new', 'new']] : !same(was, it) ? [['changed', 'changed']] : [];
  }
  function renderInterests() {
    const search = h('input', { type: 'search', placeholder: 'Search interests', value: S.iq, 'aria-label': 'Search interests' });
    search.addEventListener('input', () => { S.iq = search.value; renderInterestList(); });
    const newName = h('input', { type: 'text', placeholder: 'Name, e.g. Pre-optometry', 'aria-label': 'New interest name' });
    const newKind = h('select', { 'aria-label': 'Kind' }, h('option', { value: 'career' }, 'Career goal'), h('option', { value: 'subject' }, 'Subject interest'));
    const addBox = h('details', {}, h('summary', { class: 'small' }, '+ Add an interest'),
      h('div', { class: 'field' }, newName), h('div', { class: 'field' }, newKind),
      h('button', { type: 'button', onclick: () => {
        const name = newName.value.trim(); if (!name) return;
        let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'interest';
        while (S.interests.interests.some(x => x.id === id)) id += '-2';
        S.interests.interests.push({ id, name, kind: newKind.value, description: '', key: [], related: [], core_choices: [], outside_major: [], notes: [], sources: [] });
        S.interest = id; touched(); renderInterests();
      } }, 'Add'));
    main.replaceChildren(h('div', { class: 'split' },
      h('aside', { class: 'sidebar' }, h('div', { class: 'tools' }, search, addBox), h('div', { class: 'list', id: 'interestList' })),
      h('section', { id: 'interestPanel' })));
    renderInterestList();
    renderInterestPanel();
  }
  function renderInterestList() {
    const list = $('interestList'); if (!list) return;
    const q = S.iq.trim().toLowerCase();
    const items = S.interests.interests.filter(it => !q || it.name.toLowerCase().includes(q));
    const group = (kind, label) => {
      const its = items.filter(i => i.kind === kind);
      return its.length ? [h('div', { class: 'list-head' }, label), its.map(it => h('button', { type: 'button', class: 'item' + (it.id === S.interest ? ' sel' : ''), onclick: () => { S.interest = it.id; renderInterestList(); renderInterestPanel(); } },
        it.name, interestBadges(it).map(([k, t]) => h('span', { class: `badge ${k}` }, t)),
        h('span', { class: 't' }, `${it.key.length} key · ${it.related.length} related`)))] : [];
    };
    list.replaceChildren(...group('career', 'Career goals').flat(), ...group('subject', 'Subject interests').flat());
  }
  function renderInterestPanel() {
    const panel = $('interestPanel'); if (!panel) return;
    const it = S.interests.interests.find(x => x.id === S.interest);
    if (!it) { panel.replaceChildren(h('div', { class: 'panel' }, h('p', { class: 'hint' }, 'Pick an interest on the left.'))); return; }
    const kind = h('select', {}, h('option', { value: 'career', selected: it.kind === 'career' }, 'Career goal'), h('option', { value: 'subject', selected: it.kind === 'subject' }, 'Subject interest'));
    kind.addEventListener('change', () => { it.kind = kind.value; touched(); });
    // A course can be key or related, not both: adding it to one removes it from the other
    const lists = h('div');
    const drawLists = () => lists.replaceChildren(
      h('div', { class: 'field' }, h('span', { class: 'lab' }, 'Key electives (strongly suggested)'),
        listEditor(it.key, () => { it.related = it.related.filter(c => !it.key.includes(c)); touched(); drawLists(); })),
      h('div', { class: 'field' }, h('span', { class: 'lab' }, 'Related electives (worth a look)'),
        listEditor(it.related, () => { it.key = it.key.filter(c => !it.related.includes(c)); touched(); drawLists(); })));
    drawLists();

    const obBody = h('tbody');
    const drawOb = () => {
      obBody.replaceChildren(...it.outside_major.map((o, i) => {
        const inp = (k, ph) => { const x = h('input', { type: 'text', value: o[k] || '', placeholder: ph }); x.addEventListener('change', () => { o[k] = x.value.trim() || (k === 'code' ? null : ''); touched(); }); return x; };
        const ver = h('input', { type: 'checkbox', checked: !!o.verify, 'aria-label': 'Course number needs checking' });
        ver.addEventListener('change', () => { if (ver.checked) o.verify = true; else delete o.verify; touched(); });
        return h('tr', {}, h('td', {}, inp('code', 'number, if known')), h('td', {}, inp('title', 'Title')), h('td', {}, inp('why', 'Why it matters')), h('td', {}, ver),
          h('td', {}, h('button', { type: 'button', 'aria-label': 'Remove', onclick: () => { it.outside_major.splice(i, 1); touched(); drawOb(); } }, '×')));
      }));
    };
    drawOb();

    const delArea = h('span');
    const drawDel = (confirming) => delArea.replaceChildren(confirming
      ? h('span', {}, `Delete "${it.name}"? `, h('button', { type: 'button', class: 'danger', onclick: () => { S.interests.interests = S.interests.interests.filter(x => x !== it); S.interest = null; touched(); renderInterests(); } }, 'Yes, delete'), ' ', h('button', { type: 'button', onclick: () => drawDel(false) }, 'Cancel'))
      : h('button', { type: 'button', class: 'danger', onclick: () => drawDel(true) }, 'Delete interest…'));
    drawDel(false);

    panel.replaceChildren(h('div', { class: 'panel' },
      h('h2', {}, it.name), h('div', { class: 'hint' }, `id: ${it.id}`),
      h('div', { class: 'fields' }, textField('Name', it, 'name'), h('div', { class: 'field' }, h('label', {}, 'Kind', kind))),
      textField('Description', it, 'description', { multiline: true }),
      h('h3', {}, 'Electives'), lists,
      h('h3', {}, 'Core-course choices'), linesField('One per line', it, 'core_choices', 'e.g. "Take Organic Chemistry II; don\'t use the substitution"'),
      h('h3', {}, 'Courses outside the major'),
      h('table', { class: 'ob-table' }, h('thead', {}, h('tr', {}, ['Course', 'Title', 'Why', 'Check', ''].map(t => h('th', {}, t)))), obBody),
      h('button', { type: 'button', class: 'add-route', onclick: () => { it.outside_major.push({ code: null, title: '', why: '' }); touched(); drawOb(); } }, '+ Add a course outside the major'),
      h('h3', {}, 'Notes and sources'),
      linesField('Notes (one per line)', it, 'notes'),
      linesField('Sources (one link per line)', it, 'sources'),
      h('div', { class: 'row-actions' }, delArea)));
  }

  // ===================== Requirements =====================
  function renderRequirements() {
    const R = S.rules, E = R.elective_requirements, G = R.grade_policy;
    const cards = [];

    cards.push(h('div', { class: 'panel' }, h('h3', {}, 'Elective rules'),
      h('div', { class: 'fields' },
        numField('Total elective credits', E, 'min_total_credits'),
        numField('Credits at 300-400 level', E, 'min_credits_300_400'),
        numField('Most 200-level courses that count', E, 'max_200_level_courses'),
        numField('Most 200-level credits that count', E, 'max_200_level_credits'),
        numField('Lab courses required', E.labs, 'required'),
        numField('Most labs from research/experiential', E.labs, 'max_satisfied_by_experiential'),
        numField('Most out-of-classroom credits', E.out_of_classroom, 'max_credits'),
        numField('Most internship/externship credits', E.out_of_classroom, 'internship_or_externship_max_credits'),
        numField('Credits per distribution course', E.distribution, 'min_credits_per_course')),
      h('h3', {}, 'Distribution groups'),
      h('p', { class: 'hint' }, 'Students need one course (with at least the credits per course set above) from each group. Subjects are school:subject codes, comma separated.'),
      Object.entries(E.distribution.groups).map(([name, g]) => {
        const subj = h('input', { type: 'text', value: g.subjects.join(', ') });
        subj.addEventListener('change', () => { g.subjects = subj.value.split(',').map(s => s.trim()).filter(Boolean); touched(); });
        const extra = g.extra_courses || [];          // don't add an empty list just by looking
        return h('div', { class: 'req-card' }, h('h4', {}, name),
          h('div', { class: 'field' }, h('label', {}, 'Subjects', subj)),
          h('div', { class: 'field' }, h('span', { class: 'lab' }, 'Also counts'), listEditor(extra, () => { if (extra.length) g.extra_courses = extra; else delete g.extra_courses; touched(); })));
      })));

    const grade = h('select', {}, ['A', 'B+', 'B', 'C+', 'C', 'D'].map(x => h('option', { value: x, selected: R.entry_requirements.min_grade === x }, x)));
    grade.addEventListener('change', () => { R.entry_requirements.min_grade = grade.value; touched(); });
    const rep = h('select', {}, [['all_attempts', 'Every attempt counts'], ['best', 'Only the best attempt counts']].map(([v, t]) => h('option', { value: v, selected: G.repeats_in_gpa.value === v }, t)));
    rep.addEventListener('change', () => { G.repeats_in_gpa.value = rep.value; touched(); });
    const pdef = h('select', {}, GRADES.map(g => h('option', { value: g, selected: defaultGrade() === g }, gradeLabel(g))));
    pdef.addEventListener('change', () => { G.prereq_min_grade_default = pdef.value; touched(); });
    cards.push(h('div', { class: 'panel' }, h('h3', {}, 'Grades'),
      h('div', { class: 'fields' },
        h('div', { class: 'field' }, h('label', {}, 'Minimum grade in prerequisites (unless a course says otherwise)', pdef)),
        numField('Most D grades in the major', G, 'max_D_grades_in_major'),
        numField('Minimum BioSci GPA', G.biosci_gpa, 'min'),
        h('div', { class: 'field' }, h('label', {}, 'Gen Bio grade needed to enter the major (or better)', grade)),
        h('div', { class: 'field' }, h('label', {}, 'Retaken courses in the BioSci GPA', rep)))));

    cards.push(h('div', { class: 'panel' }, h('h3', {}, 'Core requirements'),
      h('p', { class: 'hint' }, 'Each requirement can be met by any one of its routes; a route is a set of courses that are all needed.'),
      R.core_requirements.map(req => h('div', { class: 'req-card' }, h('h4', {}, `${req.id.replace('_', ' + ')} ${req.name}`),
        req.slots.map(slot => h('div', { class: 'slot' }, h('div', { class: 'slot-name' }, slot.name),
          routesEditor(slot.options, r => { slot.options = r; touched(); }, { addLabel: '+ Add another way to meet this (OR)' })))))));

    const sets = Object.keys(R.conflict_sets).filter(k => !k.startsWith('_'));
    const newSet = h('input', { type: 'text', placeholder: 'New overlap set name' });
    cards.push(h('div', { class: 'panel' }, h('h3', {}, 'Overlapping courses (credit for only one)'),
      h('p', { class: 'hint' }, 'Courses in the same set count only once. A route with two courses means the pair counts together (e.g. a lecture and its lab).'),
      sets.map(name => h('div', { class: 'req-card' }, h('h4', {}, name, ' ', h('button', { type: 'button', class: 'danger small', onclick: () => { delete R.conflict_sets[name]; touched(); renderRequirements(); } }, 'Remove set')),
        routesEditor(R.conflict_sets[name], r => { R.conflict_sets[name] = r; touched(); }, { addLabel: '+ Add an overlapping course' }))),
      h('div', { class: 'row-actions' }, newSet, h('button', { type: 'button', onclick: () => { const n = newSet.value.trim(); if (!n || R.conflict_sets[n]) return; R.conflict_sets[n] = [[]]; touched(); renderRequirements(); } }, 'Add set'))));

    const raw = h('textarea', { value: serialize(R), spellcheck: 'false', style: null });
    raw.rows = 24;
    const rawMsg = h('div');
    cards.push(h('div', { class: 'panel' }, h('details', {}, h('summary', {}, 'Advanced: edit the whole rules file as JSON'),
      h('p', { class: 'hint' }, 'For anything the forms above don\'t cover. Applying replaces the rules in this editor; nothing is saved until you use the Save tab.'),
      raw, h('div', { class: 'row-actions' },
        h('button', { type: 'button', onclick: () => {
          let parsed; try { parsed = JSON.parse(raw.value); } catch (e) { rawMsg.replaceChildren(h('div', { class: 'err-box' }, 'Not valid JSON: ' + e.message)); return; }
          const v = M.validate(parsed, S.interests);
          S.rules = parsed; buildDatalist(); touched();
          rawMsg.replaceChildren(h('div', { class: v.errors.length ? 'err-box' : 'ok-box' }, v.errors.length ? `Applied, with ${v.errors.length} error(s) to fix before saving (see the Save tab).` : 'Applied.'));
        } }, 'Apply'),
        h('button', { type: 'button', onclick: () => { raw.value = serialize(S.rules); rawMsg.replaceChildren(); } }, 'Reset to current')), rawMsg)));

    main.replaceChildren(h('div', { class: 'req-wrap' }, cards));
  }

  // ===================== Save =====================
  function b64(str) {
    const bytes = new TextEncoder().encode(str); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function unb64(s) {
    const bin = atob(s.replace(/\s/g, ''));
    return new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
  }
  function download(name, obj) {
    const a = h('a', { href: URL.createObjectURL(new Blob([serialize(obj)], { type: 'application/json' })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function commitToGitHub(statusEl) {
    const { owner, repo, branch } = S.gh;
    const ch = changes();
    const files = [];
    if (!same(S.base.rules, S.rules)) files.push({ path: RULES_FILE, kind: 'rules' });
    if (!same(S.base.interests, S.interests)) files.push({ path: INTERESTS_FILE, kind: 'interests' });
    const api = (p, opts = {}) => fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${p}`, {
      ...opts, cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${S.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const say = t => statusEl.replaceChildren(h('p', { class: 'hint' }, t));
    // Check every file first, so nothing is written if any of them changed on GitHub
    for (const f of files) {
      say(`Checking ${f.path} on GitHub…`);
      const r = await api(`${f.path}?ref=${encodeURIComponent(branch)}`);
      if (r.status === 401 || r.status === 403) throw new Error('GitHub refused the token. It needs "Contents: Read and write" on this repository.');
      if (r.status === 404) throw new Error(`${f.path} wasn't found in ${owner}/${repo} on branch ${branch}, or the token can't see that repository.`);
      if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${f.path}.`);
      const j = await r.json();
      let remote; try { remote = JSON.parse(unb64(j.content)); } catch (e) { throw new Error(`${f.path} on GitHub isn't readable JSON.`); }
      const base = f.kind === 'rules' ? S.base.rules : S.base.interests;
      if (!same(remote, base)) throw new Error(`${f.path} changed on GitHub after this editor loaded it (another save, or the website hasn't caught up with your last save yet). Nothing was saved. Download your version to keep it, wait a minute, then reload the editor.`);
      f.sha = j.sha;
    }
    const done = [];
    for (const f of files) {
      say(`Saving ${f.path}…`);
      const obj = f.kind === 'rules' ? S.rules : S.interests;
      const r = await api(f.path, { method: 'PUT', body: JSON.stringify({ message: M.commitMessage(ch, f.kind), content: b64(serialize(obj)), sha: f.sha, branch }) });
      if (!r.ok) {
        const t = await r.json().catch(() => ({}));
        throw new Error(`Saving ${f.path} failed (${r.status}${t.message ? ': ' + t.message : ''}).${done.length ? ` ${done.map(d => d.path).join(' and ')} was saved.` : ''}`);
      }
      const j = await r.json();
      done.push({ path: f.path, url: j.commit && j.commit.html_url });
      if (f.kind === 'rules') S.base.rules = clone(S.rules); else S.base.interests = clone(S.interests);
    }
    return done;
  }

  function renderSave() {
    const v = M.validate(S.rules, S.interests);
    const ch = changes();
    const rulesChanged = !same(S.base.rules, S.rules), intChanged = !same(S.base.interests, S.interests);
    const status = h('div');
    if (S.saveResult) status.append(S.saveResult);

    const token = h('input', { type: 'password', value: S.token, autocomplete: 'off', placeholder: 'GitHub token (github_pat_…)', 'aria-label': 'GitHub token' });
    const commitBtn = h('button', { type: 'button', class: 'primary', disabled: !ch.length || v.errors.length > 0 || !S.token },
      v.errors.length ? 'Fix the errors to save' : ch.length ? `Save ${ch.length} change${ch.length > 1 ? 's' : ''} to GitHub` : 'No changes to save');
    token.addEventListener('input', () => { S.token = token.value.trim(); commitBtn.disabled = !ch.length || v.errors.length > 0 || !S.token; });
    commitBtn.addEventListener('click', async () => {
      commitBtn.disabled = true;
      try {
        const done = await commitToGitHub(status);
        touched(); clearTimeout(draftTimer); saveDraft();   // nothing unsaved now: drop the draft right away
        S.saveResult = h('div', { class: 'ok-box' }, 'Saved to GitHub: ', done.map((d, i) => [i ? ', ' : '', d.url ? h('a', { href: d.url, target: '_blank', rel: 'noopener' }, d.path) : d.path]),
          '. The website picks up the change within a couple of minutes.');
        renderSave();
      } catch (e) {
        status.replaceChildren(h('div', { class: 'err-box' }, e.message));
        commitBtn.disabled = false;
      }
    });
    const repoField = (label, key) => { const x = h('input', { type: 'text', value: S.gh[key] }); x.addEventListener('change', () => { S.gh[key] = x.value.trim(); }); return h('div', { class: 'field' }, h('label', {}, label, x)); };

    const discardArea = h('span');
    const drawDiscard = (confirming) => discardArea.replaceChildren(confirming
      ? h('span', {}, 'Throw away every change in this editor? ', h('button', { type: 'button', class: 'danger', onclick: () => { S.rules = clone(S.base.rules); S.interests = clone(S.base.interests); S.saveResult = null; buildDatalist(); saveDraft(); render(); } }, 'Yes, discard'), ' ', h('button', { type: 'button', onclick: () => drawDiscard(false) }, 'Cancel'))
      : h('button', { type: 'button', class: 'danger', disabled: !ch.length, onclick: () => drawDiscard(true) }, 'Discard all changes…'));
    drawDiscard(false);

    main.replaceChildren(h('div', { class: 'panel' },
      h('h2', {}, 'Save'),
      h('h3', {}, 'Check'),
      v.errors.length ? [h('p', {}, `${v.errors.length} error${v.errors.length > 1 ? 's' : ''} must be fixed before saving:`), h('ul', { class: 'msgs err' }, v.errors.map(e => h('li', {}, e)))]
        : h('div', { class: 'ok-box' }, 'No errors.'),
      v.warnings.length ? h('details', {}, h('summary', { class: 'small' }, `${v.warnings.length} note${v.warnings.length > 1 ? 's' : ''} (don't block saving)`), h('ul', { class: 'msgs warn' }, v.warnings.map(w => h('li', {}, w)))) : null,
      h('h3', {}, 'Changes'),
      ch.length ? h('table', { class: 'changes' }, h('tbody', {}, ch.map(c => h('tr', {}, h('td', { class: 'muted' }, c.file), h('td', {}, h('strong', {}, c.what)), h('td', {}, c.detail)))))
        : h('p', { class: 'hint' }, 'No changes yet.'),
      h('h3', {}, 'Save to GitHub'),
      h('p', { class: 'hint' }, 'Commits the changed files straight to the repository. The website updates a minute or two later.'),
      h('div', { class: 'fields' }, h('div', { class: 'field' }, h('label', {}, 'Token', token))),
      h('details', { class: 'gh' }, h('summary', { class: 'small' }, 'How to get a token, and where it goes'),
        h('ol', { class: 'small' },
          h('li', {}, 'On GitHub: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.'),
          h('li', {}, 'Repository access: Only select repositories → this repository.'),
          h('li', {}, 'Permissions: Contents → Read and write. Nothing else.'),
          h('li', {}, 'Paste it here. It stays in this tab\'s memory only; it is never saved, and closing the tab forgets it.')),
        h('div', { class: 'fields' }, repoField('Owner', 'owner'), repoField('Repository', 'repo'), repoField('Branch', 'branch'))),
      h('div', { class: 'row-actions' }, commitBtn), status,
      h('h3', {}, 'Or download the files'),
      h('p', { class: 'hint' }, 'Then upload them on GitHub (Add file → Upload files) to replace the old ones.'),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', disabled: !rulesChanged, onclick: () => download(RULES_FILE, S.rules) }, `Download ${RULES_FILE}`),
        h('button', { type: 'button', disabled: !intChanged, onclick: () => download(INTERESTS_FILE, S.interests) }, `Download ${INTERESTS_FILE}`)),
      h('div', { class: 'row-actions' }, discardArea)));
  }

  // Keep the draft if the tab is closed or reloaded right after an edit
  window.addEventListener('pagehide', () => { if (S.base) { clearTimeout(draftTimer); saveDraft(); } });

  load();
})();
