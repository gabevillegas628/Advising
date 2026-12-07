// Prerequisite map: every core course and approved elective, laid out left to right by
// how long its prerequisite chain is. Click a course to see what it needs and what it unlocks.
// With a student loaded, courses are colored done / in progress / open now / locked.
(function () {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const NODE_W = 210, NODE_H = 34, GAP_Y = 8, COL_GAP = 70, MAX_PER_COL = 22, PAD = 20;
  // Lines from these are hidden unless asked for: nearly every course needs them
  const FOUNDATION = new Set(['01:119:115', '01:119:116', '01:119:117', '01:160:161', '01:160:162', '01:160:171']);

  const state = { rules: null, audit: null, focus: null, groups: null, showFoundation: false };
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

  // ---------- graph ----------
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
    const codes = Object.keys(rules.courses).filter(c => coreCodes.has(c) || rules.courses[c].elective);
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
        const kind = n.options.every(o => o.includes(p)) ? 'req' : 'alt';
        edges.push({ from: p, to: n.code, kind, assumed });
      }
      for (const p of new Set((n.coreqs || []).flat())) {
        if (inGraph.has(p) && !all.has(p)) edges.push({ from: p, to: n.code, kind: 'co' });
      }
    }
    for (const e of edges) { nodes.get(e.to).parents.push(e); nodes.get(e.from).children.push(e); }
    // Depth = longest chain of prerequisites (coreqs sit in the same column as their partner)
    const depth = new Map();
    const visiting = new Set();
    const d = code => {
      if (depth.has(code)) return depth.get(code);
      if (visiting.has(code)) return 0;           // guard against a cycle in hand-edited rules
      visiting.add(code);
      const ps = nodes.get(code).parents.filter(e => e.kind !== 'co');
      const cs = nodes.get(code).parents.filter(e => e.kind === 'co');
      // A lab whose only requirement is its lecture sits in the lecture's column
      const v = Math.max(ps.length ? 1 + Math.max(...ps.map(e => d(e.from))) : 0,
                         cs.length ? Math.max(...cs.map(e => d(e.from))) : 0);
      visiting.delete(code); depth.set(code, v); return v;
    };
    for (const c of nodes.keys()) nodes.get(c).depth = d(c);
    return { nodes, edges };
  }

  // ---------- student overlay ----------
  function statusOf(code) {
    const a = state.audit; if (!a) return null;
    const r = a.record[code];
    if (r && r.status === 'done') return 'done';
    if (r && r.status === 'in_progress') return 'in_progress';
    return AdvisingEngine.prereqsMet(state.rules, a.record, code).ok ? 'open' : 'locked';
  }

  // ---------- layout ----------
  function layout(graph) {
    const visible = [...graph.nodes.values()].filter(n => state.groups.has(n.group));
    const byDepth = new Map();
    for (const n of visible) { if (!byDepth.has(n.depth)) byDepth.set(n.depth, []); byDepth.get(n.depth).push(n); }
    const groupOrder = ['Core', ...Object.keys(state.rules.elective_requirements.distribution.groups), 'Other electives'];
    let x = PAD, maxY = 0;
    const pos = new Map();
    const headers = [];
    for (const dep of [...byDepth.keys()].sort((a, b) => a - b)) {
      const list = byDepth.get(dep).sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) || a.code.localeCompare(b.code));
      headers.push({ x, label: dep === 0 ? 'No prerequisites' : `${dep} step${dep > 1 ? 's' : ''} in` });
      for (let i = 0; i < list.length; i += MAX_PER_COL) {
        list.slice(i, i + MAX_PER_COL).forEach((n, j) => {
          const y = PAD + 28 + j * (NODE_H + GAP_Y);
          pos.set(n.code, { x, y }); maxY = Math.max(maxY, y + NODE_H);
        });
        x += NODE_W + COL_GAP;
      }
    }
    return { pos, headers, width: x + PAD, height: maxY + PAD };
  }

  // ---------- render ----------
  let graph = null;

  function render() {
    if (!state.rules) return;
    graph = graph || buildGraph(state.rules);
    if (!state.groups) state.groups = new Set([...new Set([...graph.nodes.values()].map(n => n.group))]);
    renderControls();
    const { pos, headers, width, height } = layout(graph);
    const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'pmap', role: 'img', 'aria-label': 'Prerequisite map' });
    root.addEventListener('click', e => { if (e.target === root) setFocus(null); });
    for (const hd of headers) root.append(svg('text', { x: hd.x, y: PAD + 10, class: 'col-head' }, hd.label));

    const related = state.focus ? relatedSet(state.focus) : null;
    const edgeLayer = svg('g', {});
    for (const e of graph.edges) {
      const a = pos.get(e.from), b = pos.get(e.to);
      if (!a || !b) continue;
      const focused = state.focus && related.edges.has(e);
      if (!state.showFoundation && FOUNDATION.has(e.from) && !focused) continue;
      const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
      const sameCol = Math.abs(x1 - NODE_W - x2) < 1;
      const d = sameCol
        ? `M${x2 + NODE_W},${y1} C${x2 + NODE_W + 40},${y1} ${x2 + NODE_W + 40},${y2} ${x2 + NODE_W},${y2}`
        : `M${x1},${y1} C${x1 + 40},${y1} ${x2 - 40},${y2} ${x2},${y2}`;
      const cls = ['edge', e.kind, e.assumed ? 'assumed' : '', state.focus ? (focused ? 'hl' : 'dim') : ''].join(' ');
      edgeLayer.append(svg('path', { d, class: cls }));
    }
    root.append(edgeLayer);

    for (const n of graph.nodes.values()) {
      const p = pos.get(n.code); if (!p) continue;
      const st = statusOf(n.code);
      const cls = ['node', st ? 'st-' + st : '', n.group === 'Core' ? 'core' : '',
        state.focus ? (n.code === state.focus ? 'sel' : related.nodes.has(n.code) ? 'hl' : 'dim') : ''].join(' ');
      const title = (n.title || '').length > 26 ? n.title.slice(0, 25) + '…' : (n.title || '');
      const g = svg('g', { class: cls, transform: `translate(${p.x},${p.y})`, tabindex: 0, role: 'button', 'aria-label': `${n.code} ${n.title || ''}` },
        svg('rect', { width: NODE_W, height: NODE_H, rx: 6 }),
        svg('text', { x: 8, y: 14, class: 'code' }, n.code + (n.lab ? '  LAB' : '') + (n.assumed ? '  ?' : '')),
        svg('text', { x: 8, y: 27, class: 'ttl' }, title));
      g.addEventListener('click', ev => { ev.stopPropagation(); setFocus(n.code === state.focus ? null : n.code); });
      g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setFocus(n.code); } });
      root.append(g);
    }
    $('mapCanvas').replaceChildren(root);
    renderPanel();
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

  function renderControls() {
    const chips = [...new Set([...graph.nodes.values()].map(n => n.group))].map(gname => {
      const id = 'grp-' + gname.replace(/\W+/g, '');
      const cb = h('input', { type: 'checkbox', id });
      cb.checked = state.groups.has(gname);
      cb.onchange = () => { cb.checked ? state.groups.add(gname) : state.groups.delete(gname); render(); };
      return h('label', { class: 'chip', for: id }, cb, ' ', gname.replace(/ \(.*\)/, ''));
    });
    const fnd = h('input', { type: 'checkbox', id: 'showFnd' });
    fnd.checked = state.showFoundation;
    fnd.onchange = () => { state.showFoundation = fnd.checked; render(); };
    const search = h('input', { type: 'search', id: 'mapSearch', list: 'mapCourses', placeholder: 'Find a course (e.g. 447:390 or Ecology)' });
    const list = h('datalist', { id: 'mapCourses' }, [...graph.nodes.values()].map(n => h('option', { value: `${n.code} ${n.title || ''}` })));
    search.onchange = () => {
      const q = search.value.trim().toLowerCase(); if (!q) return;
      const hit = [...graph.nodes.values()].find(n => `${n.code} ${n.title || ''}`.toLowerCase().includes(q));
      if (hit) { state.groups.add(hit.group); setFocus(hit.code); }
    };
    const legend = h('div', { class: 'map-legend' },
      h('span', {}, h('i', { class: 'ln req' }), 'required'),
      h('span', {}, h('i', { class: 'ln alt' }), 'one of several routes'),
      h('span', {}, h('i', { class: 'ln co' }), 'take before or with'),
      state.audit ? [h('span', {}, h('i', { class: 'sw done' }), 'done'), h('span', {}, h('i', { class: 'sw ip' }), 'in progress'),
        h('span', {}, h('i', { class: 'sw open' }), 'open now'), h('span', {}, h('i', { class: 'sw locked' }), 'locked')] : null,
      h('span', { class: 'muted' }, '? = prereqs assumed'));
    $('mapControls').replaceChildren(...[
      h('div', { class: 'map-row' }, search, list, h('label', { class: 'chip', for: 'showFnd' }, fnd, ' Show Gen Bio / Gen Chem lines')),
      h('div', { class: 'map-row' }, chips),
      legend,
      state.audit ? null : h('p', { class: 'muted small' }, 'Load a transcript or the demo student on the Audit tab to color courses by what the student has done.'),
    ].filter(Boolean));
    const s = $('mapSearch'); if (s && state.focus) s.value = '';
  }

  // "All of: A, B, C" for courses every route shares, then "Plus one of: D | E" for the differences
  function describeOptions(opts) {
    const name = c => { const t = (state.rules.courses[c] || {}).title; return t ? `${c} ${t}` : c; };
    const mark = c => { const st = statusOf(c); return st === 'done' ? ' ✓' : st === 'in_progress' ? ' (in progress)' : ''; };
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

  function renderPanel() {
    const p = $('mapPanel');
    if (!state.focus) { p.replaceChildren(h('p', { class: 'muted' }, 'Click a course to see what it needs and what it opens up.')); return; }
    const n = graph.nodes.get(state.focus);
    const st = statusOf(n.code);
    const unlocks = [...new Set(n.children.map(e => e.to))];
    p.replaceChildren(...[
      h('div', { class: 'panel-head' }, h('code', {}, n.code), h('button', { type: 'button', id: 'panelClose', 'aria-label': 'Close' }, '×')),
      h('h4', {}, n.title || ''),
      h('div', { class: 'muted small' }, [n.cr != null ? `${n.cr} credits` : null, n.lab ? 'Lab' : null, n.group, n.offered].filter(Boolean).join(' · ')),
      st ? h('p', {}, h('span', { class: `pill ${st === 'open' ? 'done' : st === 'locked' ? 'missing' : st}` },
        { done: 'Done', in_progress: 'In progress', open: 'Open now', locked: 'Locked' }[st])) : null,
      h('h5', {}, 'Needs'),
      n.options.length ? describeOptions(n.options) : h('p', {}, 'No course prerequisites'),
      n.assumed ? h('p', { class: 'flag' }, 'Assumed: not in the catalog data yet') : null,
      n.coreqs && n.coreqs.length ? [h('h5', {}, 'Take before or with'), describeOptions(n.coreqs)] : null,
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
    setAudit(a) { state.audit = a; },
    render,
  };
})();
