// Test students: made-up transcripts with answers worked out by hand.
// Run with: node --test
// If you change the rules file and a test fails, either the rule change broke something
// or the expected answer needs updating. Decide which before you trust the tool again.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { audit } = require('../engine');
const { parseTranscript, computeGpa } = require('../parser');

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules-2026.json')));

// Shorthand: c('01:119:115', 'B+') -> course; credits come from the rules file unless given
const c = (code, grade = 'A', credits) => ({ code, title: (rules.courses[code] || {}).title || code, grade, credits: credits ?? (rules.courses[code] || {}).cr ?? 3 });
const term = (name, ...courses) => ({ term: name.split(' ')[0], year: +name.split(' ')[1], courses });
const slot = (a, name) => a.core.flatMap(r => r.slots).find(s => s.name === name);
const check = (a, name) => a.electives.checks.find(x => x.name === name);

// A student who has finished every core requirement with B's
const fullCore = [
  term('Fall 2023', c('01:119:115', 'B'), c('01:160:161', 'B'), c('01:160:171', 'B'), c('01:640:135', 'B')),
  term('Spring 2024', c('01:119:116', 'B'), c('01:119:117', 'B'), c('01:160:162', 'B'), c('01:960:401', 'B')),
  term('Fall 2024', c('01:160:307', 'B'), c('01:447:380', 'B'), c('01:750:203', 'B'), c('01:750:205', 'B')),
  term('Spring 2025', c('01:160:308', 'B'), c('01:160:311', 'B'), c('01:750:204', 'B'), c('01:750:206', 'B')),
];

test('first-year with Gen Bio I in progress: entry pending, Gen Bio II is next', () => {
  const a = audit(rules, [term('Fall 2026', c('01:119:115', null), c('01:160:161', null))]);
  assert.equal(a.entry.status, 'missing');               // Gen Bio II not started
  assert.equal(slot(a, 'General Biology I').status, 'in_progress');
  const next = a.eligibleNext.core.find(o => o.option.includes('01:119:116'));
  assert.ok(next.courses.every(x => x.ok), 'Gen Bio II prereq is met by Gen Bio I in progress');
  const orgo = a.eligibleNext.core.find(o => o.option.includes('01:160:307'));
  assert.ok(!orgo.courses[0].ok, 'Orgo I is not open until Gen Chem II');
});

test('Gen Bio with a D fails the entry requirement', () => {
  const a = audit(rules, [term('Fall 2025', c('01:119:115', 'D'), c('01:119:116', 'B'))]);
  assert.equal(a.entry.status, 'missing');
});

test('old catalog Gen Bio numbers (101/102) count as 115/116', () => {
  const a = audit(rules, [term('Fall 2019', c('01:119:101', 'B', 4), c('01:119:102', 'B', 4))]);
  assert.equal(a.entry.status, 'done');
  assert.equal(slot(a, 'General Biology I').status, 'done');
});

test('every core requirement done', () => {
  const a = audit(rules, fullCore);
  for (const r of a.core) for (const s of r.slots) assert.equal(s.status, 'done', `${r.id} ${s.name}`);
});

test('physics alternatives: 01:750:193 replaces 203 + 205', () => {
  const a = audit(rules, [term('Fall 2024', c('01:750:193', 'B', 4))]);
  assert.equal(slot(a, 'Physics I + lab').status, 'done');
});

test('physics lecture without its lab is still missing', () => {
  const a = audit(rules, [term('Fall 2024', c('01:750:203', 'B'))]);
  assert.equal(slot(a, 'Physics I + lab').status, 'missing');
  assert.equal(slot(a, 'Physics I + lab').courses.length, 1, 'shows the part that is done');
});

test('retake: W then C counts as done with the C', () => {
  const a = audit(rules, [term('Fall 2024', c('01:750:203', 'W'), c('01:750:205', 'A')), term('Spring 2025', c('01:750:203', 'C'))]);
  assert.equal(slot(a, 'Physics I + lab').status, 'done');
});

test('a complete, valid set of electives meets every elective check', () => {
  const a = audit(rules, [...fullCore, term('Fall 2025',
    c('01:146:474', 'A'),            // Immunology (146)
    c('01:146:475', 'A'),            // Immunology lab, 1 cr, LAB
    c('01:447:390', 'A'),            // Gen Micro, 4 cr, LAB (447)
    c('01:694:407', 'A'),            // Biochem (694)
    c('11:216:351', 'A'),            // Ecology (216)
    c('11:216:352', 'A'),            // Ecology lab, 1 cr, LAB
    c('01:146:472', 'A'),            // Dev Bio
    c('01:694:408', 'A'),            // Mol Bio
    c('01:146:245', 'A'),            // 200-level, 3 cr
  )]);
  // 3+1+4+3+3+1+3+3 = 21 at 300+, plus 3 at 200 level = 24
  assert.equal(check(a, 'Total elective credits').have, 24);
  assert.equal(check(a, 'Credits at 300-400 level').have, 21);
  for (const x of a.electives.checks) assert.equal(x.status, 'done', x.name);
});

