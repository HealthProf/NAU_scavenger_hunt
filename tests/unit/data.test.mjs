import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync('data/config.json', 'utf8'));
const data = JSON.parse(readFileSync('data/locations.json', 'utf8'));
const meta = JSON.parse(readFileSync('data/map-meta.json', 'utf8'));

test('config has hashes, salts, and valid required list', () => {
  assert.match(config.accessCodeHash, /^[0-9a-f]{64}$/);
  assert.match(config.instructorCodeHash, /^[0-9a-f]{64}$/);
  for (const k of ['access', 'token', 'completion', 'alt']) assert.ok(config.salts[k]);
  const ids = data.locations.map((l) => l.id);
  for (const id of config.required) assert.ok(ids.includes(id), id);
  assert.ok(config.required.includes('start'));
  assert.ok(config.baseUrl.endsWith('/'));
});

test('every location is complete and well formed', () => {
  const ids = new Set();
  const buildings = new Set(data.buildings.map((b) => b.id));
  for (const l of data.locations) {
    assert.ok(!ids.has(l.id), `duplicate ${l.id}`);
    ids.add(l.id);
    assert.match(l.id, /^[a-z0-9-]{1,32}$/);
    assert.ok(l.name && l.summary, l.id);
    assert.match(l.tokenHash, /^[0-9a-f]{64}$/, `${l.id} tokenHash (run make-qr.mjs)`);
    const q = l.altQuestion;
    assert.ok(q && q.prompt && q.choices.length >= 2 && q.answerIndex < q.choices.length, `${l.id} altQuestion`);
    if (l.kind === 'resource') {
      assert.ok(buildings.has(l.buildingId), `${l.id} building`);
      assert.ok(l.sources.length > 0, `${l.id} sources`);
      assert.match(l.website, /^https:\/\/[a-z0-9.-]*nau\.edu\//, `${l.id} website`);
    }
  }
  const hashes = data.locations.map((l) => l.tokenHash);
  assert.equal(new Set(hashes).size, hashes.length, 'token hashes unique');
});

test('every building with resources has a pin inside the map bounds', () => {
  const [[s, w], [n, e]] = meta.bounds;
  for (const b of data.buildings) {
    if (!data.locations.some((l) => l.buildingId === b.id)) continue;
    assert.ok(b.lat >= s && b.lat <= n && b.lon >= w && b.lon <= e, `${b.name} inside map`);
  }
});
