"""Builds interests.json: career goals and subject interests, each with the Biological Sciences
electives that suit it ("key" = strongly suggested, "related" = worth a look), plus core-course
choices and courses outside the major that the goal needs.

Draft by Claude, 2026-12-07, from the sources listed on each interest. Meant to be corrected
by an advisor (later, in the rules editor). Run: python3 tools/build_interests.py
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rules = json.load(open(os.path.join(ROOT, 'rules-2026.json')))

def c(short):
    """'146:356' -> '01:146:356'; SEBS subjects get 11:; full codes pass through."""
    if short.count(':') == 2: return short
    subj = short.split(':')[0]
    sebs = {'115', '216', '067', '126', '370', '375', '628', '680', '709', '776'}
    return ('11:' if subj in sebs else '01:') + short
def L(s): return [c(x) for x in s.split()]

HPO = 'https://hpo.rutgers.edu/'
I = []
def add(id, name, kind, blurb, key, related, core_choices=(), outside=(), notes=(), sources=()):
    I.append(dict(id=id, name=name, kind=kind, description=blurb, key=L(key), related=L(related),
                  core_choices=list(core_choices), outside_major=list(outside), notes=list(notes), sources=list(sources)))

# ---------------- Career goals ----------------
add('med-dent', 'Medicine & dentistry (MD, DO, DMD)', 'career',
    'Medical and dental school. The MCAT covers biochemistry, psychology and sociology on top of the major\'s core.',
    key='694:395 694:407 146:356 146:357 447:390 146:474',
    related='694:408 146:322 377:223 146:456 146:245 146:447 447:356 447:392 146:328 067:490 146:472 709:400 694:313 115:301 115:313',
    core_choices=['Take Organic Chemistry II (01:160:308); don\'t use the substitution', 'Basic Statistics for Research (01:960:401) for the second math course'],
    outside=[{'code': '01:830:101', 'title': 'General Psychology', 'why': 'MCAT behavioral sciences section'},
             {'code': '01:920:101', 'title': 'Introduction to Sociology', 'why': 'MCAT behavioral sciences section', 'verify': True}],
    notes=['Only one biochemistry course counts (01:694:395 or 407); either covers the MCAT\'s biochemistry content',
           'Dental schools commonly also expect microbiology and anatomy/physiology'],
    sources=[HPO, 'https://www.brandeis.edu/academic-services/pre-health-advising/prepare/guides/2025/pre-med-planning-guide-2026.docx.pdf'])

add('pa', 'Physician assistant', 'career',
    'PA programs want anatomy, physiology, microbiology and biochemistry, plus extra upper-level biology.',
    key='377:223 146:356 447:390 694:395 694:407',
    related='377:224 146:357 067:300 680:390 146:322 146:474 447:392 067:490 146:456',
    core_choices=['Basic Statistics for Research (01:960:401) for the second math course'],
    outside=[{'code': '01:830:101', 'title': 'General Psychology', 'why': 'Common PA prerequisite'},
             {'code': None, 'title': 'Medical terminology course', 'why': 'Recommended by the Rutgers HPO for pre-PA'}],
    notes=['Rutgers SHP PA program: Human Anatomy (01:377:223), Physiology (01:146:356 or 11:067:300), General Microbiology (01:447:390 or 11:680:390), biochemistry, plus at least 6 more upper-level biology credits'],
    sources=['https://hpo.rutgers.edu/special-programs/academic-programs/ba-ms-physician-assistant', 'https://hpo.rutgers.edu/faqs/faqs-for-post-bacc-students'])

add('pt-ot', 'Physical & occupational therapy', 'career',
    'DPT and OT programs center on anatomy, physiology and exercise science, plus psychology.',
    key='377:223 377:224 146:356 146:357 377:370 377:371',
    related='146:245 146:447 146:456 146:322 067:391',
    core_choices=['Basic Statistics for Research (01:960:401) for the second math course', 'Physics with labs (01:750:203-206) is usually required; the major already includes it'],
    outside=[{'code': '01:830:101', 'title': 'General Psychology', 'why': 'Required by most DPT/OT programs'},
             {'code': '01:830:271', 'title': 'Developmental Psychology', 'why': 'Often required or recommended', 'verify': True},
             {'code': '01:830:340', 'title': 'Abnormal Psychology', 'why': 'Often required or recommended', 'verify': True}],
    notes=['Rutgers\' own DPT 4+2.5 pathway runs through the Exercise Science major; Biology majors apply to DPT programs through PTCAS'],
    sources=['https://rudpt43.rutgers.edu/', 'https://shp.rutgers.edu/doctor-of-physical-therapy'])

add('vet', 'Veterinary medicine', 'career',
    'Vet school: animal biology, microbiology, upper-level biochemistry, and both semesters of organic chemistry.',
    key='067:327 067:300 067:391 067:404 447:390 694:407 115:403 370:406',
    related='694:395 067:450 146:474 447:392 146:328 216:441 216:325 067:490 680:390 067:492 115:404',
    core_choices=['Take Organic Chemistry II (01:160:308): required for pre-vet'],
    outside=[{'code': '11:067:142', 'title': 'Animal Science', 'why': 'Gateway to the Animal Science pre-vet courses', 'verify': True},
             {'code': '11:067:330', 'title': 'Animal Nutrition', 'why': 'Part of Rutgers\' pre-vet option; many vet schools want animal nutrition'},
             {'code': '11:067:331', 'title': 'Animal Nutrition Laboratory', 'why': 'Goes with 11:067:330'}],
    notes=['Most Rutgers pre-vet students are Animal Science majors, but any major works if the vet-school prerequisites are done', 'Animal experience hours matter as much as courses'],
    sources=['https://animalsciences.rutgers.edu/undergraduate/vet.html', 'https://catalogs.rutgers.edu/generated/nb-ug_2224/pg806.html'])

add('pharmacy', 'Pharmacy (PharmD)', 'career',
    'PharmD programs want anatomy & physiology, microbiology, biochemistry, statistics and economics.',
    key='146:356 377:223 447:390 694:395 694:407',
    related='146:357 146:474 115:422 447:345 694:408 067:491 115:301',
    core_choices=['Basic Statistics for Research (01:960:401) for the second math course'],
    outside=[{'code': '01:220:102', 'title': 'Introduction to Microeconomics', 'why': 'Rutgers PharmD prerequisite', 'verify': True}],
    notes=['Rutgers lets Systems Physiology (01:146:356) stand in for Human Anatomy & Physiology in the PharmD prerequisites',
           'Rutgers\' PharmD is a 0-6 program; Biology majors usually apply as transfers or after graduating, so check the Ernest Mario School\'s current rules'],
    sources=['https://newbrunswick-undergrad-25-26.catalogs.rutgers.edu/pages/clMviJDWA3xqB4ezrcyU', 'https://pharmacy.rutgers.edu/pharmd-preprofessional-requirements/'])

add('genetic-counseling', 'Genetic counseling', 'career',
    'Master\'s programs in genetic counseling look for human and medical genetics, statistics, psychology and counseling experience.',
    key='447:354 447:451 447:245 447:484 447:356',
    related='447:302 447:370 447:460 694:408 115:423 146:474',
    core_choices=['Basic Statistics for Research (01:960:401) for the second math course'],
    outside=[{'code': '01:830:101', 'title': 'General Psychology', 'why': 'Required by Rutgers\' Genetic Counseling Certificate and most programs'}],
    notes=['Rutgers\' Genetic Counseling Certificate (with the 01:447:488 rotation) is only open to Genetics majors', 'Crisis-hotline volunteering is expected for applicants'],
    sources=['https://genetics.rutgers.edu/academics/undergraduate/certificates/genetic-counseling'])

add('research', 'Research & graduate school (PhD)', 'career',
    'Lab experience is what counts most; take research courses early and consider honors.',
    key='119:307 119:308 119:406 119:407 119:408 119:409 694:315 447:315 447:465',
    related='694:408 694:412 694:413 146:471 447:302 115:413 115:414 694:214 694:215 694:316 119:201 119:202 146:350',
    core_choices=['Calculus II (01:640:136) or statistics; quantitative skills help in any PhD program'],
    notes=['Research courses need a 2.8 GPA; only one research course counts as a lab, and out-of-classroom credit caps at 6'],
    sources=['https://biology.rutgers.edu/academics/undergraduate/research'])

add('biotech', 'Biotech & pharmaceutical industry', 'career',
    'Hands-on molecular techniques, genetics and data skills; internships open doors.',
    key='126:427 126:481 126:482 694:408 447:345 694:412 126:444',
    related='126:383 115:413 115:414 067:430 694:390 680:494 119:205 16:137:653 16:137:654 16:137:655 115:404',
    notes=['An internship (01:119:205) or the MBS externship counts toward the major (up to 3 credits)'],
    sources=['https://biology.rutgers.edu/internships-and-careers', 'https://biology.rutgers.edu/academics/undergraduate/research'])

add('public-health', 'Public health & epidemiology', 'career',
    'Infectious disease, environmental health and statistics; Rutgers has a BA/MPH pathway.',
    key='447:390 447:392 447:356 680:475',
    related='146:474 146:328 709:400 709:401 115:422 370:406 126:407 447:354 216:451',
    core_choices=['Basic Statistics for Research (01:960:401) for the second math course'],
    notes=['Rutgers School of Public Health offers a BA/MPH program for undergraduates'],
    sources=['https://biology.rutgers.edu/internships-and-careers'])

add('forensics', 'Forensic science', 'career',
    'Forensic Science I and II (Criminal Justice) plus supporting biology.',
    key='202:351 202:352 370:414',
    related='115:422 146:322 377:223 694:408 447:302',
    outside=[{'code': '01:202:201', 'title': 'Introduction to Criminal Justice', 'why': 'Prerequisite for 01:202:351'},
             {'code': '01:202:205', 'title': 'Criminal Procedure', 'why': 'Prerequisite for 01:202:351'}],
    sources=['https://crimjust.rutgers.edu/academics/program-info/courses-syllabi/course-descriptions/course-descriptions/197-01-202-351-forensic-science-i'])

add('teaching', 'Teaching (high school biology)', 'career',
    'Breadth across cell, genetics, evolution, ecology and physiology; Rutgers has a 5-year BA/MS with teacher certification.',
    key='146:270 216:251 216:351 216:352 146:356',
    related='146:245 694:395 216:240 776:382 447:390 447:356',
    notes=['Spreading electives across all four distribution groups is good preparation for teaching the whole curriculum', 'Rutgers Graduate School of Education: 5-year BA/MS/teacher certification program'],
    sources=['https://biology.rutgers.edu/internships-and-careers'])

# ---------------- Subject interests ----------------
add('neuro', 'Neuroscience & behavior', 'subject', 'How nervous systems work, from synapses to behavior.',
    key='146:245 146:445 146:447 146:465 447:484 447:460',
    related='146:295 146:356 216:441 216:240 216:269 067:410')
add('micro', 'Microbiology & infectious disease', 'subject', 'Bacteria, viruses and parasites, and how they cause disease.',
    key='447:390 680:390 447:392 680:490 680:475 126:407',
    related='146:328 146:329 680:480 680:481 680:491 680:492 680:494 375:411 375:312 146:474')
add('immuno-cancer', 'Immunology & cancer biology', 'subject', 'The immune system and how cells go wrong.',
    key='146:474 146:475 146:476 447:245 694:492',
    related='694:411 694:413 146:473 067:490 447:356')
add('molecular', 'Molecular & cell biology, genetics', 'subject', 'Genes, proteins and cells: how they work and are regulated.',
    key='146:270 694:408 694:411 694:413 146:473 146:481 447:451',
    related='694:412 146:471 447:370 146:472 126:481 126:482 115:423 447:352 447:486 447:470 694:421 067:492 146:350')
add('computational', 'Computational biology & bioinformatics', 'subject', 'Analyzing biological data with code and statistics.',
    key='447:302 447:303 694:390 126:383 447:203',
    related='447:451 115:423 680:480 447:352',
    core_choices=['Calculus II (01:640:136) or Basic Statistics (01:960:401); statistics is the more useful of the two here'],
    outside=[{'code': '01:198:111', 'title': 'Introduction to Computer Science', 'why': 'Programming foundation', 'verify': True}],
    notes=['The Genetics department\'s Certificate in Computational Genetics is open to Genetics majors only'],
    sources=['https://catalogs.rutgers.edu/generated/nb-ug_current/pg431.html'])
add('ecology', 'Ecology, evolution & conservation', 'subject', 'Populations, ecosystems, evolution and protecting them.',
    key='216:351 216:352 216:251 216:317 216:451 216:464 216:487',
    related='216:332 447:352 447:486 216:269 370:320 375:453 216:411 447:470')
add('marine', 'Marine & aquatic biology', 'subject', 'Ocean and freshwater life.',
    key='628:321 628:462 216:324',
    related='216:351 216:325 216:464',
    outside=[{'code': '11:628:320', 'title': 'Dynamics of Marine Ecosystems', 'why': 'Prerequisite for 11:628:462 (outside the approved elective list)'}])
add('plant', 'Plant biology & agriculture', 'subject', 'Plant physiology, pathology, ecology and plant biotech.',
    key='776:382 776:302 776:311 216:332 216:411 216:412 776:452 126:413',
    related='776:405 375:453 370:380 370:381')
add('zoology', 'Animals & zoology (incl. insects)', 'subject', 'Animal diversity, anatomy and behavior.',
    key='216:323 216:324 216:325 216:441 370:381 067:391',
    related='628:321 216:240 216:269 216:360 370:403 370:320 067:327')

# ---------------- checks ----------------
problems = []
for it in I:
    for code in it['key'] + it['related']:
        if code not in rules['courses']: problems.append(f"{it['id']}: {code} not in rules")
        elif not rules['courses'][code].get('elective'): problems.append(f"{it['id']}: {code} is not an approved elective")
    dup = set(it['key']) & set(it['related'])
    if dup: problems.append(f"{it['id']}: in both key and related: {dup}")
if problems:
    raise SystemExit('\n'.join(problems))

out = {
    '_about': {
        'what': 'Career goals and subject interests for advising. "key" = strongly suggested electives, "related" = worth a look. Course codes must exist in the rules file.',
        'status': 'Draft by Claude (2026-12-07) from the listed sources; needs an advisor\'s review. Entries with "verify": true are course numbers not confirmed from a Rutgers source.',
        'version': '2026-12-07 draft 1',
    },
    'interests': I,
}
json.dump(out, open(os.path.join(ROOT, 'interests.json'), 'w'), indent=2)

# Readable version for review
md = ['# Interests: draft for review', '',
      'Generated from `interests.json` by `tools/build_interests.py`. **Key** = strongly suggested electives, *related* = worth a look. Items marked (verify) are course numbers not confirmed from a Rutgers source.', '']
name = lambda code: f"{code} {rules['courses'][code]['title']}"
for kind, title in [('career', 'Career goals'), ('subject', 'Subject interests')]:
    md.append(f'## {title}'); md.append('')
    for it in [x for x in I if x['kind'] == kind]:
        md.append(f"### {it['name']}"); md.append(''); md.append(it['description']); md.append('')
        md.append('**Key:** ' + '; '.join(name(x) for x in it['key'])); md.append('')
        md.append('*Related:* ' + '; '.join(name(x) for x in it['related'])); md.append('')
        if it['core_choices']: md.append('**Core choices:** ' + '; '.join(it['core_choices'])); md.append('')
        if it['outside_major']:
            md.append('**Outside the major:** ' + '; '.join(f"{o['code'] or ''} {o['title']}{' (verify)' if o.get('verify') else ''}: {o['why']}".strip() for o in it['outside_major'])); md.append('')
        for n in it['notes']: md.append(f'- {n}')
        if it['notes']: md.append('')
        if it['sources']: md.append('Sources: ' + ', '.join(it['sources'])); md.append('')
os.makedirs(os.path.join(ROOT, 'docs'), exist_ok=True)
open(os.path.join(ROOT, 'docs', 'interests.md'), 'w').write('\n'.join(md))

tagged = {x for it in I for x in it['key'] + it['related']}
electives = {k for k, v in rules['courses'].items() if v.get('elective')}
print(f"{len(I)} interests ({sum(i['kind']=='career' for i in I)} careers, {sum(i['kind']=='subject' for i in I)} subjects)")
print(f"electives tagged: {len(tagged & electives)} of {len(electives)}")
print('untagged:', sorted(electives - tagged))