test('conflicting courses: Biochem 395 and 407 only count once', () => {
  const a = audit(rules, [...fullCore, term('Fall 2025', c('01:694:395', 'A'), c('01:694:407', 'B'))]);
  assert.equal(a.electives.counted.filter(x => ['01:694:395', '01:694:407'].includes(x.code)).length, 1);
});

test('only two 200-level electives count', () => {
  const a = audit(rules, [...fullCore, term('Fall 2025', c('01:146:245'), c('01:146:270'), c('01:447:245'))]);
  assert.equal(a.electives.counted.filter(x => x.level === 200).length, 2);
  assert.equal(Object.keys(a.electives.notes).length, 1);
});

test('only one research course counts as a lab', () => {
  const a = audit(rules, [...fullCore, term('Fall 2025', c('01:119:307', 'A', 3), c('01:119:406', 'A', 3))]);
  assert.equal(check(a, 'Lab courses (300-400 level)').have, 1);
});

test('out-of-classroom credits cap at 6', () => {
  const a = audit(rules, [...fullCore, term('Fall 2025', c('01:119:307', 'A', 4), c('01:119:406', 'A', 4))]);
  const ooc = a.electives.counted.filter(x => ['01:119:307', '01:119:406'].includes(x.code)).reduce((s, x) => s + x.credits, 0);
  assert.equal(ooc, 6);
});

test('200-level lab (01:694:214) does not count as a lab', () => {
  const a = audit(rules, [...fullCore, term('Fall 2025', c('01:694:214', 'A'))]);
  assert.equal(check(a, 'Lab courses (300-400 level)').have, 0);
});

test('pass/fail electives do not count', () => {
  const a = audit(rules, [...fullCore, term('Fall 2025', c('01:146:474', 'P'))]);
  assert.equal(a.electives.counted.length, 0);
});

test('three D grades in the major triggers a warning', () => {
  const core = JSON.parse(JSON.stringify(fullCore));
  core[0].courses[1].grade = 'D'; core[1].courses[2].grade = 'D'; core[2].courses[0].grade = 'D';
  const a = audit(rules, core);
  assert.equal(a.dGrades.count, 3);
  assert.ok(a.dGrades.over);
  assert.ok(a.warnings.some(w => w.includes('D grades')));
});

test('BioSci GPA below 2.0 triggers a warning', () => {
  const a = audit(rules, [term('Fall 2024', c('01:119:115', 'C'), c('01:119:116', 'D'), c('01:119:117', 'D'), c('01:447:380', 'C'))]);
  // (4*2 + 4*1 + 2*1 + 4*2) / 14 = 22/14 = 1.571
  assert.ok(Math.abs(a.gpa.value - 22 / 14) < 1e-9);
  assert.ok(a.gpa.belowMin);
});

test('orgo lab 01:160:309 is flagged for review, not silently accepted or rejected', () => {
  const a = audit(rules, [term('Spring 2026', c('01:160:309', 'B', 2.5))]);
  assert.equal(slot(a, 'Organic Chemistry Lab').status, 'review');
});

test('life-science course not on the approved list is flagged', () => {
  const a = audit(rules, [term('Fall 2025', c('01:694:381', 'A', 3))]);
  assert.equal(a.electives.unlisted.length, 1);
});

test('unrecognized grade produces a warning', () => {
  const a = audit(rules, [term('Fall 2025', c('01:146:474', 'XQ'))]);
  assert.ok(a.warnings.some(w => w.includes('XQ')));
});

// Real transcript layouts stay on your own computer (fixtures/ is git-ignored), so this test
// only runs where that file exists.
const sampleFile = path.join(__dirname, '..', 'fixtures', 'sample-mbb-major.json');
test('real transcript sample: parser GPA matches the transcript', { skip: !fs.existsSync(sampleFile) && 'no local fixture' }, () => {
  const pages = JSON.parse(fs.readFileSync(sampleFile));
  const parsed = parseTranscript(pages);
  const g = computeGpa(parsed.terms.flatMap(t => t.courses));
  assert.equal(parsed.terms.length, 10);
  assert.equal(g.credits, parsed.reported.cumCredits);
  assert.equal(g.points, parsed.reported.cumPoints);
});

