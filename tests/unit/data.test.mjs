import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync('data/config.json', 'utf8'));
const data = JSON.parse(readFileSync('data/locations.json', 'utf8'));
const { professors } = JSON.parse(readFileSync('data/professors.json', 'utf8'));
const meta = JSON.parse(readFileSync('data/map-meta.json', 'utf8'));

test('config has hashes, salts, and valid required list', () => {
  assert.match(config.accessCodeHash, /^[0-9a-f]{64}$/);
  assert.match(config.instructorCodeHash, /^[0-9a-f]{64}$/);
  for (const k of ['access', 'token', 'completion', 'alt']) assert.ok(config.salts[k]);
  const ids = data.locations.map((l) => l.id);
  for (const id of config.required) assert.ok(ids.includes(id), id);
  assert.ok(config.required.includes('start'));
  assert.ok(config.baseUrl.endsWith('/'));
  const optional = data.locations.filter((l) => l.tokenHash && !config.required.includes(l.id));
  assert.ok((config.optionalNeeded ?? 0) <= optional.length, 'enough optional stops with QR codes');
});

test('every location is complete and well formed', () => {
  const ids = new Set();
  const buildings = new Set(data.buildings.map((b) => b.id));
  for (const l of data.locations) {
    assert.ok(!ids.has(l.id), `duplicate ${l.id}`);
    ids.add(l.id);
    assert.match(l.id, /^[a-z0-9-]{1,32}$/);
    assert.ok(l.name && l.summary, l.id);
    // null = no QR code made yet; fine for optional stops, never for required ones.
    if (l.tokenHash !== null) assert.match(l.tokenHash, /^[0-9a-f]{64}$/, `${l.id} tokenHash`);
    if (config.required.includes(l.id)) {
      if (l.kind === 'task') assert.ok(professors.length > 0, 'professor task is required but no professors are listed (run add-professor.mjs)');
      else assert.ok(l.tokenHash, `${l.id} is required but has no QR code (run make-qr.mjs)`);
    }
    if (l.noQr) {
      assert.equal(l.tokenHash, null, `${l.id} is information only and must not have a code`);
      assert.ok(!config.required.includes(l.id), `${l.id} is information only and cannot be required`);
    }
    const q = l.noQr ? { prompt: '-', choices: ['-', '-'], answerIndex: 0 } : l.altQuestion;
    assert.ok(q && q.prompt && q.choices.length >= 2 && q.answerIndex < q.choices.length, `${l.id} altQuestion`);
    if (l.kind === 'resource') {
      assert.ok(buildings.has(l.buildingId), `${l.id} building`);
      assert.ok(l.sources.length > 0, `${l.id} sources`);
      assert.match(l.website, /^https:\/\/[a-z0-9.-]*nau\.edu\//, `${l.id} website`);
    }
  }
  const hashes = [...data.locations, ...professors].map((l) => l.tokenHash).filter(Boolean);
  assert.equal(new Set(hashes).size, hashes.length, 'token hashes unique');
});

test('every building with resources has a pin inside the map bounds', () => {
  const [[s, w], [n, e]] = meta.bounds;
  for (const b of data.buildings) {
    if (!data.locations.some((l) => l.buildingId === b.id)) continue;
    assert.ok(b.lat >= s && b.lat <= n && b.lon >= w && b.lon <= e, `${b.name} inside map`);
  }
});

test('every professor entry is complete', () => {
  for (const p of professors) {
    assert.match(p.id, /^[a-z0-9-]{1,32}$/);
    assert.ok(p.name && p.title && Array.isArray(p.facts), p.id);
    assert.match(p.tokenHash, /^[0-9a-f]{64}$/, p.id);
    assert.match(p.source, /^https:\/\/directory\.nau\.edu\//, p.id);
  }
});
