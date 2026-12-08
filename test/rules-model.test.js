// Tests for the rules editor's checks and change list.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { validate, diff, commitMessage, describeRoutes, splitRoutes } = require('../rules-model');

const load = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f)));
const rules = load('rules-2026.json');
const interests = load('interests.json');
const copy = x => JSON.parse(JSON.stringify(x));

test('the current rules and interests have no errors', () => {
  const { errors } = validate(rules, interests);
  assert.deepEqual(errors, []);
});

test('an empty route is an error', () => {
  const r = copy(rules); r.courses['01:146:465'].prereqs = [[]];
  assert.ok(validate(r, interests).errors.some(e => e.includes('route 1 is empty')));
});

test('a badly typed course number is an error', () => {
  const r = copy(rules); r.courses['01:146:465'].prereqs = [['146:245']];
  assert.ok(validate(r, interests).errors.some(e => e.includes("isn't a course number")));
});

test('a prerequisite outside the rules is only a warning', () => {
  const r = copy(rules); r.courses['01:146:465'].prereqs = [['01:830:101']];
  const v = validate(r, interests);
  assert.deepEqual(v.errors, []);
  assert.ok(v.warnings.some(w => w.includes('01:830:101')));
});

test('a prerequisite loop is an error', () => {
  const r = copy(rules); r.courses['01:119:115'].prereqs = [['01:146:270']];   // 270 needs 115
  assert.ok(validate(r, interests).errors.some(e => e.startsWith('Prerequisite loop')));
});

test('an interest pointing at an unknown course is an error', () => {
  const i = copy(interests); i.interests[0].key.push('01:999:999');
  assert.ok(validate(rules, i).errors.some(e => e.includes('01:999:999')));
});

test('a course both key and related is an error', () => {
  const i = copy(interests); i.interests[0].related.push(i.interests[0].key[0]);
  assert.ok(validate(rules, i).errors.some(e => e.includes('both key and related')));
});

test('diff lists changed prereqs, added tags and requirement changes in plain words', () => {
  const r = copy(rules), i = copy(interests);
  r.courses['01:146:465'].prereqs = [['01:146:245']];
  r.elective_requirements.min_total_credits = 27;
  i.interests.find(x => x.id === 'neuro').related.push('01:146:322');
  const d = diff(rules, r, interests, i);
  assert.ok(d.some(x => x.what === '01:146:465' && x.detail === 'prerequisites'));
  assert.ok(d.some(x => x.what === 'elective requirements'));
  assert.ok(d.some(x => x.file === 'interests' && x.detail.includes('01:146:322 added as related')));
  assert.ok(commitMessage(d, 'rules').startsWith('Rules: 01:146:465'));
});

test('no changes, empty diff', () => {
  assert.deepEqual(diff(rules, copy(rules), interests, copy(interests)), []);
});

test('routes are described as "all of" plus "one of"', () => {
  const routes = [['A', 'B', 'C'], ['A', 'B', 'D']];
  assert.deepEqual(splitRoutes(routes), { all: ['A', 'B'], oneOf: [['C'], ['D']] });
  assert.equal(describeRoutes(routes), 'All of A + B, plus one of C  OR  D');
  assert.equal(describeRoutes([['X']]), 'X');
});
