# Biology Advising Tool

Checks a student's courses against the Biological Sciences major rules. No student data is stored anywhere; everything runs in the browser's memory.

## Using it

Open the site (GitHub Pages, see below), drop in an unofficial transcript PDF, and read the audit. The **Prereq map** tab shows every core course and approved elective by prerequisite chain; click a course to see what it needs and what it opens up. With a student loaded, the map colors courses done / in progress / open now / locked. **Try a made-up demo student** shows the page without a real transcript.

The first tile, **Transcript read**, compares the GPA the tool computes with the one printed on the transcript. If it says *Mismatch*, a row was misread; don't trust that audit.

The page's security policy blocks every request to another site, so transcript data can't leave the browser. Only the page's own files and the pdf.js library load.

Opening `index.html` by double-clicking won't load the rules (browsers block that); use the website, or run `npx serve` in this folder and open the address it prints.

### Publishing with GitHub Pages

Repository **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, branch `main`, folder `/ (root)`. The site appears at `https://<user>.github.io/advising/` after a minute.

## Files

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
