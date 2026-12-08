// Audit engine: checks a student's parsed courses against a rules file.
// Pure functions, no network, no storage: works the same in Node (tests) and the browser (the app).
//
// audit(rules, terms) -> {
//   entry, core, electives, gpa, dGrades, eligibleNext, warnings
// }
// terms: [{ term, year, courses: [{ code, title, credits, grade }] }]   (grade null = in progress)

const DONE = 'done', IN_PROGRESS = 'in_progress', MISSING = 'missing', REVIEW = 'review';

function level(code) { return parseInt(code.split(':')[2][0], 10) * 100; }
function subject(code) { return code.split(':').slice(0, 2).join(':'); }

// ---------- Student record: one entry per course, best attempt wins ----------

function attemptStatus(rules, grade) {
  const gp = rules.grade_policy;
  if (grade == null || grade === '') return IN_PROGRESS;
  if (gp.passing_grades.includes(grade)) return DONE;
  if (gp.pass_fail_grades.includes(grade)) return 'pass_fail';
  if (gp.not_completed_grades.includes(grade)) return 'not_completed';
  return 'unknown_grade';
}

function buildRecord(rules, terms) {
  const eq = rules.equivalents || {};
  const gp = rules.grade_policy.grade_points;
  const record = {};          // canonical code -> { code, original, title, credits, grade, status, term, attempts: [] }
  const rank = { done: 4, in_progress: 3, pass_fail: 2, unknown_grade: 1, not_completed: 0 };
  for (const t of terms) {
    for (const c of t.courses) {
      const code = eq[c.code] || c.code;
      const status = attemptStatus(rules, c.grade);
      const attempt = { ...c, code, original: c.code, status, term: `${t.term} ${t.year}` };
      const cur = record[code];
      if (!cur) { record[code] = { ...attempt, attempts: [attempt] }; continue; }
      cur.attempts.push(attempt);
      const better = rank[status] > rank[cur.status] ||
        (status === DONE && cur.status === DONE && (gp[c.grade] ?? 0) > (gp[cur.grade] ?? 0));
      if (better) Object.assign(cur, attempt, { attempts: cur.attempts });
    }
  }
  return record;
}

const isDone = (rec, code) => rec[code] && rec[code].status === DONE;
const isDoneOrIP = (rec, code) => rec[code] && (rec[code].status === DONE || rec[code].status === IN_PROGRESS);

// ---------- Core requirements ----------

function evalOption(rec, option) {
  if (option.every(c => isDone(rec, c))) return DONE;
  if (option.every(c => isDoneOrIP(rec, c))) return IN_PROGRESS;
  return MISSING;
}

function auditCore(rules, rec) {
  const used = new Set();
  const out = rules.core_requirements.map(req => ({
    id: req.id, name: req.name, suggestedYear: req.suggested_year || null,
    slots: req.slots.map(slot => {
      const order = { done: 0, in_progress: 1, missing: 2 };
      let best = null;
      for (const opt of slot.options) {
        const st = evalOption(rec, opt);
        if (!best || order[st] < order[best.status]) best = { status: st, option: opt };
      }
      const res = { name: slot.name, status: best.status, courses: [], note: null };
      if (best.status !== MISSING) {
        best.option.forEach(c => used.add(c));
        res.courses = best.option.map(c => ({ code: c, title: rec[c].title, grade: rec[c].grade, term: rec[c].term }));
      } else {
        // Partly done? Show what's there (e.g. Physics I lecture done but lab missing)
        const partial = slot.options.flat().filter(c => isDoneOrIP(rec, c));
        res.courses = partial.map(c => ({ code: c, title: rec[c].title, grade: rec[c].grade, term: rec[c].term }));
        const maybe = (slot.possible_equivalents || []).filter(c => isDoneOrIP(rec, c));
        if (maybe.length) {
          res.status = REVIEW;
          res.note = slot.possible_equivalents_note;
          maybe.forEach(c => { used.add(c); res.courses.push({ code: c, title: rec[c].title, grade: rec[c].grade, term: rec[c].term }); });
        }
        if (slot.advisor_substitution) res.substitution = slot.advisor_substitution.with;
      }
      if (slot.recommended) res.recommended = slot.recommended;
      return res;
    }),
  }));
  return { core: out, used };
}

// ---------- Electives ----------

