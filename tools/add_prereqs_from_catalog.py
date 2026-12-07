"""Adds prerequisites/corequisites from the Rutgers NB undergraduate catalog (current edition,
pages fetched 2026-12-07) to rules-2026.json.

Notation in this script: "A B | C" means (A and B) or C. Short codes: "115" = 01:119:115 etc.
prereqs: must be done (or in progress, when planning next semester) before the course.
coreqs: "pre- or corequisite": may be taken in the same semester.
"""
import json, itertools, sys

PATH = sys.argv[1]
SRC = 'Rutgers NB undergraduate catalog (current edition), fetched 2026-12-07'

SHORT = {'115': '01:119:115', '116': '01:119:116', '117': '01:119:117'}
def code(t):
    if t in SHORT: return SHORT[t]
    parts = t.split(':')
    if len(parts) == 2:  # e.g. 160:307 -> SAS 01 unless a known SEBS subject
        sebs = {'115', '216', '067', '126', '370', '375', '628', '680', '709', '776'}
        return ('11:' if parts[0] in sebs else '01:') + t
    return t
def P(s):
    if s is None: return None
    s = s.strip()
    if not s: return []
    return [[code(t) for t in opt.split()] for opt in s.split('|')]
def product(*groups):
    """AND of several OR-groups -> OR of AND-sets"""
    return [sum(combo, []) for combo in itertools.product(*[P(g) for g in groups])]

GENBIO = '115 116'
GENCHEM = '115 116 160:161 160:162 160:171 | 115 116 160:163 160:164 160:171'

