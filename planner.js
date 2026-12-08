// Semester planner: what's left to take, in what order.
// plan(rules, terms, options) picks the courses a student still needs (core requirements,
// courses toward their goals, and electives to finish the elective rules), brings in each
// course's prerequisites by the shortest route, and lays them out by semester so that every
// course comes after its prerequisites and with its corequisites.
// Pure functions, no network or storage: runs in Node (tests) and the browser.
(function () {
  const E = typeof module !== 'undefined' ? require('./engine') : window.AdvisingEngine;
  const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };

  // Fall and spring only: summers are left free
  function nextTerm(t) {
    if (t.term === 'Fall') return { term: 'Spring', year: t.year + 1 };
    if (t.term === 'Spring') return { term: 'Fall', year: t.year };
    if (t.term === 'Summer') return { term: 'Fall', year: t.year };
    return { term: 'Spring', year: t.year };          // Winter
  }
  // The first term to plan: the one after the transcript's last term, or the next one from today
  function startTerm(terms, today) {
    const known = (terms || []).filter(t => SEASON_ORDER[t.term] != null && t.year);
    if (known.length) {
      const last = known.reduce((a, b) => (b.year * 4 + SEASON_ORDER[b.term] > a.year * 4 + SEASON_ORDER[a.term] ? b : a));
      return nextTerm(last);
    }
    const d = today || new Date(), m = d.getMonth() + 1, y = d.getFullYear();
    return m >= 9 ? { term: 'Spring', year: y + 1 } : m >= 6 ? { term: 'Fall', year: y } : { term: 'Fall', year: y };
  }
  function termAt(start, i) { let t = start; for (let k = 1; k < i; k++) t = nextTerm(t); return t; }

  function offeredOk(offered, t) {
    if (!offered || !t) return true;
    const o = offered.toLowerCase();
    if (o.includes('odd years') && t.year % 2 !== 1) return false;
    if (o.includes('even years') && t.year % 2 !== 0) return false;
    if (o.includes('fall only') && t.term !== 'Fall') return false;
    if (o.includes('spring only') && t.term !== 'Spring') return false;
    const m = o.match(/(?:restarts|starts|from)\s+(spring|fall)\s+(\d{4})/);
    if (m) { const v = +m[2] * 4 + SEASON_ORDER[m[1][0].toUpperCase() + m[1].slice(1)]; if (t.year * 4 + SEASON_ORDER[t.term] < v) return false; }
    return true;
  }

  /**
   * options:
   *   targets:      [{ code, reason }]  courses to aim for (e.g. an interest's key electives)
   *   interests:    [interest]          selected interests, used to prefer matching electives when filling
   *   includeCore:  true                plan the core requirements still missing
   *   fill:         true                add electives until the elective rules are met
   *   maxPerTerm:   4                   major courses per semester (a small lab that goes with its lecture doesn't count)
   *   start:        { term, year }      first semester; null labels semesters "Step 1, 2, …"
   */
  function plan(rules, terms, options = {}) {
    const o = { targets: [], interests: [], includeCore: true, fill: true, maxPerTerm: 4, ...options };
    const start = o.start === undefined ? startTerm(terms) : o.start;
    const C = rules.courses;
    const rec = E.buildRecord(rules, terms);
    const base = E.audit(rules, terms);
    const taken = c => !!rec[c] && (rec[c].status === 'done' || rec[c].status === 'in_progress');
    const known = c => !!C[c];
    const credits = c => (C[c] && (C[c].cr ?? (C[c].cr_range ? C[c].cr_range[0] : null))) ?? 3;

    // Overlapping courses: taking one rules out the others in its set (a lecture+lab pair stays together)
    const setsOf = {};
    for (const [name, opts] of Object.entries(rules.conflict_sets || {})) {
      if (name.startsWith('_')) continue;
      for (const c of opts.flat()) (setsOf[c] = setsOf[c] || []).push(name);
    }
    const need = new Map();
    const overlapWith = code => {
      for (const name of setsOf[code] || []) {
        const opts = rules.conflict_sets[name];
        for (const other of opts.flat()) {
          if (other === code || !(taken(other) || need.has(other))) continue;
          if (opts.some(opt => opt.includes(code) && opt.includes(other))) continue;
          return other;
        }
      }
      return null;
    };

    const optionsOf = c => {
      const x = C[c] || {};
      if (x.prereqs !== undefined) return x.prereqs.filter(r => r.length);
      if (x.elective && rules.default_elective_prereqs) return rules.default_elective_prereqs.options;
      return [];
    };
    // A prerequisite counts if it's done with a good enough grade, or in progress
    const sat = (p, forCode) => ['ok', 'tentative'].includes(E.prereqState(rules, rec, forCode, p));
    // How many new courses (or retakes) a route would add; courses outside the rules are a last resort
    const cost = (route, forCode) => route.reduce((s, c) => s + ((forCode ? sat(c, forCode) : taken(c)) || need.has(c) ? 0 : known(c) ? 1 : 100), 0);
    const cheapest = (routes, forCode) => routes.map((r, i) => ({ r, i, k: cost(r, forCode) })).sort((a, b) => a.k - b.k || a.i - b.i)[0].r;

    // Passed with too low a grade for something that needs it: plan a retake
    function addRetake(p, forCode) {
      const why = `Retake: ${E.minGradeFor(rules, forCode, p)} or better needed for ${forCode}`;
      if (need.has(p)) { const n = need.get(p); if (!n.reasons.includes(why)) n.reasons.push(why); return; }
      need.set(p, { code: p, reasons: [why], kind: 'retake', route: [], coreq: [], outside: !known(p), retake: true });
    }

    function add(code, reason, kind, visiting = new Set()) {
      if (taken(code)) return;
      if (need.has(code)) {
        const n = need.get(code);
        if (reason && !n.reasons.includes(reason)) n.reasons.push(reason);
        if (PRIORITY[kind] < PRIORITY[n.kind]) n.kind = kind;
        return;
      }
      if (visiting.has(code)) return;
      visiting.add(code);
      const entry = { code, reasons: reason ? [reason] : [], kind, route: [], coreq: [], outside: !known(code) };
      need.set(code, entry);
      const routes = optionsOf(code);
      if (routes.length) {
        const done = routes.find(r => r.every(p => sat(p, code)));
        entry.route = done || cheapest(routes, code);
        if (!done) for (const p of entry.route) {
          if (sat(p, code)) continue;
          if (taken(p)) addRetake(p, code); else add(p, `Needed for ${code}`, 'prereq', visiting);
        }
      }
      const co = (C[code] || {}).coreqs;
      if (co && co.length && !co.some(r => r.every(taken))) {
        entry.coreq = cheapest(co);
        for (const p of entry.coreq) add(p, `Goes with ${code}`, 'prereq', visiting);
      }
    }
    const PRIORITY = { retake: 0, core: 1, goal: 2, fill: 3, prereq: 4 };

    // 1. Core requirements still missing (cheapest route for each)
    const notes = [];
    if (o.includeCore) {
      for (const req of base.core) for (const slot of req.slots) {
        if (slot.status === 'review') { notes.push(`${slot.name}: ${slot.note || 'needs your judgment'} Not planned.`); continue; }
        if (slot.status !== 'missing') continue;
        const def = rules.core_requirements.find(r => r.id === req.id).slots.find(s => s.name === slot.name);
        // The standard (first-listed) route, unless the student has already started another one
        const started = r => r.filter(x => taken(x) || need.has(x)).length;
        const pick = def.options.map((r, i) => ({ r, i, k: started(r) })).sort((a, b) => b.k - a.k || a.i - b.i)[0].r;
        for (const c of pick) add(c, `Core: ${slot.name}`, 'core');
      }
    }

    // 2. Goal courses
    const skipped = [];
    for (const t of o.targets) {
      if (taken(t.code)) continue;
      const other = overlapWith(t.code);
      if (other) { skipped.push({ code: t.code, reason: t.reason, why: `overlaps with ${other}, already ${taken(other) ? 'taken' : 'planned'}` }); continue; }
      add(t.code, t.reason, 'goal');
    }

    // 3. Electives until the elective rules are met (simulated by auditing with the plan added)
    const simulate = () => E.audit(rules, [...terms, { term: 'Planned', year: 9999,
      courses: [...need.keys()].filter(known).map(c => ({ code: c, title: C[c].title, credits: credits(c), grade: null })) }]);
    const interestScore = c => o.interests.reduce((s, it) => s + ((it.key || []).includes(c) ? 3 : (it.related || []).includes(c) ? 1 : 0), 0);
    let sim = simulate();
    if (o.fill) {
      for (let guard = 0; guard < 20; guard++) {
        const unmet = sim.electives.checks.filter(ch => ch.withInProgress < ch.need);
        if (!unmet.length) break;
        let best = null;
        for (const [code, c] of Object.entries(C)) {
          if (!c.elective || taken(code) || need.has(code) || (rules.elective_requirements.exclude || []).includes(code)) continue;
          if (E.level(code) < 200 || overlapWith(code)) continue;
          const info = { code, level: E.level(code), lab: !!c.lab, cr: credits(code) };
          const fills = unmet.filter(ch => E.fillsCheck(rules, ch.name, info));
          if (!fills.length) continue;
          const extra = optionsOf(code).length ? cost(cheapest(optionsOf(code), code), code) : 0;
          const score = fills.length * 10 + interestScore(code) * 3 - extra * 4
            - (c.prereqs === undefined ? 1 : 0) - (c.out_of_classroom ? 6 : 0)
            - (/senior|permission|honors|majors/i.test(c.prereq_note || '') ? 3 : 0);
          if (!best || score > best.score) best = { code, score, fills };
        }
        if (!best) break;
        add(best.code, `Elective: ${best.fills.map(f => f.name.replace('Distribution: ', '')).join(', ')}`, 'fill');
        sim = simulate();
      }
    }
    const remaining = sim.electives.checks.filter(ch => ch.withInProgress < ch.need)
      .map(ch => ({ name: ch.name, have: ch.withInProgress, need: ch.need, unit: ch.unit }));

    // 4. Schedule: each course after its prerequisites, with or after its corequisites,
    //    longest chains first, at most maxPerTerm major courses a semester
    const height = new Map();
    const h = (code, seen = new Set()) => {
      if (height.has(code)) return height.get(code);
      if (seen.has(code)) return 0; seen.add(code);
      let v = 1;
      for (const e of need.values()) if (e.route.includes(code) || e.coreq.includes(code)) v = Math.max(v, 1 + h(e.code, seen));
      height.set(code, v); return v;
    };
    const depth = new Map();
    const d = (code, seen = new Set()) => {
      if (!need.has(code)) return 0;
      if (depth.has(code)) return depth.get(code);
      if (seen.has(code)) return 1; seen.add(code);
      const e = need.get(code);
      const v = Math.max(1, ...e.route.map(p => d(p, seen) + 1), ...e.coreq.map(p => d(p, seen)));
      depth.set(code, v); return v;
    };
    const sem = new Map(), load = [];
    const rides = code => { const e = need.get(code); return e.coreq.length > 0 && credits(code) <= 2; };   // a lab with its lecture
    const place = (code, seen = new Set()) => {
      if (!need.has(code)) return 0;
      if (sem.has(code)) return sem.get(code);
      if (seen.has(code)) return 1; seen.add(code);
      const e = need.get(code);
      let earliest = 1;
      for (const p of e.route) earliest = Math.max(earliest, place(p, seen) + 1);
      for (const p of e.coreq) earliest = Math.max(earliest, place(p, seen));
      const offered = (C[code] || {}).offered;
      let i = earliest;
      const fits = k => (rides(code) || (load[k] || 0) < o.maxPerTerm) && offeredOk(offered, start ? termAt(start, k) : null);
      while (!fits(i) && i < earliest + 24) i++;
      sem.set(code, i);
      if (!rides(code)) load[i] = (load[i] || 0) + 1;
      return i;
    };
    // Core first, then goals, then electives; within each, earliest-possible first, longest chains first
    [...need.keys()]
      .sort((a, b) => PRIORITY[need.get(a).kind] - PRIORITY[need.get(b).kind] || d(a) - d(b) || h(b) - h(a) || a.localeCompare(b))
      .forEach(c => place(c));

    const count = Math.max(0, ...sem.values());
    const semesters = [];
    for (let i = 1; i <= count; i++) {
      const t = start ? termAt(start, i) : null;
      semesters.push({
        index: i, term: t, label: t ? `${t.term} ${t.year}` : `Step ${i}`,
        courses: [...need.values()].filter(e => sem.get(e.code) === i)
          .sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.code.localeCompare(b.code))
          .map(e => ({ code: e.code, title: (C[e.code] || {}).title || null, cr: known(e.code) ? credits(e.code) : null,
            kind: e.kind, reasons: e.reasons, route: e.route, coreq: e.coreq, outside: e.outside, retake: !!e.retake,
            offered: (C[e.code] || {}).offered || null, assumed: known(e.code) && C[e.code].elective && C[e.code].prereqs === undefined })),
      });
    }
    return { start, semesters, remaining, skipped, notes, semesterOf: Object.fromEntries(sem) };
  }

  // Targets for a set of interests: their key electives, in order
  function interestTargets(interests) {
    const out = [], seen = new Set();
    for (const it of interests) for (const code of it.key || []) {
      if (seen.has(code)) continue; seen.add(code);
      out.push({ code, reason: `Goal: ${it.name}` });
    }
    return out;
  }

  const api = { plan, interestTargets, startTerm, nextTerm, offeredOk };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.AdvisingPlanner = api;
})();
