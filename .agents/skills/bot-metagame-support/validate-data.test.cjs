'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { validateSnapshots, validateTeams, loadTeamResolver } = require('./validate-data.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'metagame-validation-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function writeJson(filename, value) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, JSON.stringify(value));
}

test('validates every snapshot entry and reports missing or malformed files', t => {
  const root = fixture(t);
  const directory = path.join(root, 'smogon-stats', 'gen9', 'ou');
  const filename = type => path.join(directory, `${type}-gen9ou.json`);
  const moveset = {
    name: 'Example', abilities: [], items: [], spreads: [], moves: [],
    teraTypes: [], teamMates: [], checksAndCounters: [{ name: 'Counter', kOed: 10, switchedOut: 20 }],
  };
  writeJson(filename('usage'), { data: { rows: [[1, 'Example', 12.5]] } });
  writeJson(filename('leads'), { data: { rows: [[1, 'Example', 12.5, 100, 10]] } });
  writeJson(filename('moveset'), [moveset]);
  assert.deepEqual(Object.values(validateSnapshots(root, 'gen9', 'ou')).map(item => item.status), ['ok', 'ok', 'ok']);

  writeJson(filename('usage'), { data: { rows: [[1, 'Example', 12.5], [2, '', 'bad']] } });
  writeJson(filename('moveset'), [{ ...moveset, moves: [{ name: 'Move', percentage: 'bad' }] }]);
  fs.writeFileSync(filename('leads'), '{');
  const invalid = validateSnapshots(root, 'gen9', 'ou');
  assert.equal(invalid.usage.invalid, 1);
  assert.match(invalid.leads.status, /invalid JSON/);
  assert.equal(invalid.moveset.invalid, 1);
  fs.unlinkSync(filename('leads'));
  assert.equal(validateSnapshots(root, 'gen9', 'ou').leads.status, 'missing');
  writeJson(filename('usage'), { data: { rows: [] } });
  assert.equal(validateSnapshots(root, 'gen9', 'ou').usage.status, 'empty or invalid collection');
});

test('resolves team filenames with the checkout and respects loader ordering', t => {
  const root = fixture(t);
  const { FormatCatalog, resolve } = loadTeamResolver();
  const season = FormatCatalog.EnabledVgcSeasons.find(entry => entry.isChampions && entry.regulation === 'regmc');
  assert.ok(season);
  const dir = path.join(root, 'vgc-teams');
  const validTeam = { teamId: 'id', date: '2026-01-01', members: Array.from({ length: 6 }, () => ({ name: 'Example', moves: [] })) };
  writeJson(path.join(dir, 'vgcteams-regmc.json'), [validTeam]);
  writeJson(path.join(dir, 'vgcteams-vgcregmc.json'), [validTeam, { ...validTeam, members: [] }]);
  const result = validateTeams(root, season.gen, season.meta, FormatCatalog, resolve);
  assert.equal(result.status, 'available');
  assert.equal(path.basename(result.file), 'vgcteams-vgcregmc.json');
  assert.equal(result.usable, 1);
  assert.equal(result.incomplete, 1);
  assert.equal(validateTeams(root, 'gen8', season.meta, FormatCatalog, resolve).status, 'unknown: no exact enabled VGC catalog entry');

  writeJson(path.join(dir, 'vgcteams-vgcregmc.json'), [{ ...validTeam, members: [{ name: '' }, ...validTeam.members.slice(1)] }]);
  assert.equal(validateTeams(root, season.gen, season.meta, FormatCatalog, resolve).status, 'invalid entries');
  writeJson(path.join(dir, 'vgcteams-vgcregmc.json'), [{ ...validTeam, teamId: '' }]);
  assert.equal(validateTeams(root, season.gen, season.meta, FormatCatalog, resolve).status, 'invalid entries');
  writeJson(path.join(dir, 'vgcteams-unknown.json'), []);
  assert.match(validateTeams(root, season.gen, season.meta, FormatCatalog, resolve).status, /filename resolution failed/);
});