D = {
  # ---- Cell Biology & Neuroscience 146 ----
  '01:146:245': dict(pre=GENBIO), '01:146:270': dict(pre=GENBIO), '01:146:295': dict(pre=GENBIO),
  '01:146:322': dict(pre='146:270 | 146:295'),
  '01:146:328': dict(pre=GENBIO), '01:146:329': dict(pre='', co='146:328'),
  '01:146:356': dict(pre=GENCHEM), '01:146:357': dict(pre='', co='146:356'),
  '01:146:445': dict(pre='146:245 146:270'), '01:146:447': dict(pre='146:245 146:270', note='Seniors only (department site)'),
  '01:146:456': dict(pre='146:356'),
  '01:146:471': dict(pre='146:470', note='Or permission of instructor'),
  '01:146:472': dict(pre='146:270 | 447:380 | 447:384'),
  '01:146:474': dict(pre='115 116 447:380 | 115 116 447:384', note='01:447:390 recommended'),
  '01:146:475': dict(pre='', co='146:474'),
  '01:146:481': dict(pre='146:270', src='CBN department course descriptions'),
  # ---- Genetics 447 ----
  '01:447:203': dict(pre='115', co='116', note='Honors students; first year'),
  '01:447:245': dict(pre=GENBIO),
  '01:447:302': dict(pre='447:380 | 447:384'), '01:447:303': dict(pre='447:380 | 447:384'),
  '01:447:315': dict(pre='115 116 117 160:161 160:162 160:171 | 115 116 117 160:163 160:164 160:171'),
  '01:447:352': dict(pre='447:380 | 447:384'), '01:447:354': dict(pre='447:380 | 447:384'),
  '01:447:356': dict(pre_and=['447:380 | 447:384', '960:401 | 960:212']),
  '01:447:370': dict(pre='447:380 | 447:384'),
  '01:447:380': dict(pre='115 116 160:161 160:162 | 115 116 160:163 160:164'),
  '01:447:390': dict(pre='115 116 117 160:161 160:162 160:171 160:307 | 115 116 117 160:161 160:162 160:171 160:315',
                     note='Catalog text reads "305-307 or 315"; Biology site says Orgo I (307)', verify=True),
  '01:447:392': dict(pre='115 116 117 160:161 160:162 160:171 160:307', src='Biology Office of Undergraduate Instruction site'),
  '01:447:451': dict(pre='447:380 | 447:384'), '01:447:460': dict(pre='447:380 | 447:384'),
  '01:447:470': dict(pre='447:380 | 447:384'), '01:447:484': dict(pre='447:380 | 447:384'),
  '01:447:486': dict(pre='447:380 | 447:384'),
  # ---- Molecular Biology & Biochemistry 694 ----
  '01:694:214': dict(pre='160:161 | 160:163', co='160:162 | 160:164', note='First-year students who placed out of General Biology with AP credit'),
  '01:694:215': dict(pre='', note='First-year SAS Honors / Honors College students who placed out of General Biology with AP credit'),
  '01:694:313': dict(pre='', co='694:301 | 694:395', note='Catalog lists 01:694:301; 01:694:395 assumed equivalent', verify=True),
  '01:694:315': dict(pre='115 116 117 160:162 | 115 116 117 160:164', src='Biology Office of Undergraduate Instruction site'),
  '01:694:316': dict(pre='116 160:162 | 116 160:164', note='Special permission; MBB or Genetics majors'),
  '01:694:407': dict(pre='160:307 | 160:315', co='160:308 | 160:316'),
  '01:694:408': dict(pre='694:407 | 694:395 | 694:301 | 115:301 | 115:403', src='Biology Office of Undergraduate Instruction site'),
  '01:694:411': dict(pre='694:407 694:408 | 447:384 447:385 | 115:403 115:404 | 126:481'),
  '01:694:412': dict(pre='694:407 447:380 | 694:407 447:384', co='694:408', note='Or permission of instructor'),
  '01:694:413': dict(pre='694:408 | 146:478 | 447:385'),
  '01:694:421': dict(pre='694:408'),
  '01:694:492': dict(pre='', co='694:407 694:408 | 447:384 447:385 | 115:403 115:404 | 126:481'),
  # ---- SEBS Biochemistry 115 ----
  '11:115:301': dict(pre='160:209 | 160:307 160:308 | 160:315 160:316'),
  '11:115:313': dict(pre='160:209 | 160:307 160:308 | 160:315 160:316', co='115:301 | 115:403'),
  '11:115:403': dict(pre='160:307 160:308 | 160:315 160:316', note='Organic Chemistry with C or better'),
  '11:115:404': dict(pre='115:403'),
  '11:115:413': dict(pre='', co='115:403', note='01:447:380 recommended'),
  '11:115:414': dict(pre='', co='115:404'),
  '11:115:422': dict(pre='115 116 117 160:307 160:308 | 115 116 117 160:315 160:316', co='115:403', note='01:146:356 recommended'),
  '11:115:423': dict(pre='116'),
  # ---- Ecology, Evolution & Natural Resources 216 ----
  '11:216:240': dict(pre='116'), '11:216:251': dict(pre='116'), '11:216:269': dict(pre=GENBIO),
  '11:216:317': dict(pre='116', note='And permission of instructor'),
  '11:216:323': dict(pre='116'), '11:216:324': dict(pre='116'),
  '11:216:325': dict(pre='116 117'), '11:216:332': dict(pre='116 117'),
  '11:216:351': dict(pre='116'), '11:216:352': dict(pre='116', co='216:351', note='01:119:117 may be taken at the same time'),
  '11:216:360': dict(pre='116 117'),
  '11:216:411': dict(pre='116'), '11:216:412': dict(pre='', co='216:411', note='Not on catalog page; lab for 11:216:411', verify=True),
  '11:216:441': dict(pre='116', note='Plus a physiology course, or permission of instructor'),
  '11:216:451': dict(pre='216:351'), '11:216:464': dict(pre='216:351'),
  '11:216:487': dict(pre='216:332 | 216:351'),
  # ---- Animal Science 067 ----
  '11:067:300': dict(pre='115 116 160:161 160:162 160:171'),
  '11:067:327': dict(pre=GENBIO),
  '11:067:391': dict(pre=GENBIO, note='Juniors and seniors only'),
  '11:067:404': dict(pre=GENBIO, note='Seniors only'),
  '11:067:410': dict(pre='', note='Juniors and seniors only'),
  '11:067:430': dict(pre='115 116 117 160:307 160:308', note='Catalog prints "01:119:151-117" (typo); two semesters of organic chemistry', verify=True),
  '11:067:450': dict(pre=GENBIO, note='Juniors and seniors only; physiology and organic chemistry recommended'),
  '11:067:490': dict(pre='067:300 | 146:356'),
  '11:067:491': dict(pre='067:300 | 146:356 | 067:327 | 115:422'),
  '11:067:492': dict(pre='115 116 117 160:307 160:308', note='Or permission of instructor'),
  # ---- Entomology 370: catalog page lists no prerequisites for these ----
  '11:370:320': dict(pre='', verify=True), '11:370:380': dict(pre='', note='Background in genetics, biochemistry, or entomology'),
  '11:370:381': dict(pre='', verify=True), '11:370:403': dict(pre='', verify=True),
  '11:370:406': dict(pre='', verify=True), '11:370:414': dict(pre='', verify=True),
  # ---- Marine Sciences 628 ----
  '11:628:321': dict(pre='116'), '11:628:462': dict(pre='628:320'),
  # ---- Microbiology 680 ----
  '11:680:390': dict(pre='115 116 117 160:161 160:162 160:171 160:307'),
  '11:680:475': dict(pre='680:390 | 447:390 | 680:201', note='C or better in General Microbiology (B or better in 11:680:201)'),
  '11:680:480': dict(pre='447:380 680:390 | 447:380 447:390'),
  '11:680:481': dict(pre_and=['115:403 | 115:301 | 694:301 | 694:407 | 694:395', '680:390 | 447:390'], note='01:694:395 assumed acceptable', verify=True),
  '11:680:491': dict(pre='447:390 | 680:390'),
  '11:680:492': dict(pre='680:491', note='Or equivalent lab experience, with permission'),
  '11:680:494': dict(pre='680:390 | 447:390'),
  # ---- Nutritional Sciences 709 ----
  '11:709:400': dict(pre='115:403 | 115:404 | 694:301 | 694:407 | 694:408 | 115:301', note='C or better'),
  '11:709:401': dict(pre='115:403 | 115:404 | 694:301 | 694:407 | 694:408 | 115:301', note='C or better'),
  # ---- Plant Science 776 ----
  '11:776:302': dict(pre='115'), '11:776:311': dict(pre='', co='776:302'),
  '11:776:382': dict(pre='115 116 117 160:161 160:162 160:171 776:242', note='Organic chemistry recommended'),
  '11:776:405': dict(pre='115 776:242'),
  '11:776:452': dict(pre='115 | 776:210 | 776:211 | 776:242'),
}