function auditElectives(rules, rec, usedInCore) {
  const R = rules.elective_requirements;
  const info = code => rules.courses[code] || {};
  const warnings = [];
  const notes = {};               // code -> [flags]
  const flag = (code, msg) => (notes[code] = notes[code] || []).push(msg);

  let pool = Object.values(rec).filter(c =>
    info(c.code).elective && !R.exclude.includes(c.code) && !usedInCore.has(c.code));

  // Pass/fail never counts
  pool = pool.filter(c => {
    if (c.status === 'pass_fail') { flag(c.code, 'Taken pass/fail: does not count'); return false; }
    return c.status === DONE || c.status === IN_PROGRESS;
  });

  // Conflict sets: credit for only one course (or pair) in each set
  for (const [setName, options] of Object.entries(rules.conflict_sets)) {
    if (setName.startsWith('_')) continue;
    const present = options.filter(opt => opt.some(c => pool.some(p => p.code === c)));
    if (present.length > 1) {
      const score = opt => opt.reduce((s, c) => { const p = pool.find(x => x.code === c); return s + (p ? (p.status === DONE ? 100 : 0) + (p.credits || 0) : 0); }, 0);
      present.sort((a, b) => score(b) - score(a));
      for (const loser of present.slice(1)) for (const c of loser) {
        if (pool.some(p => p.code === c)) { flag(c, `Overlaps with ${present[0].join('/')} (${setName}): no credit`); pool = pool.filter(p => p.code !== c); }
      }
    }
  }

  // Credit caps: 200-level courses, out-of-classroom, internship
  const credits = c => c.credits ?? info(c.code).cr ?? 0;
  pool.sort((a, b) => (a.status === DONE ? 0 : 1) - (b.status === DONE ? 0 : 1) || credits(b) - credits(a));
  let n200 = 0, oocCredits = 0, internCredits = 0;
  const counted = [];
  for (const c of pool) {
    const i = info(c.code);
    let cr = credits(c);
    if (level(c.code) < 200) { flag(c.code, '100-level: does not count'); continue; }
    if (level(c.code) === 200) {
      if (n200 >= R.max_200_level_courses) { flag(c.code, `Already ${R.max_200_level_courses} 200-level courses: does not count`); continue; }
      n200++;
    }
    if (i.out_of_classroom) {
      const room = R.out_of_classroom.max_credits - oocCredits;
      const internRoom = i.internship_type ? R.out_of_classroom.internship_or_externship_max_credits - internCredits : Infinity;
      const allowed = Math.max(0, Math.min(cr, room, internRoom));
      if (allowed < cr) flag(c.code, allowed === 0 ? 'Out-of-classroom credit limit reached: does not count' : `Only ${allowed} of ${cr} credits count (out-of-classroom limit)`);
      if (allowed === 0) continue;
      oocCredits += allowed; if (i.internship_type) internCredits += allowed;
      cr = allowed;
    }
    counted.push({ code: c.code, title: c.title || i.title, credits: cr, grade: c.grade, status: c.status, term: c.term,
      level: level(c.code), lab: !!i.lab, experiential: !!i.experiential_lab });
  }

  const sum = (list, f = () => true) => list.filter(f).reduce((s, c) => s + c.credits, 0);
  const done = counted.filter(c => c.status === DONE);
  const checks = [];
  const check = (name, haveDone, haveAll, need, unit, detail) => checks.push({
    name, need, have: haveDone, withInProgress: haveAll, unit,
    status: haveDone >= need ? DONE : haveAll >= need ? IN_PROGRESS : MISSING, detail,
  });

  check('Total elective credits', sum(done), sum(counted), R.min_total_credits, 'credits');
  check('Credits at 300-400 level', sum(done, c => c.level >= 300), sum(counted, c => c.level >= 300), R.min_credits_300_400, 'credits');

  // Labs: 300-400 level, at most one experiential
  const labCount = list => {
    const labs = list.filter(c => (c.lab || c.experiential) && c.level >= 300);
    const regular = labs.filter(c => c.lab && !c.experiential).length;
    const exp = labs.filter(c => c.experiential).length;
    return regular + Math.min(exp, R.labs.max_satisfied_by_experiential);
  };
  check('Lab courses (300-400 level)', labCount(done), labCount(counted), R.labs.required, 'labs',
    `At most ${R.labs.max_satisfied_by_experiential} from research/internship/honors`);

  // Distribution: one 3+ credit course from each group
  for (const [group, g] of Object.entries(R.distribution.groups)) {
    const inGroup = c => c.credits >= R.distribution.min_credits_per_course &&
      (g.subjects.includes(subject(c.code)) || (g.extra_courses || []).includes(c.code));
    const d = done.filter(inGroup), a = counted.filter(inGroup);
    checks.push({ name: `Distribution: ${group}`, need: 1, have: d.length, withInProgress: a.length, unit: 'course',
      status: d.length ? DONE : a.length ? IN_PROGRESS : MISSING, courses: a.map(c => c.code) });
  }

  // Life-science courses that aren't on the approved list (common source of confusion)
  const unlisted = Object.values(rec).filter(c =>
    !rules.courses[c.code] && !usedInCore.has(c.code) &&
    (rules.life_science_subjects || []).includes(subject(c.code)) &&
    (c.status === DONE || c.status === IN_PROGRESS))
    .map(c => ({ code: c.code, title: c.title, credits: c.credits, grade: c.grade, term: c.term }));

  return { counted, checks, notes, unlisted, warnings };
}

