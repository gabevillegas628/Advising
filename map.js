// Prerequisite map.
// Without a student: every core course and approved elective, in columns by how long its
// prerequisite chain is ("catalog view").
// With a student loaded: columns are relative to the student: In progress, Open now, then
// how many semesters away each course is. Done courses and routes they no longer need
// (alternatives to a requirement they've met, courses that overlap with one they took) are
// hidden unless asked for.
// Lines are drawn for the selected course only, unless "Show all lines" is on.
(function () {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const NODE_W = 210, NODE_H = 34, GAP_Y = 8, COL_GAP = 28, GROUP_GAP = 84, MAX_PER_COL = 20, PAD = 20, HEAD = 40;
  // Lines from these are hidden even in "all lines" mode unless asked for: nearly every course needs them
  const FOUNDATION = new Set(['01:119:115', '01:119:116', '01:119:117', '01:160:161', '01:160:162', '01:160:171']);

  const state = { rules: null, audit: null, focus: null, groups: null,
    showAllLines: false, showFoundation: false, showDone: false, showUnneeded: false };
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
    kids.flat().forEach(k => k != null && k !== false && el.append(k instanceof Node ? k : document.createTextNode(String(k))));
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
    // Catalog depth = longest prerequisite chain; a lab that only needs its lecture sits with the lecture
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

  // ---------- student view ----------
  // status, how many semesters away each course is, and which courses they no longer need
  function studentInfo(graph) {
    const a = state.audit, rules = state.rules, rec = a.record;
    const taken = c => rec[c] && (rec[c].status === 'done' || rec[c].status === 'in_progress');
    const status = new Map(), steps = new Map(), missing = new Map(), unneeded = new Map();

    for (const n of graph.nodes.values()) {
      const r = rec[n.code];
      status.set(n.code, r && r.status === 'done' ? 'done' : r && r.status === 'in_progress' ? 'in_progress' : null);
    }
    // Alternatives to core requirements already met
    for (const req of a.core) for (const slot of req.slots) {
      if (slot.status === 'missing') continue;
      const used = new Set(slot.courses.map(c => c.code));
      const def = rules.core_requirements.find(r => r.id === req.id).slots.find(s => s.name === slot.name);
      for (const c of [...def.options.flat(), ...(def.possible_equivalents || [])]) {
        if (!used.has(c) && !taken(c)) unneeded.set(c, `Another route to "${slot.name}" is already done`);
      }
    }
    // Courses that overlap with one already taken (no credit for both)
    for (const [setName, options] of Object.entries(rules.conflict_sets)) {
      if (setName.startsWith('_')) continue;
      if (!options.some(o => o.some(taken))) continue;
      for (const c of options.flat()) if (!taken(c)) unneeded.set(c, `Overlaps with a course already taken (${setName}): no credit for both`);
    }
    // Semesters away: 0 = done or in progress, 1 = open now, 2 = the semester after, ...
    const visiting = new Set();
    const s = code => {
      if (steps.has(code)) return steps.get(code);
      if (taken(code)) { steps.set(code, 0); return 0; }
      const n = graph.nodes.get(code);
      if (!n) return Infinity;                     // a course not on the map and not taken
      if (visiting.has(code)) return Infinity;
      visiting.add(code);
      let v = n.options.length ? Math.min(...n.options.map(o => 1 + Math.max(0, ...o.map(s)))) : 1;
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

  // ---------- layout ----------
  const groupOrder = () => ['Core', ...Object.keys(state.rules.elective_requirements.distribution.groups), 'Other electives'];

  function columnsFor(graph, info) {
    // returns [{ key, label, nodes }] in display order
    const visible = [...graph.nodes.values()].filter(n => {
      if (n.code === state.focus) return true;
      if (!state.groups.has(n.group)) return false;
      if (!info) return true;
      if (info.status.get(n.code) === 'done' && !state.showDone) return false;
      if (info.unneeded.has(n.code) && !state.showUnneeded) return false;
      return true;
    });
    const cols = new Map();
    const add = (key, label, sort, n) => { if (!cols.has(key)) cols.set(key, { key, label, sort, nodes: [] }); cols.get(key).nodes.push(n); };
    for (const n of visible) {
      if (!info) { add('d' + n.depth, n.depth === 0 ? 'No prerequisites' : `${n.depth} step${n.depth > 1 ? 's' : ''} in`, n.depth, n); continue; }
      const st = info.status.get(n.code), k = info.steps.get(n.code);
      if (st === 'done') add('done', 'Done', -2, n);
      else if (st === 'in_progress') add('ip', 'In progress', -1, n);
      else if (k === 1) add('s1', 'Open now', 1, n);
      else if (k === Infinity) add('out', 'Needs a course not on this map', 999, n);
      else add('s' + k, `${k - 1} semester${k > 2 ? 's' : ''} later`, k, n);
    }
    const order = groupOrder();
    return [...cols.values()].sort((a, b) => a.sort - b.sort).map(c => ({
      ...c, nodes: c.nodes.sort((x, y) => order.indexOf(x.group) - order.indexOf(y.group) || x.code.localeCompare(y.code)),
    }));
  }

  function layout(cols) {
    const pos = new Map(), bands = [];
    let x = PAD, maxY = 0;
    cols.forEach((col, i) => {
      const start = x;
      for (let k = 0; k < col.nodes.length; k += MAX_PER_COL) {
        col.nodes.slice(k, k + MAX_PER_COL).forEach((n, j) => {
          const y = PAD + HEAD + j * (NODE_H + GAP_Y);
          pos.set(n.code, { x, y }); maxY = Math.max(maxY, y + NODE_H);
        });
        x += NODE_W + COL_GAP;
      }
      x -= COL_GAP;
      bands.push({ x: start - 14, w: x - start + 28, label: col.label, count: col.nodes.length, shade: i % 2 === 0 });
      x += GROUP_GAP;
    });
    return { pos, bands, width: x - GROUP_GAP + PAD + 14, height: maxY + PAD };
  }

  // ---------- render ----------
  let graph = null;

  function render() {
    if (!state.rules) return;
    graph = graph || buildGraph(state.rules);
    if (!state.groups) state.groups = new Set([...graph.nodes.values()].map(n => n.group));
    const info = state.audit ? studentInfo(graph) : null;
    renderControls(info);
    const cols = columnsFor(graph, info);
    const { pos, bands, width, height } = layout(cols);
    const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'pmap', role: 'img', 'aria-label': 'Prerequisite map' });

    for (const b of bands) {
      if (b.shade) root.append(svg('rect', { x: b.x, y: PAD - 6, width: b.w, height: height - PAD, rx: 10, class: 'band' }));
      root.append(svg('text', { x: b.x + 14, y: PAD + 14, class: 'col-head' }, `${b.label}  ·  ${b.count}`));
    }
    root.addEventListener('click', e => { if (e.target === root || e.target.classList.contains('band')) setFocus(null); });

    const related = state.focus ? relatedSet(state.focus) : null;
    const edgeLayer = svg('g', {});
    for (const e of graph.edges) {
      const a = pos.get(e.from), b = pos.get(e.to);
      if (!a || !b) continue;
      const focused = related && related.edges.has(e);
      if (!focused) {
        if (!state.showAllLines) continue;
        if (!state.showFoundation && FOUNDATION.has(e.from)) continue;
      }
      const y1 = a.y + NODE_H / 2, y2 = b.y + NODE_H / 2;
      let d;
      if (b.x > a.x) {
        const x1 = a.x + NODE_W, x2 = b.x;
        d = `M${x1},${y1} C${x1 + 40},${y1} ${x2 - 40},${y2} ${x2},${y2}`;
      } else {                                         // same column: loop out on the right
        const xr = a.x + NODE_W;
        d = `M${xr},${y1} C${xr + 40},${y1} ${xr + 40},${y2} ${b.x + NODE_W},${y2}`;
      }
      const cls = ['edge', e.kind, e.assumed ? 'assumed' : '', related ? (focused ? 'hl' : 'dim') : ''].join(' ');
      edgeLayer.append(svg('path', { d, class: cls }));
    }
    root.append(edgeLayer);

    for (const n of graph.nodes.values()) {
      const p = pos.get(n.code); if (!p) continue;
      let st = null;
      if (info) {
        st = info.status.get(n.code) || (info.steps.get(n.code) === 1 ? 'open' : 'later');
        if (info.unneeded.has(n.code)) st = 'unneeded';
      }
      const cls = ['node', st ? 'st-' + st : '', n.group === 'Core' ? 'core' : '',
        related ? (n.code === state.focus ? 'sel' : related.nodes.has(n.code) ? 'hl' : 'dim') : ''].join(' ');
      const title = (n.title || '').length > 26 ? n.title.slice(0, 25) + '…' : (n.title || '');
      const kids = [
        svg('rect', { width: NODE_W, height: NODE_H, rx: 6 }),
        svg('text', { x: 8, y: 14, class: 'code' }, n.code + (n.lab ? '  LAB' : '') + (n.assumed ? '  ?' : '')),
        svg('text', { x: 8, y: 27, class: 'ttl' }, title),
      ];
      if (st === 'later' && info.missing.get(n.code)) kids.push(svg('text', { x: NODE_W - 8, y: 14, class: 'need', 'text-anchor': 'end' }, `needs ${info.missing.get(n.code)}`));
      const g = svg('g', { class: cls, transform: `translate(${p.x},${p.y})`, tabindex: 0, role: 'button', 'aria-label': `${n.code} ${n.title || ''}` }, ...kids);
      g.addEventListener('click', ev => { ev.stopPropagation(); setFocus(n.code === state.focus ? null : n.code); });
      g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setFocus(n.code); } });
      root.append(g);
    }
    $('mapCanvas').replaceChildren(root);
    renderPanel(info);
    if (state.focus && pos.get(state.focus)) {
      const p = pos.get(state.focus), box = $('mapCanvas');
      if (p.x < box.scrollLeft || p.x > box.scrollLeft + box.clientWidth - NODE_W) box.scrollLeft = Math.max(0, p.x - 80);
    }
  }

  // Everything upstream (what it needs) and downstream (what it unlocks) of a course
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

  function toggle(id, label, key) {
    const cb = h('input', { type: 'checkbox', id });
    cb.checked = state[key];
    cb.onchange = () => { state[key] = cb.checked; render(); };
    return h('label', { class: 'chip', for: id }, cb, ' ', label);
  }

  function renderControls(info) {
    const chips = [...new Set([...graph.nodes.values()].map(n => n.group))].sort((a, b) => groupOrder().indexOf(a) - groupOrder().indexOf(b)).map(gname => {
      const id = 'grp-' + gname.replace(/\W+/g, '');
      const cb = h('input', { type: 'checkbox', id });
      cb.checked = state.groups.has(gname);
      cb.onchange = () => { cb.checked ? state.groups.add(gname) : state.groups.delete(gname); render(); };
      return h('label', { class: 'chip', for: id }, cb, ' ', gname.replace(/ \(.*\)/, ''));
    });
    const search = h('input', { type: 'search', id: 'mapSearch', list: 'mapCourses', placeholder: 'Find a course (e.g. 447:390 or Ecology)' });
    const list = h('datalist', { id: 'mapCourses' }, [...graph.nodes.values()].map(n => h('option', { value: `${n.code} ${n.title || ''}` })));
    search.onchange = () => {
      const q = search.value.trim().toLowerCase(); if (!q) return;
      const hit = [...graph.nodes.values()].find(n => `${n.code} ${n.title || ''}`.toLowerCase().includes(q));
      if (hit) { state.groups.add(hit.group); setFocus(hit.code); }
    };
    const unneededCount = info ? [...info.unneeded.keys()].filter(c => graph.nodes.has(c)).length : 0;
    const toggles = [
      toggle('optLines', 'Show all lines', 'showAllLines'),
      state.showAllLines ? toggle('optFnd', 'Include Gen Bio / Gen Chem lines', 'showFoundation') : null,
      info ? toggle('optDone', `Show done courses (${[...info.status.values()].filter(s => s === 'done').length})`, 'showDone') : null,
      info && unneededCount ? toggle('optUnneeded', `Show routes they don't need (${unneededCount})`, 'showUnneeded') : null,
    ];
    const legend = h('div', { class: 'map-legend' },
      h('span', {}, h('i', { class: 'ln req' }), 'required'),
      h('span', {}, h('i', { class: 'ln alt' }), 'one of several routes'),
      h('span', {}, h('i', { class: 'ln co' }), 'take before or with'),
      info ? [
        h('span', {}, h('i', { class: 'sw open' }), 'open now: prerequisites met'),
        h('span', {}, h('i', { class: 'sw ip' }), 'in progress'),
        h('span', {}, h('i', { class: 'sw later' }), 'needs other courses first'),
        h('span', {}, h('i', { class: 'sw done' }), 'done'),
      ] : null,
      h('span', { class: 'muted' }, '? = prereqs assumed'));
    $('mapControls').replaceChildren(...[
      h('div', { class: 'map-row' }, search, list, toggles),
      h('div', { class: 'map-row' }, chips),
      legend,
      info ? null : h('p', { class: 'muted small' }, 'Catalog view. Load a transcript or the demo student on the Audit tab to see the map from where that student is.'),
    ].filter(Boolean));
  }

  // "All of: A, B, C" for courses every route shares, then "Plus one of: D | E" for the differences
  function describeOptions(opts, info) {
    const name = c => { const t = (state.rules.courses[c] || {}).title; return t ? `${c} ${t}` : c; };
    const mark = c => { const st = info && info.status.get(c); return st === 'done' ? ' ✓' : st === 'in_progress' ? ' (in progress)' : ''; };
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

  function renderPanel(info) {
    const p = $('mapPanel');
    if (!state.focus) {
      p.replaceChildren(h('p', { class: 'muted' }, 'Click a course to see what it needs and what it opens up. Its connections are drawn on the map.'));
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
    const unlocks = [...new Set(n.children.map(e => e.to))];
    p.replaceChildren(...[
      h('div', { class: 'panel-head' }, h('code', {}, n.code), h('button', { type: 'button', id: 'panelClose', 'aria-label': 'Close' }, '×')),
      h('h4', {}, n.title || ''),
      h('div', { class: 'muted small' }, [n.cr != null ? `${n.cr} credits` : null, n.lab ? 'Lab' : null, n.group, n.offered].filter(Boolean).join(' · ')),
      badge,
      h('h5', {}, 'Needs'),
      n.options.length ? describeOptions(n.options, info) : h('p', {}, 'No course prerequisites'),
      n.assumed ? h('p', { class: 'flag' }, 'Assumed: not in the catalog data yet') : null,
      n.coreqs && n.coreqs.length ? [h('h5', {}, 'Take before or with'), describeOptions(n.coreqs, info)] : null,
      n.prereq_note ? h('p', { class: 'muted' }, n.prereq_note) : null,
      n.verify ? h('p', { class: 'flag' }, 'Marked for checking in the rules' + (n._verify_note ? ': ' + n._verify_note : '')) : null,
      h('h5', {}, `Opens up (${unlocks.length})`),
      unlocks.length ? h('ul', {}, unlocks.map(c => h('li', {}, h('a', { href: '#', 'data-code': c }, c), ' ', (graph.nodes.get(c).title || '')))) : h('p', { class: 'muted' }, 'Nothing on the map'),
    ].flat().filter(x => x != null && x !== false));
    $('panelClose').onclick = () => setFocus(null);
    p.querySelectorAll('a[data-code]').forEach(a => a.onclick = e => { e.preventDefault(); const c = a.getAttribute('data-code'); state.groups.add(graph.nodes.get(c).group); setFocus(c); });
  }

  window.AdvisingMap = {
    setRules(r) { state.rules = r; graph = null; state.groups = null; },
    setAudit(a) { state.audit = a; state.focus = null; },
    render,
  };
})();