rules = json.load(open(PATH))
added = 0
for c, d in D.items():
    entry = rules['courses'].get(c)
    if entry is None:
        print('not in rules, skipped:', c); continue
    entry['prereqs'] = product(*d['pre_and']) if 'pre_and' in d else P(d['pre'])
    if d.get('co'): entry['coreqs'] = P(d['co'])
    if d.get('note'): entry['prereq_note'] = d['note']
    entry['prereq_source'] = d.get('src', SRC)
    if d.get('verify'):
        entry['verify'] = True
    else:
        # The only thing left to verify on these was the prerequisites
        if entry.get('verify') and '_verify_note' not in entry: entry.pop('verify')
    added += 1

rules['_about']['rules_version'] = '2026-12-07 draft 3'
rules['_about']['notes_for_editing'].append(
    'prereqs = list of alternatives, each a list of courses that are all required. coreqs = same shape, but may be taken in the same semester.')
qs = rules['open_questions']
qs.append('Prereqs still assumed (not found in catalog): 11:126 Biotechnology, 11:375 Environmental Science, 01:377 Exercise Science, 01:202 Forensic Science, plus 01:146:350/465/473/476, 01:447:345/465, 01:694:390/395, 11:680:490.')
qs.append('Does 01:694:395 satisfy the biochemistry prerequisite wherever the catalog lists 01:694:301 (e.g. 01:694:313, 11:680:481, 11:709:400)?')
json.dump(rules, open(PATH, 'w'), indent=2)
print('updated', added, 'courses')
