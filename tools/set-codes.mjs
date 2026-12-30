#!/usr/bin/env node
// Sets course access code, instructor code, term, and required stops in
// data/config.json. Only SHA-256 hashes of codes are stored.
//
// Usage examples:
//   node tools/set-codes.mjs --access "AXE-TRIAL" --instructor "SECRET-123" --term "Spring 2027"
//   node tools/set-codes.mjs --required start,chs,lwc,asc
//   node tools/set-codes.mjs --required all
//   node tools/set-codes.mjs --optional 3   (certificate also needs any 3 non-required stops)
//   node tools/set-codes.mjs --new-salts   (invalidates ALL old QR codes, completion codes, alt codes)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { accessHash, randomSalt } from '../js/hash.js';

const CONFIG = 'data/config.json';
const LOCATIONS = 'data/locations.json';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

const config = existsSync(CONFIG)
  ? JSON.parse(readFileSync(CONFIG, 'utf8'))
  : {
      courseName: 'HS-200',
      term: 'Faculty Trial',
      baseUrl: 'https://healthprof.github.io/NAU_scavenger_hunt/',
      accessCodeHash: '',
      instructorCodeHash: '',
      salts: {},
      required: ['start'],
      mapMeta: 'data/map-meta.json',
    };

if (arg('new-salts') || !config.salts || !config.salts.access) {
  config.salts = { access: randomSalt(), token: randomSalt(), completion: randomSalt(), alt: randomSalt() };
  console.log('New salts generated. Re-run make-qr.mjs and re-set codes: old QR, completion, and alt codes no longer work.');
}

const access = arg('access');
if (typeof access === 'string') {
  config.accessCodeHash = await accessHash(config.salts.access, access);
  console.log('Access code set.');
}
const instructor = arg('instructor');
if (typeof instructor === 'string') {
  config.instructorCodeHash = await accessHash(config.salts.access, instructor);
  console.log('Instructor code set.');
}
const term = arg('term');
if (typeof term === 'string') config.term = term;
const course = arg('course');
if (typeof course === 'string') config.courseName = course;
const base = arg('base-url');
if (typeof base === 'string') config.baseUrl = base.endsWith('/') ? base : base + '/';

const required = arg('required');
if (typeof required === 'string') {
  const ids = JSON.parse(readFileSync(LOCATIONS, 'utf8')).locations.filter((l) => !l.noQr).map((l) => l.id);
  const list = required === 'all' ? ids : required.split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = list.filter((id) => !ids.includes(id));
  if (unknown.length) {
    console.error('Unknown or information-only location ids:', unknown.join(', '), '\nValid:', ids.join(', '));
    process.exit(1);
  }
  if (!list.includes('start')) list.unshift('start');
  config.required = list;
  console.log('Required stops:', list.join(', '));
}

const optional = arg('optional');
if (optional !== undefined) config.optionalNeeded = Number(optional);
const pool = JSON.parse(readFileSync(LOCATIONS, 'utf8')).locations.filter((l) => !l.noQr && !config.required.includes(l.id)).length;
if (!Number.isInteger(config.optionalNeeded ?? 0) || (config.optionalNeeded ?? 0) < 0 || (config.optionalNeeded ?? 0) > pool) {
  console.error(`--optional must be a whole number from 0 to ${pool} (the number of optional stops that have QR codes).`);
  process.exit(1);
}
console.log(`Optional stops needed: ${config.optionalNeeded ?? 0} (of ${pool})`);

writeFileSync(CONFIG, JSON.stringify(config, null, 2) + '\n');
console.log(`Wrote ${CONFIG}`);
