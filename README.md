# Biology Advising Tool: engine

Checks a student's courses against the Biological Sciences major rules. No student data is stored anywhere; everything runs in memory.

## Files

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
