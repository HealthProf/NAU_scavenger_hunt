import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sha256Hex, base32, normName, normAccess, normCode, formatToken, randomToken,
  accessHash, tokenHash, completionCode, altUnlockCode, parseScan,
} from '../../js/hash.js';

const config = { courseName: 'HS-200', term: 'Test', salts: { access: 'A', token: 'T', completion: 'C', alt: 'L' } };

test('sha256Hex matches known vector', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('base32 uses Crockford alphabet', () => {
  assert.equal(base32(new Uint8Array([0, 0])), '0000');
  assert.equal(base32(new Uint8Array([255])), 'ZW');
});

test('normName trims, collapses, lowercases, strips accents', () => {
  assert.equal(normName('  José   GARCÍA '), 'jose garcia');
});

test('normAccess and normCode are forgiving', () => {
  assert.equal(normAccess('hs200-trial'), 'HS200TRIAL');
  assert.equal(normCode('abco-ilu1'), 'ABC0111');
});

test('formatToken groups 10-char tokens', () => {
  assert.equal(formatToken('ABCD123XYZ'), 'ABCD-123-XYZ');
});

test('randomToken has the requested length and alphabet', () => {
  const t = randomToken(10);
  assert.equal(t.length, 10);
  assert.match(t, /^[0-9A-HJKMNP-TV-Z]{10}$/);
});

test('access and token hashes ignore formatting differences', async () => {
  assert.equal(await accessHash('s', 'HS200-TRIAL'), await accessHash('s', 'hs200 trial'));
  assert.equal(await tokenHash('s', 'ABCD-123-XYZ'), await tokenHash('s', 'abcd123xyz'));
  assert.notEqual(await tokenHash('s', 'ABCD123XYZ'), await tokenHash('s2', 'ABCD123XYZ'));
});

test('completion code depends on name and route, not name formatting', async () => {
  const a = await completionCode(config, 'Pat Lee', 'qr');
  assert.equal(a.length, 8);
  assert.equal(a, await completionCode(config, '  pat   LEE', 'qr'));
  assert.notEqual(a, await completionCode(config, 'Pat Lee', 'alt'));
  assert.notEqual(a, await completionCode(config, 'Pat Li', 'qr'));
});

test('alt unlock code is name-bound', async () => {
  const a = await altUnlockCode(config, 'Pat Lee');
  assert.equal(a.length, 6);
  assert.notEqual(a, await altUnlockCode(config, 'Sam Lee'));
});

test('parseScan reads URLs, bare tokens, and test codes', () => {
  assert.deepEqual(parseScan('https://x.github.io/q/#s=ABCD123XYZ'), { type: 'token', value: 'ABCD123XYZ' });
  assert.deepEqual(parseScan('#s=abcd123xyz'), { type: 'token', value: 'ABCD123XYZ' });
  assert.deepEqual(parseScan('ABCD-123-XYZ'), { type: 'token', value: 'ABCD123XYZ' });
  assert.deepEqual(parseScan('https://x.github.io/q/#t=camera'), { type: 'test', value: 'camera' });
  assert.equal(parseScan('https://example.com/'), null);
  assert.equal(parseScan('#/map'), null);
  assert.equal(parseScan('#/scan'), null);
  assert.equal(parseScan(''), null);
});