// ---------- GPA and D grades ----------

function auditGrades(rules, rec, usedInCore, electives) {
  const gp = rules.grade_policy;
  const pts = gp.grade_points;
  const codes = new Set(gp.biosci_gpa.includes.filter(c => c !== 'ALL_LIFE_SCIENCE_ELECTIVES'));
  if (gp.biosci_gpa.includes.includes('ALL_LIFE_SCIENCE_ELECTIVES')) electives.counted.forEach(c => codes.add(c.code));
  let credits = 0, points = 0;
  const included = [];
  for (const code of codes) {
    const r = rec[code]; if (!r) continue;
    const attempts = gp.repeats_in_gpa.value === 'all_attempts' ? r.attempts : [r];
    for (const a of attempts) if (a.grade in pts && a.credits) {
      credits += a.credits; points += a.credits * pts[a.grade];
      included.push({ code, grade: a.grade, credits: a.credits, term: a.term });
    }
  }
  const gpa = credits ? points / credits : null;

  // D grades among everything used toward the major
  const majorCodes = new Set([...usedInCore, ...electives.counted.map(c => c.code)]);
  const dGrades = [...majorCodes].filter(c => rec[c] && rec[c].grade === 'D').map(c => ({ code: c, title: rec[c].title }));

  return {
    gpa: { value: gpa, credits, points, min: gp.biosci_gpa.min, belowMin: gpa != null && gpa < gp.biosci_gpa.min, included },
    dGrades: { count: dGrades.length, max: gp.max_D_grades_in_major, over: dGrades.length > gp.max_D_grades_in_major, courses: dGrades },
  };
}

// ---------- What can they take next? ----------

// ---------- prerequisite grades ----------
// The grade a prerequisite needs: a per-prerequisite exception, else the course's own minimum,
// else the program default (C unless the rules say otherwise). "D" means any passing grade.
function minGradeFor(rules, course, prereq) {
  const c = rules.courses[course] || {};
  return (c.prereq_min_grades || {})[prereq] || c.prereq_min_grade || (rules.grade_policy || {}).prereq_min_grade_default || 'C';
}
// A passing grade with no grade points (e.g. T for transfer credit, which Rutgers
// only grants for C or better) meets any minimum.
function meetsGrade(rules, grade, need) {
  const gp = rules.grade_policy.grade_points;
  if (!need || !(need in gp) || !(grade in gp)) return true;
  return gp[grade] >= gp[need];
}
// 'ok' (done with a good enough grade), 'tentative' (in progress: counts if they earn the grade),
// 'low' (done, grade too low), or null (not taken)
function prereqState(rules, rec, course, p) {
  const r = rec[p];
  if (!r) return null;
  if (r.status === 'in_progress') return 'tentative';
  if (r.status !== 'done') return null;
  return meetsGrade(rules, r.grade, minGradeFor(rules, course, p)) ? 'ok' : 'low';
}

function prereqsMet(rules, rec, code) {
  const c = rules.courses[code] || {};
  let options = c.prereqs, assumed = false;
  if (options === undefined && c.elective && rules.default_elective_prereqs) { options = rules.default_elective_prereqs.options; assumed = true; }
  const base = { assumed, unverified: !!c.verify, note: c.prereq_note || null, takeWith: [], tentative: [], low: [] };
  // Corequisites ("pre- or corequisite") never block: if not already done/in progress, take them together
  if (c.coreqs && c.coreqs.length && !c.coreqs.some(opt => opt.every(p => isDoneOrIP(rec, p)))) {
    base.takeWith = fewestMissing(rec, c.coreqs);
  }
  if (!options || !options.length) return { ok: true, missing: [], ...base };
  const good = p => ['ok', 'tentative'].includes(prereqState(rules, rec, code, p));
  const route = options.find(opt => opt.every(good));
  if (route) {
    // In-progress prerequisites count, as long as they earn the grade
    base.tentative = route.filter(p => prereqState(rules, rec, code, p) === 'tentative')
      .map(p => ({ code: p, need: minGradeFor(rules, code, p) })).filter(t => t.need !== 'D');
    return { ok: true, missing: [], ...base };
  }
  // Fewest courses missing; on a tie, the route they've actually attempted (so the message names the low grade)
  const untaken = list => list.filter(p => !rec[p]).length;
  const missing = options.map(opt => opt.filter(p => !good(p))).sort((a, b) => a.length - b.length || untaken(a) - untaken(b))[0] || [];
  base.low = missing.filter(p => prereqState(rules, rec, code, p) === 'low')
    .map(p => ({ code: p, grade: rec[p].grade, need: minGradeFor(rules, code, p) }));
  return { ok: false, missing, ...base };
}

