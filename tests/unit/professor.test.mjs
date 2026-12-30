import { test } from 'node:test';
import assert from 'node:assert/strict';
import { professorEntry, clean } from '../../tools/professor-facts.mjs';
import { defaultState, migrate, exportCode, importCode } from '../../js/state.js';

const course = (strm, term, nbr, title) => ({ strm, n__term_descr: term, subject: 'HS', catalog_nbr: ` ${nbr}`, course_title_long: title });
const rec = {
  uid: 'ABC123', fn: 'Robin Pine', rank: 'Lecturer', pronouns: null, building: null, room: null,
  nauEduWorkMail: 'Robin.Pine@nau.edu', naueduworkphone: '+1 928 555-0100',
  jobs: [{ title: 'Lecturer', primaryJob: 'Y', deptDescr: 'Department of Health Sciences' }],
  courses: [course('1261', 'Spring 2026', '100', 'Old Course'), course('1267', 'Fall 2026', '200', 'Healthy Lifestyles'), course('1267', 'Fall 2026', '200', 'Healthy Lifestyles')],
  activities: { degrees: [{ degree: 'M.S.', discipline: 'Biology &amp; Health', granting_institution: 'Example U', year_conferred: 2012 }] },
};

test('directory record becomes short facts from the latest term', () => {
  const e = professorEntry(rec);
  assert.equal(e.id, 'abc123');
  assert.equal(e.phone, '928-555-0100');
  assert.equal(e.office, '');
  assert.deepEqual(e.facts, [
    { label: 'Courses (Fall 2026)', text: 'HS 200: Healthy Lifestyles' },
    { label: 'Education', text: 'M.S. in Biology & Health, Example U' },
  ]);
});

test('office comes from the directory unless given; sparse records work', () => {
  const r = { ...rec, building: 'Student Academic Services', bldg_cd: '060', room: '429' };
  assert.equal(professorEntry(r).office, 'Student Academic Services (Building 60), Room 429');
  assert.equal(professorEntry(r, { office: 'Elsewhere, Room 1' }).office, 'Elsewhere, Room 1');
  assert.deepEqual(professorEntry({ uid: 'x1', givenName: 'A', sn: 'B' }).facts, []);
});

test('clean strips double-escaped HTML', () => {
  assert.equal(clean('&lt;p&gt;Hi&amp;nbsp;&lt;b&gt;there&lt;/b&gt;&lt;/p&gt;'), 'Hi there');
});

test('professors survive backup and old saves/backups still load', () => {
  const s = defaultState();
  s.name = 'Pat';
  s.professors = [{ id: 'abc123', name: 'Robin Pine', at: '2027-01-20T18:00:00.000Z' }];
  assert.deepEqual(importCode(exportCode(s)).professors, s.professors);
  delete s.professors;
  assert.deepEqual(importCode(exportCode(s)).professors, []);
  assert.deepEqual(migrate({ name: 'Pat' }).professors, []);
});
