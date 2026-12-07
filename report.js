// Plain-text report of an audit, for checking the engine before the real UI exists.
// Usage: node report.js <fixture.json> [rules.json]
const fs = require('fs');
const { parseTranscript, computeGpa } = require('./parser');
const { audit } = require('./engine');

const mark = s => ({ done: '[x]', in_progress: '[~]', missing: '[ ]', review: '[?]' }[s] || '[ ]');

function report(rules, pages) {
  const parsed = parseTranscript(pages);
  const all = parsed.terms.flatMap(t => t.courses);
  const check = computeGpa(all);
  const lines = [];
  const p = s => lines.push(s);
  const rep = parsed.reported;
  const ok = rep.cumAvg == null || Math.abs(check.gpa - rep.cumAvg) < 0.0015;
  p(`PARSE CHECK: computed GPA ${check.gpa?.toFixed(3)} on ${check.credits} cr vs transcript ${rep.cumAvg ?? '?'} -> ${ok ? 'OK' : 'MISMATCH, a row was probably misread'}`);
  p('');
  const a = audit(rules, parsed.terms);
  p(`ENTRY (Gen Bio I & II, ${a.entry.minGrade} or better): ${mark(a.entry.status)} ` + a.entry.courses.map(c => `${c.code} ${c.grade ?? c.status}`).join(', '));
  p('');
  p('CORE');
  for (const r of a.core) for (const s of r.slots) {
    p(`  ${mark(s.status)} ${r.id} ${s.name}` + (s.courses.length ? `: ${s.courses.map(c => `${c.code} ${c.grade ?? '(in progress)'}`).join(' + ')}` : '') +
      (s.note ? `\n        ? ${s.note}` : '') + (s.status === 'missing' && s.substitution ? `\n        (substitution possible: ${s.substitution})` : ''));
  }
  p('');
  p('LIFE SCIENCE ELECTIVES');
  for (const c of a.electives.checks) p(`  ${mark(c.status)} ${c.name}: ${c.have}${c.withInProgress !== c.have ? ` (+${c.withInProgress - c.have} in progress)` : ''} of ${c.need} ${c.unit}`);
  p('  Counted:');
  for (const c of a.electives.counted) p(`     ${c.code} ${String(c.title).padEnd(36)} ${String(c.credits).padStart(3)} cr  ${c.grade ?? '(in progress)'}${c.lab ? '  LAB' : ''}${c.experiential ? '  EXP/LAB' : ''}`);
  for (const [code, msgs] of Object.entries(a.electives.notes)) p(`     ! ${code}: ${msgs.join('; ')}`);
  if (a.electives.unlisted.length) {
    p('  Life-science courses NOT on the approved list (ask whether they can count):');
    for (const c of a.electives.unlisted) p(`     ${c.code} ${c.title} (${c.credits} cr, ${c.grade ?? 'in progress'})`);
  }
  p('');
  p(`BIOSCI GPA: ${a.gpa.value?.toFixed(3)} on ${a.gpa.credits} credits (min ${a.gpa.min})`);
  p(`D GRADES IN MAJOR: ${a.dGrades.count} of max ${a.dGrades.max}`);
  if (a.warnings.length) { p(''); p('WARNINGS'); a.warnings.forEach(w => p('  ! ' + w)); }
  p('');
  p('CAN TAKE NEXT');
  const coreReady = a.eligibleNext.core.filter(o => o.courses.every(c => c.ok));
  for (const o of coreReady) p(`  core: ${o.requirement}: ${o.courses.map(c => `${c.code} ${c.title ?? ''}`.trim()).join(' + ')}`);
  for (const o of a.eligibleNext.core.filter(o => !o.courses.every(c => c.ok)))
    p(`  not yet: ${o.requirement}: ${o.courses.map(c => c.ok ? c.code : `${c.code} (needs ${c.missing.join(', ')})`).join(' + ')}`);
  if (a.eligibleNext.unmetElectiveChecks.length) {
    p(`  electives still needed for: ${a.eligibleNext.unmetElectiveChecks.join('; ')}`);
    for (const need of a.eligibleNext.unmetElectiveChecks.filter(n => n.startsWith('Distribution') || n.startsWith('Lab'))) {
      const opts = a.eligibleNext.electives.filter(c => c.fills.includes(need));
      const multi = opts.filter(c => c.fills.length >= 4);
      p(`  for ${need}: ${opts.length} open` + (multi.length ? `; also count toward lab + 300-level: ${multi.slice(0, 4).map(c => c.code + ' ' + c.title).join(', ')}` : ''));
    }
  }
  return lines.join('\n');
}

if (require.main === module) {
  const pages = JSON.parse(fs.readFileSync(process.argv[2]));
  const rules = JSON.parse(fs.readFileSync(process.argv[3] || __dirname + '/rules-2026.json'));
  console.log(report(rules, pages));
}
module.exports = { report };
