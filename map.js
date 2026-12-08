// Prerequisite map. Three modes:
//  - Overview: every core course and approved elective. Without a student, in columns by
//    length of prerequisite chain. With a student, columns are relative to them (In progress,
//    Open now, then semesters away); "Open now" is collapsed into one row per subject group.
//    Lines appear for the selected course only.
//  - Their plan: the semester plan from the Audit tab, as columns, with every prerequisite line.
//  - Path to a course: the shortest route to one course, from where the student is (or from
//    the start, with no student).
(function () {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const NODE_W = 210, NODE_H = 34, GAP_Y = 8, COL_GAP = 28, GROUP_GAP = 84, MAX_PER_COL = 20, PAD = 20, HEAD = 40;
  const COLLAPSE_OVER = 3;          // "Open now": subject groups with more courses than this start collapsed

  const state = { rules: null, audit: null, terms: null, plan: null, goalNames: [], mode: 'overview', pathTarget: null,
    focus: null, groups: null, showDone: false, showUnneeded: false, expanded: new Set() };
  const $ = id => document.getElementById(id);

  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
    kids.forEach(k => k != null && el.append(k instanceof Node ? k : document.createTextNode(String(k))));
    return el;
  }
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === 'class') el.className = v; else el.setAttribute(k, v); }
    kids.flat(Infinity).forEach(k => k != null && k !== false && el.append(k instanceof Node ? k : document.createTextNode(String(k))));
    return el;
  }

  // ---------- graph (from the rules only) ----------
  function groupOf(rules, code, coreCodes) {
    if (coreCodes.has(code)) return 'Core';
    const subj = code.split(':').slice(0, 2).join(':');
    for (const [name, g] of Object.entries(rules.elective_requirements.distribution.groups)) {
      if (g.subjects.includes(subj) || (g.extra_courses || []).includes(code)) return name;
    }
    return 'Other electives';
  }

  function buildGraph(rules) {
    const coreCodes = new Set(rules.core_requirements.flatMap(r => r.slots.flatMap(s => s.options.flat())));
    const codes = Object.keys(rules.courses).filter(c => (coreCodes.has(c) || rules.courses[c].elective) && !rules.courses[c].legacy);
    const inGraph = new Set(codes);
    const nodes = new Map(codes.map(c => [c, { code: c, ...rules.courses[c], group: groupOf(rules, c, coreCodes), parents: [], children: [] }]));
    const edges = [];
    for (const n of nodes.values()) {
      let opts = n.prereqs, assumed = false;
      if (opts === undefined && n.elective && rules.default_elective_prereqs) { opts = rules.default_elective_prereqs.options; assumed = true; }
      n.assumed = assumed;
      n.options = opts || [];
      const all = new Set(n.options.flat());
      for (const p of all) {
        if (!inGraph.has(p)) continue;
        edges.push({ from: p, to: n.code, kind: n.options.every(o => o.includes(p)) ? 'req' : 'alt', assumed });
      }
      for (const p of new Set((n.coreqs || []).flat())) {
        if (inGraph.has(p) && !all.has(p)) edges.push({ from: p, to: n.code, kind: 'co' });
      }
    }
    for (const e of edges) { nodes.get(e.to).parents.push(e); nodes.get(e.from).children.push(e); }
    const depth = new Map(), visiting = new Set();
    const d = code => {
      if (depth.has(code)) return depth.get(code);
      if (visiting.has(code)) return 0;
      visiting.add(code);
      const ps = nodes.get(code).parents.filter(e => e.kind !== 'co');
      const cs = nodes.get(code).parents.filter(e => e.kind === 'co');
      const v = Math.max(ps.length ? 1 + Math.max(...ps.map(e => d(e.from))) : 0, cs.length ? Math.max(...cs.map(e => d(e.from))) : 0);
      visiting.delete(code); depth.set(code, v); return v;
    };
    for (const c of nodes.keys()) nodes.get(c).depth = d(c);
    return { nodes, edges };
  }

  // ---------- student info ----------
  function studentInfo(graph) {
    const a = state.audit, rules = state.rules, rec = a.record;
    const taken = c => rec[c] && (rec[c].status === 'done' || rec[c].status === 'in_progress');
    const status = new Map(), steps = new Map(), missing = new Map(), unneeded = new Map();
    for (const n of graph.nodes.values()) {
      const r = rec[n.code];
      status.set(n.code, r && r.status === 'done' ? 'done' : r && r.status === 'in_progress' ? 'in_progress' : null);
    }
    for (const req of a.core) for (const slot of req.slots) {
      if (slot.status === 'missing') continue;
      const used = new Set(slot.courses.map(c => c.code));
      const def = rules.core_requirements.find(r => r.id === req.id).slots.find(s => s.name === slot.name);
      for (const c of [...def.options.flat(), ...(def.possible_equivalents || [])]) {
        if (!used.has(c) && !taken(c)) unneeded.set(c, `Another route to "${slot.name}" is already done`);
      }
    }
    for (const [setName, options] of Object.entries(rules.conflict_sets)) {
      if (setName.startsWith('_')) continue;
      if (!options.some(o => o.some(taken))) continue;
      for (const c of options.flat()) if (!taken(c)) unneeded.set(c, `Overlaps with a course already taken (${setName}): no credit for both`);
    }
    const visiting = new Set();
    const s = code => {
      if (steps.has(code)) return steps.get(code);
      if (taken(code)) { steps.set(code, 0); return 0; }
      const n = graph.nodes.get(code);
      if (!n) return Infinity;
      if (visiting.has(code)) return Infinity;
      visiting.add(code);
      // A prerequisite passed with too low a grade needs a retake first (one semester)
      const pv = p => ['ok', 'tentative'].includes(AdvisingEngine.prereqState(rules, rec, code, p)) ? 0 : taken(p) ? 1 : s(p);
      let v = n.options.length ? Math.min(...n.options.map(o => 1 + Math.max(0, ...o.map(pv)))) : 1;
      if (n.coreqs && n.coreqs.length) v = Math.max(v, Math.min(...n.coreqs.map(o => Math.max(0, ...o.map(s)))));
      visiting.delete(code); steps.set(code, v);
      return v;
    };
    for (const c of graph.nodes.keys()) {
      s(c);
      if (!taken(c)) missing.set(c, AdvisingEngine.prereqsMet(rules, rec, c).missing.length);
    }
    return { status, steps, missing, unneeded };
  }

  // ---------- which plan the map is showing ----------
  function activePlan() {
    if (state.mode === 'plan') return state.plan;
    if (state.mode === 'path' && state.pathTarget) {
      const terms = state.audit ? state.terms : [];
      return AdvisingPlanner.plan(state.rules, terms, {
        targets: [{ code: state.pathTarget, reason: 'Goal' }], includeCore: false, fill: false, maxPerTerm: 99,
        start: state.audit ? AdvisingPlanner.startTerm(terms) : null,
      });
    }
    return null;
  }

  // ---------- columns ----------
  const groupOrder = () => ['Core', ...Object.keys(state.rules.elective_requirements.distribution.groups), 'Other electives'];
  const sortNodes = list => { const o = groupOrder(); return list.sort((x, y) => o.indexOf(x.group) - o.indexOf(y.group) || x.code.localeCompare(y.code)); };

  function overviewColumns(graph, info) {
    const visible = [...graph.nodes.values()].filter(n => {
      if (n.code === state.focus) return true;
      if (!state.groups.has(n.group)) return false;
      if (!info) return true;
      if (info.status.get(n.code) === 'done' && !state.showDone) return false;
      if (info.unneeded.has(n.code) && !state.showUnneeded) return false;
      return true;
    });
    const cols = new Map();
    const add = (key, label, sort, n) => { if (!cols.has(key)) cols.set(key, { key, label, sort, items: [] }); cols.get(key).items.push(n); };
    for (const n of visible) {
      if (!info) { add('d' + n.depth, n.depth === 0 ? 'No prerequisites' : `${n.depth} step${n.depth > 1 ? 's' : ''} in`, n.depth, n); continue; }
      const st = info.status.get(n.code), k = info.steps.get(n.code);
      if (st === 'done') add('done', 'Done', -2, n);
      else if (st === 'in_progress') add('ip', 'In progress', -1, n);
      else if (k === 1) add('s1', 'Open now', 1, n);
      else if (k === Infinity) add('out', 'Needs a course not on this map', 999, n);
      else add('s' + k, `${k - 1} semester${k > 2 ? 's' : ''} later`, k, n);
    }
    const out = [...cols.values()].sort((a, b) => a.sort - b.sort);
    for (const col of out) {
      sortNodes(col.items);
      col.count = col.items.length;
      if (col.key !== 's1') continue;
      // Collapse big subject groups into one row each
      const items = [];
      for (const g of groupOrder()) {
        const inG = col.items.filter(n => n.group === g);
        if (!inG.length) continue;
        const open = g === 'Core' || inG.length <= COLLAPSE_OVER || state.expanded.has(g) || inG.some(n => n.code === state.focus);
        if (open) items.push(...inG);
        else items.push({ summary: true, code: 'sum:' + g, group: g, count: inG.length });
      }
      col.items = items;
    }
    return out;
  }

  function planColumns(graph, info, p) {
    const planned = new Map();
    for (const s of p.semesters) for (const c of s.courses) if (graph.nodes.has(c.code)) planned.set(c.code, s);
    const cols = [];
    if (info) {
      // The taken courses the plan builds on
      const feeds = new Set();
      for (const s of p.semesters) for (const c of s.courses) [...c.route, ...c.coreq].forEach(x => feeds.add(x));
      const ip = [], done = [];
      for (const code of feeds) {
        if (!graph.nodes.has(code) || planned.has(code)) continue;
        const st = info.status.get(code);
        if (st === 'in_progress') ip.push(graph.nodes.get(code));
        else if (st === 'done' && state.showDone) done.push(graph.nodes.get(code));
      }
      if (done.length) cols.push({ key: 'done', label: 'Done', items: sortNodes(done), count: done.length });
      if (ip.length) cols.push({ key: 'ip', label: 'In progress', items: sortNodes(ip), count: ip.length });
    }
    for (const s of p.semesters) {
      const items = s.courses.filter(c => graph.nodes.has(c.code)).map(c => graph.nodes.get(c.code));
      if (items.length) cols.push({ key: 'p' + s.index, label: s.label, items: sortNodes(items), count: items.length, sem: s.index });
    }
    return { cols, planned };
  }

  function layout(cols) {
    const pos = new Map(), bands = [];
    let x = PAD, maxY = 0;
    cols.forEach((col, i) => {
      const start = x;
      for (let k = 0; k < col.items.length; k += MAX_PER_COL) {
        col.items.slice(k, k + MAX_PER_COL).forEach((n, j) => {
          const y = PAD + HEAD + j * (NODE_H + GAP_Y);
          pos.set(n.code, { x, y }); maxY = Math.max(maxY, y + NODE_H);
        });
        x += NODE_W + COL_GAP;
      }
      x -= COL_GAP;
      bands.push({ x: start - 14, w: x - start + 28, label: col.label, count: col.count, shade: i % 2 === 0 });
      x += GROUP_GAP;
    });
    return { pos, bands, width: Math.max(x - GROUP_GAP + PAD + 14, 400), height: Math.max(maxY + PAD, 160) };
  }

  // ---------- render ----------
  let graph = null;

  function render() {
    if (!state.rules) return;
    graph = graph || buildGraph(state.rules);
    if (!state.groups) state.groups = new Set([...graph.nodes.values()].map(n => n.group));
    if (state.mode === 'plan' && !(state.plan && state.audit)) state.mode = 'overview';
    if (state.mode === 'path' && !state.pathTarget) state.mode = 'overview';
    const info = state.audit ? studentInfo(graph) : null;
    const p = activePlan();
    let cols, planned = null;
    if (p) ({ cols, planned } = planColumns(graph, info, p)); else cols = overviewColumns(graph, info);
    renderControls(info, p);
    const { pos, bands, width, height } = layout(cols);
    const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'pmap', role: 'img', 'aria-label': 'Prerequisite map' });
    for (const b of bands) {
      if (b.shade) root.append(svg('rect', { x: b.x, y: PAD - 6, width: b.w, height: height - PAD, rx: 10, class: 'band' }));
      root.append(svg('text', { x: b.x + 14, y: PAD + 14, class: 'col-head' }, `${b.label}  ·  ${b.count}`));
    }
    if (!cols.length) root.append(svg('text', { x: PAD, y: PAD + 40, class: 'col-head' }, p ? 'Nothing to plan: done or in progress already.' : 'No courses to show.'));
    root.addEventListener('click', e => { if (e.target === root || e.target.classList.contains('band')) setFocus(null); });

    const related = state.focus && graph.nodes.has(state.focus) ? relatedSet(state.focus) : null;
    const edgeLayer = svg('g', {});
    for (const e of graph.edges) {
      const a = pos.get(e.from), b = pos.get(e.to);
      if (!a || !b) continue;
      const focused = related && related.edges.has(e);
      if (!p && !focused) continue;                   // overview: lines for the selected course only
      if (p && planned && planned.has(e.to)) {       // plan: only the routes the plan actually uses
        const pc = planned.get(e.to).courses.find(c => c.code === e.to);
        if (pc && ![...pc.route, ...pc.coreq].includes(e.from)) continue;
      }
      const y1 = a.y + NODE_H / 2, y2 = b.y + NODE_H / 2;
      let d;
      if (b.x > a.x) { const x1 = a.x + NODE_W, x2 = b.x; d = `M${x1},${y1} C${x1 + 40},${y1} ${x2 - 40},${y2} ${x2},${y2}`; }
      else { const xr = a.x + NODE_W; d = `M${xr},${y1} C${xr + 40},${y1} ${xr + 40},${y2} ${b.x + NODE_W},${y2}`; }
      const cls = ['edge', e.kind, e.assumed ? 'assumed' : '', related ? (focused ? 'hl' : 'dim') : ''].join(' ');
      edgeLayer.append(svg('path', { d, class: cls }));
    }
    root.append(edgeLayer);

    for (const col of cols) for (const n of col.items) {
      const pt = pos.get(n.code); if (!pt) continue;
      if (n.summary) {
        const g = svg('g', { class: 'node summary', transform: `translate(${pt.x},${pt.y})`, tabindex: 0, role: 'button', 'aria-label': `Show ${n.count} ${n.group} courses` },
          svg('rect', { width: NODE_W, height: NODE_H, rx: 6 }),
          svg('text', { x: 8, y: 14, class: 'code' }, n.group.replace(/ \(.*\)/, '')),
          svg('text', { x: 8, y: 27, class: 'ttl' }, `${n.count} open now · click to show`));
        const open = () => { state.expanded.add(n.group); render(); };
        g.addEventListener('click', ev => { ev.stopPropagation(); open(); });
        g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
        root.append(g);
        continue;
      }
      let st = null;
      if (p) {
        const ps = planned.get(n.code);
        st = ps ? (ps.index === 1 && info ? 'open' : 'later') : info ? info.status.get(n.code) : null;
      } else if (info) {
        st = info.status.get(n.code) || (info.steps.get(n.code) === 1 ? 'open' : 'later');
        if (info.unneeded.has(n.code)) st = 'unneeded';
      }
      const cls = ['node', st ? 'st-' + st : '', n.group === 'Core' ? 'core' : '', state.mode === 'path' && n.code === state.pathTarget ? 'target' : '',
        related ? (n.code === state.focus ? 'sel' : related.nodes.has(n.code) ? 'hl' : 'dim') : ''].join(' ');
      const title = (n.title || '').length > 26 ? n.title.slice(0, 25) + '…' : (n.title || '');
      const kids = [
        svg('rect', { width: NODE_W, height: NODE_H, rx: 6 }),
        svg('text', { x: 8, y: 14, class: 'code' }, n.code + (n.lab ? '  LAB' : '') + (n.assumed ? '  ?' : '')),
        svg('text', { x: 8, y: 27, class: 'ttl' }, title),
      ];
      if (!p && st === 'later' && info.missing.get(n.code)) kids.push(svg('text', { x: NODE_W - 8, y: 14, class: 'need', 'text-anchor': 'end' }, `needs ${info.missing.get(n.code)}`));
      const g = svg('g', { class: cls, transform: `translate(${pt.x},${pt.y})`, tabindex: 0, role: 'button', 'aria-label': `${n.code} ${n.title || ''}` }, ...kids);
      g.addEventListener('click', ev => { ev.stopPropagation(); setFocus(n.code === state.focus ? null : n.code); });
      g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setFocus(n.code); } });
      root.append(g);
    }
    $('mapCanvas').replaceChildren(root);
    renderPanel(info, p, planned);
    if (state.focus && pos.get(state.focus)) {
      const pt = pos.get(state.focus), box = $('mapCanvas');
      if (pt.x < box.scrollLeft || pt.x > box.scrollLeft + box.clientWidth - NODE_W) box.scrollLeft = Math.max(0, pt.x - 80);
    }
  }

  function relatedSet(code) {
    const nodes = new Set([code]), edges = new Set();
    const walk = (c, dir) => {
      for (const e of (dir === 'up' ? graph.nodes.get(c).parents : graph.nodes.get(c).children)) {
        edges.add(e);
        const next = dir === 'up' ? e.from : e.to;
        if (!nodes.has(next)) { nodes.add(next); if (e.kind !== 'co' || dir === 'up') walk(next, dir); }
      }
    };
    walk(code, 'up'); walk(code, 'down');
    return { nodes, edges };
  }

  function setFocus(code) { state.focus = code; render(); }
  function setMode(mode, target) {
    state.mode = mode;
    if (target) state.pathTarget = target;
    state.focus = mode === 'path' ? state.pathTarget : null;
    render();
    const c = $('mapCanvas'); if (c) c.scrollLeft = 0;
  }

  function toggle(id, label, key) {
    const cb = h('input', { type: 'checkbox', id });
    cb.checked = state[key];
    cb.onchange = () => { state[key] = cb.checked; render(); };
    return h('label', { class: 'chip', for: id }, cb, ' ', label);
  }

  function renderControls(info, p) {
    const modeBtn = (mode, label, enabled) => {
      if (!enabled) return null;
      const b = h('button', { type: 'button', class: 'mode' + (state.mode === mode ? ' active' : ''), 'aria-pressed': String(state.mode === mode) }, label);
      b.onclick = () => setMode(mode);
      return b;
    };
    const modes = h('div', { class: 'modes', role: 'group', 'aria-label': 'Map view' },
      modeBtn('overview', 'Overview', true),
      modeBtn('plan', 'Their semester plan', !!(state.plan && state.audit)),
      modeBtn('path', state.pathTarget ? `Path to ${state.pathTarget}` : 'Path', !!state.pathTarget));

    const search = h('input', { type: 'search', id: 'mapSearch', list: 'mapCourses', placeholder: 'Find a course (e.g. 447:390 or Ecology)' });
    const list = h('datalist', { id: 'mapCourses' }, [...graph.nodes.values()].map(n => h('option', { value: `${n.code} ${n.title || ''}` })));
    search.onchange = () => {
      const q = search.value.trim().toLowerCase(); if (!q) return;
      const hit = [...graph.nodes.values()].find(n => `${n.code} ${n.title || ''}`.toLowerCase().includes(q));
      if (!hit) return;
      state.groups.add(hit.group);
      if (state.mode !== 'overview') state.mode = 'overview';
      setFocus(hit.code);
    };
    const unneededCount = info ? [...info.unneeded.keys()].filter(c => graph.nodes.has(c)).length : 0;
    const toggles = [
      info ? toggle('optDone', p ? 'Show done courses it builds on' : `Show done courses (${[...info.status.values()].filter(s => s === 'done').length})`, 'showDone') : null,
      info && !p && unneededCount ? toggle('optUnneeded', `Show routes they don't need (${unneededCount})`, 'showUnneeded') : null,
      !p && state.expanded.size ? (() => { const b = h('button', { type: 'button', class: 'chip' }, 'Collapse "Open now" groups'); b.onclick = () => { state.expanded.clear(); render(); }; return b; })() : null,
    ];
    const chips = !p ? [...new Set([...graph.nodes.values()].map(n => n.group))].sort((a, b) => groupOrder().indexOf(a) - groupOrder().indexOf(b)).map(gname => {
      const id = 'grp-' + gname.replace(/\W+/g, '');
      const cb = h('input', { type: 'checkbox', id });
      cb.checked = state.groups.has(gname);
      cb.onchange = () => { cb.checked ? state.groups.add(gname) : state.groups.delete(gname); render(); };
      return h('label', { class: 'chip', for: id }, cb, ' ', gname.replace(/ \(.*\)/, ''));
    }) : null;
    const legend = h('div', { class: 'map-legend' },
      h('span', {}, h('i', { class: 'ln req' }), 'required'),
      h('span', {}, h('i', { class: 'ln alt' }), 'one of several routes'),
      h('span', {}, h('i', { class: 'ln co' }), 'take before or with'),
      info ? [
        h('span', {}, h('i', { class: 'sw open' }), p ? 'planned first semester (open now)' : 'open now: prerequisites met'),
        h('span', {}, h('i', { class: 'sw later' }), p ? 'planned later' : 'needs other courses first'),
        h('span', {}, h('i', { class: 'sw ip' }), 'in progress'),
        h('span', {}, h('i', { class: 'sw done' }), 'done'),
      ] : null,
      h('span', { class: 'muted' }, '? = prereqs assumed'));
    let line;
    if (state.mode === 'plan') line = `The semester plan from the Audit tab${state.goalNames.length ? `, toward ${state.goalNames.join(', ')}` : ''}. Lines show the prerequisites each course needs.`;
    else if (state.mode === 'path') line = state.audit ? `The quickest route to ${state.pathTarget} from where this student is, ignoring how many courses fit in a semester.` : `The quickest route to ${state.pathTarget} for a student starting from scratch.`;
    else line = info ? 'Click a course to see its connections, or "Show the path to this course" in the side panel.' : 'Catalog view. Load a transcript or the demo student on the Audit tab to see the map from where that student is.';
    $('mapControls').replaceChildren(...[
      h('div', { class: 'map-row' }, modes, search, list, toggles),
      chips ? h('div', { class: 'map-row' }, chips) : null,
      legend,
      h('p', { class: 'muted small' }, line),
    ].filter(Boolean));
  }

  function describeOptions(opts, info, forCode) {
    const name = c => { const t = (state.rules.courses[c] || {}).title; return t ? `${c} ${t}` : c; };
    const mark = c => {
      if (!info) return '';
      const st = forCode ? AdvisingEngine.prereqState(state.rules, state.audit.record, forCode, c) : null;
      if (st === 'low') return ` (has ${state.audit.record[c].grade}; needs ${AdvisingEngine.minGradeFor(state.rules, forCode, c)} or better)`;
      const s2 = info.status.get(c); return s2 === 'done' ? ' ✓' : s2 === 'in_progress' ? ' (in progress)' : '';
    };
    const item = c => h('li', {}, name(c) + mark(c));
    const common = opts.length ? opts[0].filter(c => opts.every(o => o.includes(c))) : [];
    const rest = opts.map(o => o.filter(c => !common.includes(c))).filter(o => o.length);
    const out = [];
    if (common.length) out.push(h('div', { class: 'muted small' }, opts.length > 1 && rest.length ? 'All of:' : ''), h('ul', {}, common.map(item)));
    if (rest.length) {
      out.push(h('div', { class: 'muted small' }, common.length ? 'Plus one of:' : 'One of:'));
      out.push(h('ul', {}, rest.map(o => h('li', {}, o.map(c => name(c) + mark(c)).join(' + ')))));
    }
    return out;
  }

  // "C or better in each prerequisite (B or better in 01:447:390)"
  function gradeLine(code) {
    const c = state.rules.courses[code] || {}, g = AdvisingEngine.minGradeFor(state.rules, code, '__any__');
    const ex = Object.entries(c.prereq_min_grades || {}).map(([p, v]) => `${v === 'D' ? 'any passing grade' : v + ' or better'} in ${p}`);
    return `${g === 'D' ? 'Any passing grade' : g + ' or better'} in each prerequisite${ex.length ? ` (${ex.join('; ')})` : ''}.`;
  }

  function renderPanel(info, p, planned) {
    const panel = $('mapPanel');
    if (!state.focus || !graph.nodes.has(state.focus)) {
      panel.replaceChildren(h('p', { class: 'muted' }, 'Click a course to see what it needs and what it opens up.'));
      return;
    }
    const n = graph.nodes.get(state.focus);
    let badge = null;
    if (info) {
      const st = info.status.get(n.code), k = info.steps.get(n.code);
      const [cls, text] = info.unneeded.has(n.code) ? ['review', 'Not needed'] : st === 'done' ? ['done', 'Done'] : st === 'in_progress' ? ['in_progress', 'In progress']
        : k === 1 ? ['done', 'Open now'] : k === Infinity ? ['missing', 'Needs a course not on this map'] : ['missing', `${k - 1} semester${k > 2 ? 's' : ''} away at the earliest`];
      badge = [h('p', {}, h('span', { class: `pill ${cls}` }, text)), info.unneeded.has(n.code) ? h('p', { class: 'muted small' }, info.unneeded.get(n.code)) : null];
    }
    let planLine = null;
    if (p && planned && planned.has(n.code)) {
      const s = planned.get(n.code), c = s.courses.find(x => x.code === n.code);
      planLine = h('p', { class: 'small' }, h('strong', {}, `Planned: ${s.label}. `), c.reasons.join('; '));
    }
    const pathBtn = (state.mode !== 'path' || state.pathTarget !== n.code) && !(info && ['done', 'in_progress'].includes(info.status.get(n.code)))
      ? (() => { const b = h('button', { type: 'button', class: 'path-btn' }, 'Show the path to this course'); b.onclick = () => setMode('path', n.code); return b; })() : null;
    const unlocks = [...new Set(n.children.map(e => e.to))];
    panel.replaceChildren(...[
      h('div', { class: 'panel-head' }, h('code', {}, n.code), h('button', { type: 'button', id: 'panelClose', 'aria-label': 'Close' }, '×')),
      h('h4', {}, n.title || ''),
      h('div', { class: 'muted small' }, [n.cr != null ? `${n.cr} credits` : null, n.lab ? 'Lab' : null, n.group, n.offered].filter(Boolean).join(' · ')),
      badge, planLine, pathBtn,
      h('h5', {}, 'Needs'),
      n.options.length ? describeOptions(n.options, info, n.code) : h('p', {}, 'No course prerequisites'),
      n.options.length ? h('p', { class: 'muted small' }, gradeLine(n.code)) : null,
      n.assumed ? h('p', { class: 'flag' }, 'Assumed: not in the catalog data yet') : null,
      n.coreqs && n.coreqs.length ? [h('h5', {}, 'Take before or with'), describeOptions(n.coreqs, info)] : null,
      n.prereq_note ? h('p', { class: 'muted' }, n.prereq_note) : null,
      n.verify ? h('p', { class: 'flag' }, 'Marked for checking in the rules' + (n._verify_note ? ': ' + n._verify_note : '')) : null,
      h('h5', {}, `Opens up (${unlocks.length})`),
      unlocks.length ? h('ul', {}, unlocks.map(c => h('li', {}, h('a', { href: '#', 'data-code': c }, c), ' ', (graph.nodes.get(c).title || '')))) : h('p', { class: 'muted' }, 'Nothing on the map'),
    ].flat().filter(x => x != null && x !== false));
    $('panelClose').onclick = () => setFocus(null);
    panel.querySelectorAll('a[data-code]').forEach(a => a.onclick = e => {
      e.preventDefault(); const c = a.getAttribute('data-code');
      state.groups.add(graph.nodes.get(c).group);
      if (state.mode !== 'overview' && !(planned && planned.has(c))) state.mode = 'overview';
      setFocus(c);
    });
  }

  window.AdvisingMap = {
    setRules(r) { state.rules = r; graph = null; state.groups = null; },
    setAudit(a, terms) { state.audit = a; state.terms = terms || null; state.focus = null; state.expanded.clear(); if (!a) { state.mode = 'overview'; state.plan = null; } },
    setPlan(p, goalNames) { state.plan = p; state.goalNames = goalNames || []; },
    setMode,
    render,
  };
})();