// The alternative that needs the fewest additional courses (what to tell the student they still need)
function fewestMissing(rec, options) {
  return options.map(opt => opt.filter(p => !isDoneOrIP(rec, p)))
    .sort((a, b) => a.length - b.length)[0] || [];
}

// "01:119:115 (C or better; has D)" for prerequisites taken with too low a grade
function describeMissing(pm) {
  return pm.missing.map(code => {
    const low = (pm.low || []).find(l => l.code === code);
    return low ? `${code} (${low.need} or better; has ${low.grade})` : code;
  });
}

function eligibleNext(rules, rec, core, electives) {
  const taken = code => isDoneOrIP(rec, code);
  const coreNext = [];
  for (const req of core) for (const slot of req.slots) {
    if (slot.status !== MISSING) continue;
    const reqDef = rules.core_requirements.find(r => r.id === req.id).slots.find(s => s.name === slot.name);
    for (const opt of reqDef.options) {
      const todo = opt.filter(c => !taken(c));
      const status = todo.map(c => ({ code: c, title: (rules.courses[c] || {}).title, ...prereqsMet(rules, rec, c) }));
      coreNext.push({ requirement: `${req.id} ${slot.name}`, option: opt, courses: status });
    }
  }
  const unmet = electives.checks.filter(c => c.status === MISSING).map(c => c.name);
  const electiveNext = unmet.length === 0 ? [] : Object.entries(rules.courses)
    .filter(([code, c]) => c.elective && !rules.elective_requirements.exclude.includes(code) && !taken(code) && level(code) >= 200)
    .map(([code, c]) => ({ code, title: c.title, cr: c.cr ?? null, lab: !!c.lab, level: level(code), offered: c.offered || null, ...prereqsMet(rules, rec, code) }))
    .filter(c => c.ok)
    .map(c => ({ ...c, fills: unmet.filter(name => fillsCheck(rules, name, c)) }))
    .filter(c => c.fills.length);
  return { core: coreNext, electives: electiveNext, unmetElectiveChecks: unmet };
}

// Would taking this course help with the named elective check?
function fillsCheck(rules, name, c) {
  const R = rules.elective_requirements;
  if (name === 'Total elective credits') return true;
  if (name === 'Credits at 300-400 level') return c.level >= 300;
  if (name.startsWith('Lab courses')) return c.lab && c.level >= 300;
  if (name.startsWith('Distribution: ')) {
    const g = R.distribution.groups[name.slice('Distribution: '.length)];
    return (c.cr ?? 0) >= R.distribution.min_credits_per_course &&
      (g.subjects.includes(subject(c.code)) || (g.extra_courses || []).includes(c.code));
  }
  return false;
}

// ---------- Entry requirement ----------

function auditEntry(rules, rec) {
  const e = rules.entry_requirements;
  const gp = rules.grade_policy.grade_points;
  const minPts = gp[e.min_grade];
  const results = e.courses.map(c => {
    const r = rec[c];
    if (!r) return { code: c, status: MISSING };
    if (r.status === IN_PROGRESS) return { code: c, status: IN_PROGRESS };
    return { code: c, grade: r.grade, status: (r.grade in gp && gp[r.grade] >= minPts) ? DONE : MISSING };
  });
  const status = results.every(r => r.status === DONE) ? DONE : results.every(r => r.status !== MISSING) ? IN_PROGRESS : MISSING;
  return { status, minGrade: e.min_grade, courses: results };
}

// ---------- Main ----------

function audit(rules, terms) {
  const rec = buildRecord(rules, terms);
  const warnings = [];
  for (const r of Object.values(rec)) {
    if (r.status === 'unknown_grade') warnings.push(`${r.code} has grade "${r.grade}", which the rules don't recognize. Check it by hand.`);
  }
  const { core, used } = auditCore(rules, rec);
  const electives = auditElectives(rules, rec, used);
  const { gpa, dGrades } = auditGrades(rules, rec, used, electives);
  if (gpa.belowMin) warnings.push(`BioSci GPA ${gpa.value.toFixed(3)} is below ${gpa.min}.`);
  if (dGrades.over) warnings.push(`${dGrades.count} D grades in the major; at most ${dGrades.max} may count.`);
  return {
    entry: auditEntry(rules, rec), core, electives, gpa, dGrades,
    eligibleNext: eligibleNext(rules, rec, core, electives),
    warnings, record: rec,
  };
}

const api = { audit, buildRecord, prereqsMet, prereqState, minGradeFor, meetsGrade, describeMissing, fillsCheck, level, subject, DONE, IN_PROGRESS, MISSING, REVIEW };
if (typeof module !== 'undefined') module.exports = api;
if (typeof window !== 'undefined') window.AdvisingEngine = api;
