// Rutgers unofficial transcript parser.
// Input: pages of pdf.js text items [{ s, x, y }] (y counts up from the bottom of the page).
// Output: { terms: [{ term, year, courses: [...] }], reported: { cumCredits, cumPoints, cumAvg } }
//
// Layout (from a real RU-NB transcript, Dec 2026):
//  - Each page has two columns; the right one starts around x = 430.
//  - Reading order is page by page, left column top to bottom, then right column.
//  - A course row: TITLE | SCH | DEPT | CRS | SEC | CRED | (PR) | GRADE, with column
//    positions that are the same in both columns once you subtract the column offset.

const COLUMN_SPLIT = 420;          // x at which the right column starts
const RIGHT_OFFSET = 420;          // right column positions = left positions + 420
const ROW_TOLERANCE = 3;           // items within this many units of y are one row

// Positions relative to the column's left edge (left column values)
const F = { sch: 188, dept: 210, crs: 237, sec: 291, cred: 318, grade: 372 };
const near = (x, target, tol = 12) => Math.abs(x - target) <= tol;

const GRADE_POINTS = { 'A': 4, 'B+': 3.5, 'B': 3, 'C+': 2.5, 'C': 2, 'D': 1, 'F': 0 };

function groupRows(items) {
  const rows = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find(r => Math.abs(r.y - it.y) <= ROW_TOLERANCE);
    if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] });
  }
  rows.forEach(r => r.items.sort((a, b) => a.x - b.x));
  return rows.sort((a, b) => b.y - a.y);
}

function parseCourseRow(items) {
  // Expect three number tokens at SCH / DEPT / CRS positions
  const at = pos => items.find(i => near(i.x, pos));
  const sch = at(F.sch), dept = at(F.dept), crs = at(F.crs);
  if (!sch || !dept || !crs) return null;
  if (!/^\d{2}$/.test(sch.s) || !/^\d{3}$/.test(dept.s) || !/^\d{3}$/.test(crs.s)) return null;
  const title = items.filter(i => i.x < F.sch - 10).map(i => i.s).join(' ').trim();
  const sec = at(F.sec);
  const cred = items.find(i => i.x > F.sec + 10 && i.x < F.grade - 20 && /^\d+(\.\d+)?$/.test(i.s));
  const grade = items.find(i => i.x >= F.grade - 30);
  return {
    code: `${sch.s}:${dept.s}:${crs.s}`,
    title,
    section: sec ? sec.s : null,
    credits: cred ? parseFloat(cred.s) : null,
    grade: grade ? grade.s.trim() : null,          // null = in progress / not yet graded
  };
}

const TERM_RE = /^(Fall|Spring|Summer|Winter)\s+(\d{4})\b/;

function parseTranscript(pages) {
  const terms = [];
  const reported = {};
  for (const page of pages) {
    for (const side of ['left', 'right']) {
      const offset = side === 'left' ? 0 : RIGHT_OFFSET;
      const colItems = page.items
        .filter(i => side === 'left' ? i.x < COLUMN_SPLIT : i.x >= COLUMN_SPLIT)
        .map(i => ({ ...i, x: i.x - offset }));
      let current = null;
      for (const row of groupRows(colItems)) {
        const text = row.items.map(i => i.s).join(' ').replace(/\s+/g, ' ').trim();
        const t = text.match(TERM_RE);
        if (t) { current = { term: t[1], year: +t[2], courses: [] }; terms.push(current); continue; }
        const course = parseCourseRow(row.items);
        if (course) { (current || (current = { term: '?', year: 0, courses: [] }, terms.push(current), current)).courses.push(course); continue; }
        let m;
        if ((m = text.match(/LAST TERM CUMULATIVE CREDITS IN GPA:\s*([\d.]+)/))) reported.cumCredits = +m[1];
        if ((m = text.match(/LAST TERM CUMULATIVE POINTS IN GPA:\s*([\d.]+)/))) reported.cumPoints = +m[1];
        if ((m = text.match(/CUMULATIVE AVG:\s*([\d.]+)/))) reported.cumAvg = +m[1]; // last one wins
      }
    }
  }
  return { terms, reported };
}

// Overall GPA from parsed courses, used as a checksum against the transcript's own numbers.
function computeGpa(courses) {
  let credits = 0, points = 0;
  for (const c of courses) {
    if (c.grade in GRADE_POINTS && c.credits) { credits += c.credits; points += c.credits * GRADE_POINTS[c.grade]; }
  }
  return { credits, points, gpa: credits ? points / credits : null };
}

const parserApi = { parseTranscript, computeGpa, GRADE_POINTS };
if (typeof module !== 'undefined') module.exports = parserApi;
if (typeof window !== 'undefined') window.TranscriptParser = parserApi;
