import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, migrate, exportCode, importCode } from '../../js/state.js';

test('migrate fills missing fields and keeps finds', () => {
  const s = migrate({ name: 'Pat', found: { chs: { at: '2026-01-01T00:00:00.000Z', method: 'qr' } }, avatar: { skin: 4 } });
  assert.equal(s.name, 'Pat');
  assert.equal(s.avatar.skin, 4);
  assert.equal(s.avatar.hat, 0);
  assert.ok(s.found.chs);
  assert.deepEqual(s.kickoffChecks, {});
});

test('migrate handles garbage', () => {
  assert.deepEqual(migrate(null), defaultState());
  assert.deepEqual(migrate('x'), defaultState());
});

test('backup code round-trips name, avatar, finds, route', () => {
  const s = defaultState();
  s.name = 'José García';
  s.unlockedAt = '2026-01-01T00:00:00.000Z';
  s.avatar = { skin: 3, hairStyle: 2, hairColor: 5, shirt: 1, hat: 3 };
  s.found = { start: { at: '2026-01-02T10:15:00.000Z', method: 'qr' }, dr: { at: '2026-01-03T11:00:00.000Z', method: 'alt' } };
  s.altRoute = true;
  const code = exportCode(s);
  assert.match(code, /^NQ1\./);
  const r = importCode(code);
  assert.equal(r.name, 'José García');
  assert.deepEqual(r.avatar, s.avatar);
  assert.equal(r.found.start.at, '2026-01-02T10:15:00.000Z');
  assert.equal(r.found.dr.method, 'alt');
  assert.equal(r.altRoute, true);
  assert.equal(r.backupFoundCount, 2);
});

test('backup code tolerates whitespace and rejects typos', () => {
  const s = defaultState();
  s.name = 'Pat';
  s.found = { chs: { at: '2026-01-02T10:15:00.000Z', method: 'qr' } };
  const code = exportCode(s);
  assert.equal(importCode(`  ${code.slice(0, 10)}\n${code.slice(10)} `).name, 'Pat');
  const broken = code.slice(0, 8) + (code[8] === 'A' ? 'B' : 'A') + code.slice(9);
  assert.throws(() => importCode(broken));
  assert.throws(() => importCode('hello'));
});
