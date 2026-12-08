// Tests for the semester planner.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { plan, interestTargets, startTerm, offeredOk } = require('../planner');
const { audit, buildRecord } = require('../engine');

const load = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f)));
const rules = load('rules-2026.json');
const interests = load('interests.json').interests;
const I = id => interests.find(x => x.id === id);
const c = (code, grade = 'A', credits) => ({ code, title: (rules.courses[code] || {}).title || code, grade, credits: credits ?? (rules.courses[code] || {}).cr ?? 3 });
const term = (name, ...courses) => ({ term: name.split(' ')[0], year: +name.split(' ')[1], courses });

const firstYear = [term('Fall 2026', c('01:119:115', null), c('01:160:161', null), c('01:160:171', null), c('01:640:135', null))];

// Every planned course must come after the courses on its route, and not before its corequisites
function checkOrder(p, terms) {
  const rec = buildRecord(rules, terms);
  const taken = x => rec[x] && (rec[x].status === 'done' || rec[x].status === 'in_progress');
  const when = x => taken(x) ? 0 : p.semesterOf[x];
  for (const s of p.semesters) for (const course of s.courses) {
    for (const pre of course.route) {
      assert.ok(when(pre) !== undefined, `${pre} (needed for ${course.code}) is neither taken nor planned`);
      assert.ok(when(pre) < s.index, `${course.code} in step ${s.index} but its prerequisite ${pre} is in step ${when(pre)}`);
    }
    for (const co of course.coreq) assert.ok(when(co) <= s.index, `${course.code} before its corequisite ${co}`);
  }
}

test('first-year student: the whole major is planned, in a valid order, with nothing left over', () => {
  const p = plan(rules, firstYear);
  checkOrder(p, firstYear);
  assert.deepEqual(p.remaining, []);
  assert.equal(p.semesters[0].label, 'Spring 2027');
  const all = p.semesters.flatMap(s => s.courses.map(x => x.code));
  for (const core of ['01:119:116', '01:160:162', '01:160:307', '01:160:308', '01:447:380', '01:750:203', '01:750:204']) assert.ok(all.includes(core), core);
  // Simulating the plan as taken meets every requirement
  const done = [term('Fall 2026', ...firstYear[0].courses.map(x => ({ ...x, grade: 'B' }))), term('Spring 2030', ...all.map(x => c(x, 'B')))];
  const a = audit(rules, done);
  for (const r of a.core) for (const s of r.slots) assert.equal(s.status, 'done', `${r.id} ${s.name}`);
  for (const ch of a.electives.checks) assert.equal(ch.status, 'done', ch.name);
});

test('no more than the set number of major courses a semester (labs with their lecture excepted)', () => {
  const p = plan(rules, firstYear, { maxPerTerm: 3 });
  for (const s of p.semesters) {
    const counted = s.courses.filter(x => !(x.coreq.length && (x.cr ?? 3) <= 2));
    assert.ok(counted.length <= 3, `${s.label} has ${counted.length}`);
  }
});

test('a neuroscience goal brings in Synapses, Neurons & Circuits after its prerequisites', () => {
  const p = plan(rules, firstYear, { targets: interestTargets([I('neuro')]), interests: [I('neuro')] });
  checkOrder(p, firstYear);
  const at = code => p.semesterOf[code];
  assert.ok(at('01:146:445'), 'planned');
  assert.ok(at('01:146:245') < at('01:146:445') && at('01:146:270') < at('01:146:445'));
});

test('overlapping goal courses: only one biochemistry course is planned', () => {
  const p = plan(rules, firstYear, { targets: interestTargets([I('med-dent')]), interests: [I('med-dent')] });
  const bio = ['01:694:395', '01:694:407', '11:115:403', '11:115:301'].filter(x => p.semesterOf[x]);
  assert.equal(bio.length, 1, bio.join(', '));
  assert.ok(p.skipped.some(s => s.code === '01:694:407' && s.why.includes('overlaps')));
});

test('odd-years-only courses land in odd years', () => {
  assert.equal(offeredOk('odd years only', { term: 'Fall', year: 2028 }), false);
  assert.equal(offeredOk('odd years only', { term: 'Spring', year: 2027 }), true);
  const p = plan(rules, firstYear, { targets: [{ code: '11:126:413', reason: 'Goal' }], fill: false, includeCore: false });
  const s = p.semesters.find(x => x.courses.some(y => y.code === '11:126:413'));
  assert.equal(s.term.year % 2, 1);
});

test('a student with nothing left gets an empty plan', () => {
  const p = plan(rules, firstYear, { includeCore: false, fill: false });
  assert.equal(p.semesters.length, 0);
});

test('first term after the transcript; summers skipped', () => {
  assert.deepEqual(startTerm([term('Fall 2026')]), { term: 'Spring', year: 2027 });
  assert.deepEqual(startTerm([term('Summer 2026')]), { term: 'Fall', year: 2026 });
  assert.deepEqual(startTerm([], new Date(2026, 11, 8)), { term: 'Spring', year: 2027 });
});

test('catalog path (no student): steps instead of terms, Gen Bio first', () => {
  const p = plan(rules, [], { targets: [{ code: '01:146:445', reason: 'Goal' }], includeCore: false, fill: false, start: null });
  checkOrder(p, []);
  assert.equal(p.semesters[0].label, 'Step 1');
  assert.ok(p.semesters[0].courses.some(x => x.code === '01:119:115'));
});

test('a D in a prerequisite gets a retake planned before the course that needs it', () => {
  const t = [term('Fall 2026', c('01:119:115', 'D'), c('01:160:161', 'B'), c('01:160:171', 'B'), c('01:640:135', 'B'))];
  const p = plan(rules, t);
  const retake = p.semesters.flatMap(s => s.courses).find(x => x.code === '01:119:115');
  assert.ok(retake && retake.retake, 'retake planned');
  assert.ok(p.semesterOf['01:119:115'] < p.semesterOf['01:119:116'], 'retake comes before Gen Bio II');
});