// ---------- Prerequisites from the catalog ----------
const eligible = (a, code) => a.eligibleNext.electives.find(x => x.code === code);

test('General Microbiology is not open until Organic Chemistry I', () => {
  const before = audit(rules, fullCore.slice(0, 2));          // Gen Bio + Gen Chem only
  assert.equal(eligible(before, '01:447:390'), undefined);
  const after = audit(rules, fullCore.slice(0, 3));           // + Orgo I
  assert.ok(eligible(after, '01:447:390'));
});

test('a lab with a corequisite is open, with "take with" the lecture', () => {
  const a = audit(rules, fullCore.slice(0, 2));
  const lab = eligible(a, '01:146:357');                       // Systems Physiology Lab
  assert.ok(lab);
  assert.deepEqual(lab.takeWith, ['01:146:356']);
});

test('upper-level genetics electives need Genetics first', () => {
  const a = audit(rules, fullCore.slice(0, 2));
  assert.equal(eligible(a, '01:447:486'), undefined);
  const b = audit(rules, fullCore.slice(0, 3));                // Genetics is in Fall 2024 term
  assert.ok(eligible(b, '01:447:486'));
});

test('missing prereqs report the shortest route', () => {
  const { buildRecord, prereqsMet } = require('../engine');
  const rec = buildRecord(rules, [term('Fall 2024', c('01:119:115'), c('01:119:116'), c('01:160:161'))]);
  // Systems Physiology: Gen Bio + (161, 162, 171) or (163, 164, 171). Student has 161, so the 161 route is shorter.
  const r = prereqsMet(rules, rec, '01:146:356');
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['01:160:162', '01:160:171']);
});

// ---------- Interests file ----------
test('every course in interests.json is an approved elective in the rules', () => {
  const interests = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'interests.json')));
  const bad = [];
  for (const it of interests.interests) {
    for (const code of [...it.key, ...it.related]) {
      if (!rules.courses[code] || !rules.courses[code].elective) bad.push(`${it.id}: ${code}`);
    }
  }
  assert.deepEqual(bad, []);
});

// ---------- Prerequisite grades (default C or better) ----------
const { prereqsMet, buildRecord, describeMissing } = require('../engine');
const recOf = (...courses) => buildRecord(rules, [term('Fall 2025', ...courses)]);

test('a D in Gen Bio I does not open Gen Bio II (C or better by default)', () => {
  const pm = prereqsMet(rules, recOf(c('01:119:115', 'D')), '01:119:116');
  assert.equal(pm.ok, false);
  assert.deepEqual(pm.missing, ['01:119:115']);
  assert.deepEqual(describeMissing(pm), ['01:119:115 (C or better; has D)']);
});

test('a C in Gen Bio I opens Gen Bio II', () => {
  assert.equal(prereqsMet(rules, recOf(c('01:119:115', 'C')), '01:119:116').ok, true);
});

test('in progress counts, with a note that they need a C or better', () => {
  const pm = prereqsMet(rules, recOf(c('01:119:115', null)), '01:119:116');
  assert.equal(pm.ok, true);
  assert.deepEqual(pm.tentative, [{ code: '01:119:115', need: 'C' }]);
});

test('a course can accept any passing grade (minimum D)', () => {
  const r = JSON.parse(JSON.stringify(rules));
  r.courses['01:119:116'].prereq_min_grade = 'D';
  assert.equal(prereqsMet(r, buildRecord(r, [term('Fall 2025', c('01:119:115', 'D'))]), '01:119:116').ok, true);
});

test('a single prerequisite can need a higher grade', () => {
  const r = JSON.parse(JSON.stringify(rules));
  r.courses['11:680:475'].prereq_min_grades = { '01:447:390': 'B' };
  const rec = buildRecord(r, [term('Fall 2025', c('01:447:390', 'C+'))]);
  const pm = prereqsMet(r, rec, '11:680:475');
  assert.equal(pm.ok, false);
  assert.deepEqual(describeMissing(pm), ['01:447:390 (B or better; has C+)']);
});

test('a passing grade with no grade points (transfer credit) meets the minimum', () => {
  const { buildRecord, prereqsMet } = require('../engine');
  const r = JSON.parse(JSON.stringify(rules));
  r.grade_policy.passing_grades.push('T');
  const rec = buildRecord(r, [{ term: 'Fall', year: 2025, courses: [{ code: '01:119:115', title: 'Gen Bio I', credits: 4, grade: 'T' }] }]);
  assert.equal(prereqsMet(r, rec, '01:119:116').ok, true);
});
