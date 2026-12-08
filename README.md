# Biology Advising Tool

Checks a student's courses against the Biological Sciences major rules. No student data is stored anywhere; everything runs in the browser's memory.

## Using it

Open the site (GitHub Pages, see below), drop in an unofficial transcript PDF, and read the audit. The **Prereq map** tab shows every core course and approved elective by prerequisite chain; click a course to see what it needs and what it opens up. With a student loaded, the map colors courses done / in progress / open now / locked. **Try a made-up demo student** shows the page without a real transcript.

The first tile, **Transcript read**, compares the GPA the tool computes with the one printed on the transcript. If it says *Mismatch*, a row was misread; don't trust that audit.

The page's security policy blocks every request to another site, so transcript data can't leave the browser. Only the page's own files and the pdf.js library load.

### Goals and the semester plan

With a student loaded, pick their **goals & interests** (20 career goals and subjects from `interests.json`; picks are kept in memory only). Each goal shows its key electives with the student's status, core-course choices, and courses outside the major they'll need.

The **semester plan** lays out what's left: remaining core requirements, the goals' key electives, and electives chosen to finish the elective rules (matching their interests where possible). Every course comes after its prerequisites and with its corequisites, overlapping courses are planned only once, odd/even-year courses land in the right years, and there's a cap on major courses per semester (default 4). It covers fall and spring only and doesn't know actual offering terms beyond what the rules say. The planner is `planner.js`, tested in `test/planner.test.js`.

The **Prereq map** has three views: *Overview* ("Open now" collapses into one row per subject group; lines appear for the selected course), *Their semester plan*, and *Path to a course* (from the side panel: the quickest route to one course, for the student or from scratch).

### Editing the rules

**Edit the rules →** on the audit page opens `editor.html`. It edits program rules and interests only and never sees student data:

- **Courses:** a minimum grade in prerequisites (C or better unless the course or a single prerequisite says otherwise; set the program default on the Requirements tab), prerequisites and corequisites (as routes: each route is a set of courses that are all required; more routes mean alternatives), flags, notes, and interest tags. "Needs attention" lists electives with no prerequisites entered and courses marked for checking.
- **Interests:** key and related electives, core-course choices, courses outside the major, notes, sources.
- **Requirements:** elective credit rules, distribution groups, grade rules, core requirements, overlapping courses, and a raw JSON view for anything else.
- **Save:** checks everything (errors block saving), lists the changes in plain words, then commits to GitHub with a fine-grained token (Contents: read and write on this repository only; kept in the tab's memory, never stored) or downloads the files.

Unsaved edits are kept as a draft in the browser and offered back when the editor reopens. Every push runs the tests on GitHub (`.github/workflows/tests.yml`); a red ✗ on a commit means a rules change broke something.

Opening `index.html` by double-clicking won't load the rules (browsers block that); use the website, or run `npx serve` in this folder and open the address it prints.

### Publishing with GitHub Pages

Repository **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, branch `main`, folder `/ (root)`. The site appears at `https://<user>.github.io/advising/` after a minute.

## Files

- `editor.html`, `editor.js`, `editor.css`: the rules editor. `rules-model.js` holds its checks and change list (tested in `test/rules-model.test.js`).
- `index.html`, `app.js`, `app.css`: the audit page. `map.js` draws the prereq map; `pdf-text.js` reads the PDF; `demo-student.js` is the made-up example.

- `interests.json`: 20 career goals and subject interests, each with suggested electives, core-course choices and courses outside the major. A draft for advisor review; readable version in `docs/interests.md`. Rebuilt by `tools/build_interests.py`.
- `rules-2026.json`: the program rules (requirements, electives, conflicts, prereqs, grade policy). Entries marked `"verify": true` still need checking. `open_questions` at the bottom lists what to ask.
- `parser.js`: reads the text pdf.js pulls from a Rutgers unofficial transcript and returns terms and courses.
- `engine.js`: the audit. `audit(rules, terms)` returns the core checklist, elective checks, BioSci GPA, D-grade count, warnings, and what the student can take next.
- `report.js`: prints a plain-text audit, for checking results before the real interface exists.
- `test/engine.test.js`: 20 made-up students with hand-worked answers.
- `tools/transcript-inspector.html`: open locally to pull the text out of a transcript PDF (name and ID masked) for checking the parser.

## Student data stays out of this repo

This repository is public. Nothing from a real student goes in it, not even a redacted transcript. `.gitignore` blocks `fixtures/`, `.txt`, `.pdf`, `.csv` and `.xlsx` files. Keep any real transcript samples in a local `fixtures/` folder; the parser test that uses one is skipped when it isn't there.

## Commands

```
node --test                                          # run all test students
node report.js fixtures/<file>.json                  # audit a local sample transcript
```

Run `node --test` after every change to the rules file. If a test fails, either the change broke something or the expected answer needs updating. Decide which before trusting the tool again.

## Built-in safety check

Every transcript prints its own cumulative GPA credits and points. The parser recomputes them from the rows it read; if they don't match, a row was misread and the audit shouldn't be trusted for that student.
