// Checks and comparisons for the rules and interests files. No DOM, no network:
// used by the rules editor in the browser and by the tests in Node.
(function () {
  const CODE_RE = /^\d{2}:\d{3}:\d{3}$/;

  // ---------- validation ----------
  // Returns { errors: [...], warnings: [...] }. Errors block saving; warnings don't.
  function validate(rules, interests) {
    const errors = [], warnings = [];
    const err = m => errors.push(m), warn = m => warnings.push(m);
    if (!rules || typeof rules !== 'object') return { errors: ['Rules file is empty or not an object'], warnings };
    for (const key of ['courses', 'core_requirements', 'elective_requirements', 'grade_policy', 'conflict_sets']) {
      if (!(key in rules)) err(`Rules file is missing "${key}"`);
    }
    if (errors.length) return { errors, warnings };
    const C = rules.courses;
    const outside = new Set();       // prerequisites pointing at courses not in the rules (usually fine)

    const checkRoutes = (routes, where, { mustExist }) => {
      if (!Array.isArray(routes)) { err(`${where}: must be a list of routes`); return; }
      routes.forEach((route, i) => {
        if (!Array.isArray(route) || !route.length) { err(`${where}: route ${i + 1} is empty`); return; }
        for (const code of route) {
          if (!CODE_RE.test(code)) err(`${where}: "${code}" isn't a course number like 01:146:270`);
          else if (!C[code]) { if (mustExist) err(`${where}: ${code} is not in the rules`); else outside.add(code); }
        }
      });
    };

    // Courses
    for (const [code, c] of Object.entries(C)) {
      if (!CODE_RE.test(code)) err(`Course "${code}" isn't a course number like 01:146:270`);
      if (!c.title) warn(`${code} has no title`);
      if (c.cr != null && !(typeof c.cr === 'number' && c.cr >= 0)) err(`${code}: credits must be a number`);
      if (c.prereqs !== undefined) {
        checkRoutes(c.prereqs, `${code} prerequisites`, { mustExist: false });
        if ((c.prereqs || []).some(r => Array.isArray(r) && r.includes(code))) err(`${code} lists itself as a prerequisite`);
      }
      if (c.coreqs !== undefined) checkRoutes(c.coreqs, `${code} corequisites`, { mustExist: false });
      const GP = (rules.grade_policy || {}).grade_points || {};
      if (c.prereq_min_grade && !(c.prereq_min_grade in GP)) err(`${code}: minimum prerequisite grade "${c.prereq_min_grade}" isn't a grade`);
      for (const [p, g] of Object.entries(c.prereq_min_grades || {})) {
        if (!(g in GP)) err(`${code}: minimum grade "${g}" for ${p} isn't a grade`);
        if (!(c.prereqs || []).some(r => r.includes(p))) warn(`${code}: has a grade rule for ${p}, which isn't one of its prerequisites`);
      }
    }
    // Prerequisite loops (A needs B, B needs A)
    const state = {};
    const loopFrom = (code, path) => {
      if (state[code] === 'done') return null;
      if (state[code] === 'open') return [...path.slice(path.indexOf(code)), code];
      state[code] = 'open';
      for (const p of new Set((C[code]?.prereqs || []).flat())) {
        if (!C[p]) continue;
        const loop = loopFrom(p, [...path, code]);
        if (loop) return loop;
      }
      state[code] = 'done';
      return null;
    };
    for (const code of Object.keys(C)) {
      const loop = loopFrom(code, []);
      if (loop) { err(`Prerequisite loop: ${loop.join(' → ')}`); break; }
    }

    // Core requirements
    (rules.core_requirements || []).forEach(req => {
      (req.slots || []).forEach(slot => {
        if (!slot.options || !slot.options.length) err(`${req.id} ${slot.name}: no way left to meet this requirement`);
        else checkRoutes(slot.options, `${req.id} ${slot.name}`, { mustExist: true });
      });
    });
    // Conflict sets
    for (const [name, sets] of Object.entries(rules.conflict_sets)) {
      if (name.startsWith('_')) continue;
      checkRoutes(sets, `Overlap set "${name}"`, { mustExist: false });
    }
    // Elective numbers
    const E = rules.elective_requirements;
    for (const k of ['min_total_credits', 'min_credits_300_400', 'max_200_level_courses']) {
      if (typeof E[k] !== 'number' || E[k] < 0) err(`Elective rule "${k}" must be a number`);
    }
    if (E.min_credits_300_400 > E.min_total_credits) warn('More 300-400 level credits required than total elective credits');

    // Interests
    if (interests) {
      const ids = new Set();
      for (const it of interests.interests || []) {
        if (!it.id) err(`An interest has no id (${it.name || 'unnamed'})`);
        else if (ids.has(it.id)) err(`Two interests share the id "${it.id}"`);
        ids.add(it.id);
        if (!it.name) err(`Interest "${it.id}" has no name`);
        for (const code of [...(it.key || []), ...(it.related || [])]) {
          if (!C[code]) err(`Interest "${it.name}": ${code} is not in the rules`);
          else if (!C[code].elective) warn(`Interest "${it.name}": ${code} is not an approved elective`);
        }
        const both = (it.key || []).filter(c => (it.related || []).includes(c));
        if (both.length) err(`Interest "${it.name}": ${both.join(', ')} is both key and related`);
      }
    }

    // Things worth knowing, not problems
    if (outside.size) warn(`${outside.size} courses outside the rules are used as prerequisites or overlaps (fine for courses outside the major; a typo would show up here too): ${[...outside].sort().join(', ')}`);
    const electives = Object.entries(C).filter(([, c]) => c.elective);
    const assumed = electives.filter(([, c]) => c.prereqs === undefined).length;
    const flagged = Object.values(C).filter(c => c.verify).length;
    if (assumed) warn(`${assumed} electives still have no prerequisites entered (assumed: a year of General Biology)`);
    if (flagged) warn(`${flagged} courses are marked for checking`);
    return { errors, warnings };
  }

  // ---------- what changed ----------
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const FIELD_NAMES = { title: 'title', cr: 'credits', cr_range: 'credit range', lab: 'lab', elective: 'approved elective',
    experiential_lab: 'counts as experiential lab', out_of_classroom: 'out of classroom', prereqs: 'prerequisites',
    coreqs: 'corequisites', prereq_note: 'note', verify: 'check flag', _verify_note: 'check note', offered: 'offered',
    prereq_source: 'source', prereq_min_grade: 'minimum prerequisite grade', prereq_min_grades: 'grade for a specific prerequisite' };

  // Returns [{ file, what, detail }] in plain words, for the save screen and the commit message
  function diff(oldRules, newRules, oldInt, newInt) {
    const out = [];
    const oc = oldRules.courses, nc = newRules.courses;
    for (const code of Object.keys(nc)) {
      if (!oc[code]) { out.push({ file: 'rules', what: code, detail: 'added' }); continue; }
      const fields = new Set([...Object.keys(oc[code]), ...Object.keys(nc[code])]);
      const changed = [...fields].filter(f => !same(oc[code][f], nc[code][f]));
      if (changed.length) out.push({ file: 'rules', what: code, detail: changed.map(f => FIELD_NAMES[f] || f).join(', ') });
    }
    for (const code of Object.keys(oc)) if (!nc[code]) out.push({ file: 'rules', what: code, detail: 'removed' });
    for (const key of new Set([...Object.keys(oldRules), ...Object.keys(newRules)])) {
      if (key === 'courses') continue;
      if (!same(oldRules[key], newRules[key])) out.push({ file: 'rules', what: key.replace(/_/g, ' '), detail: 'changed' });
    }
    if (oldInt && newInt) {
      const om = new Map((oldInt.interests || []).map(i => [i.id, i]));
      const nm = new Map((newInt.interests || []).map(i => [i.id, i]));
      for (const [id, it] of nm) {
        const was = om.get(id);
        if (!was) { out.push({ file: 'interests', what: it.name, detail: 'added' }); continue; }
        const parts = [];
        // Describe each course's tag change: "01:146:356 related → key", "01:146:322 added as related"
        const tagOf = (x, c) => (x.key || []).includes(c) ? 'key' : (x.related || []).includes(c) ? 'related' : null;
        const codes = new Set([...(was.key || []), ...(was.related || []), ...(it.key || []), ...(it.related || [])]);
        for (const c of [...codes].sort()) {
          const a = tagOf(was, c), b = tagOf(it, c);
          if (a === b) continue;
          parts.push(!a ? `${c} added as ${b}` : !b ? `${c} removed (was ${a})` : `${c} ${a} → ${b}`);
        }
        for (const f of ['name', 'kind', 'description', 'core_choices', 'outside_major', 'notes', 'sources']) {
          if (!same(was[f], it[f])) parts.push(f.replace('_', ' '));
        }
        if (parts.length) out.push({ file: 'interests', what: it.name, detail: parts.join('; ') });
      }
      for (const [id, it] of om) if (!nm.has(id)) out.push({ file: 'interests', what: it.name, detail: 'removed' });
    }
    return out;
  }

  function commitMessage(changes, file) {
    const mine = changes.filter(c => c.file === file);
    const head = `${file === 'rules' ? 'Rules' : 'Interests'}: ${mine.slice(0, 3).map(c => c.what).join(', ')}${mine.length > 3 ? ` and ${mine.length - 3} more` : ''}`;
    return `${head}\n\nEdited in the rules editor.\n\n${mine.map(c => `- ${c.what}: ${c.detail}`).join('\n')}`;
  }

  // ---------- plain-English routes ----------
  // [[a,b,c],[a,b,d]] -> { all: [a,b], oneOf: [[c],[d]] }
  function splitRoutes(routes) {
    if (!routes || !routes.length) return { all: [], oneOf: [] };
    const all = routes[0].filter(c => routes.every(r => r.includes(c)));
    const oneOf = routes.map(r => r.filter(c => !all.includes(c))).filter(r => r.length);
    return { all, oneOf };
  }
  function describeRoutes(routes, titleOf) {
    const name = c => (titleOf && titleOf(c)) ? `${c} ${titleOf(c)}` : c;
    const { all, oneOf } = splitRoutes(routes);
    const parts = [];
    if (all.length) parts.push((oneOf.length ? 'All of ' : '') + all.map(name).join(' + '));
    if (oneOf.length) parts.push((all.length ? 'plus one of ' : 'One of ') + oneOf.map(r => r.map(name).join(' + ')).join('  OR  '));
    return parts.join(', ');
  }

  const api = { validate, diff, commitMessage, splitRoutes, describeRoutes, CODE_RE };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.RulesModel = api;
})();
