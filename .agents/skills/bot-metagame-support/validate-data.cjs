'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..', '..');
const collections = ['abilities', 'items', 'spreads', 'moves', 'teraTypes', 'teamMates', 'checksAndCounters'];
const named = value => typeof value === 'string' && value.trim().length > 0;
const number = value => typeof value === 'number' && Number.isFinite(value);

function readJson(filename) {
  try {
    return { value: JSON.parse(fs.readFileSync(filename, 'utf8')) };
  } catch (error) {
    return { error: error.code === 'ENOENT' ? 'missing' : `unreadable or invalid JSON: ${error.message}` };
  }
}

function validateSnapshots(dataRoot, generation, meta) {
  const result = {};
  for (const type of ['usage', 'leads', 'moveset']) {
    const filename = path.join(dataRoot, 'smogon-stats', generation, meta, `${type}-${generation}${meta}.json`);
    const { value, error } = readJson(filename);
    if (error) {
      result[type] = { status: error, file: filename };
      continue;
    }

    const entries = type === 'moveset' ? value : value?.data?.rows;
    if (!Array.isArray(entries) || entries.length === 0) {
      result[type] = { status: 'empty or invalid collection', file: filename };
      continue;
    }

    const invalid = entries.reduce((count, entry) => {
      if (type !== 'moveset') {
        const valid = Array.isArray(entry) && named(entry[1]) &&
          (type === 'usage' ? number(entry[0]) && number(entry[2]) : number(entry[4]));
        return count + Number(!valid);
      }

      const valid = entry && named(entry.name) && collections.every(key =>
        Array.isArray(entry[key]) && entry[key].every(item =>
          item && named(item.name) && (key === 'checksAndCounters'
            ? number(item.kOed) && number(item.switchedOut)
            : number(item.percentage))
        )
      );
      return count + Number(!valid);
    }, 0);
    result[type] = { status: invalid ? 'invalid entries' : 'ok', file: filename, entries: entries.length, invalid };
  }
  return result;
}

function loadTeamResolver() {
  const ts = require('typescript');
  require.extensions['.ts'] = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      fileName: filename,
    }).outputText;
    module._compile(output, filename);
  };
  const { FormatCatalog } = require(path.join(root, 'src', 'smogon', 'formatCatalog.ts'));
  const { VgcTeams } = require(path.join(root, 'src', 'vgc', 'vgcTeams.ts'));
  if (typeof VgcTeams.prototype.getMetaFromFilename !== 'function')
    throw new Error('VGC team filename resolver changed; inspect vgcTeams.ts before continuing.');
  return { FormatCatalog, resolve: filename => VgcTeams.prototype.getMetaFromFilename(filename) };
}

function validateTeams(dataRoot, generation, meta, catalog, resolve) {
  const season = catalog.EnabledVgcSeasons.find(entry => entry.gen === generation && entry.meta === meta);
  if (!season)
    return { status: 'unknown: no exact enabled VGC catalog entry' };

  const directory = path.join(dataRoot, 'vgc-teams');
  let filenames;
  try {
    filenames = fs.readdirSync(directory).filter(name => /^vgcteams-.+\.json$/i.test(name)).sort();
  } catch (error) {
    return { status: `unreadable team directory: ${error.message}` };
  }

  const matches = [];
  for (const filename of filenames) {
    let resolved;
    try {
      resolved = resolve(filename);
    } catch (error) {
      return { status: `filename resolution failed for ${filename}: ${error.message}` };
    }
    if (resolved === meta)
      matches.push(filename);
  }
  if (!matches.length)
    return { status: 'unavailable: no matching file' };

  const filename = path.join(directory, matches[matches.length - 1]);
  const { value, error } = readJson(filename);
  if (error)
    return { status: error, file: filename };
  if (!Array.isArray(value))
    return { status: 'invalid team collection', file: filename };

  let incomplete = 0;
  let invalid = 0;
  let usable = 0;
  for (const team of value) {
    if (!team || !Array.isArray(team.members)) {
      invalid++;
      continue;
    }
    if (team.members.length !== 6) {
      incomplete++;
      continue;
    }
    if (!named(team.teamId) || typeof team.date !== 'string' ||
        !team.members.every(member => member && named(member.name) &&
          Array.isArray(member.moves) && member.moves.every(named))) {
      invalid++;
      continue;
    }
    usable++;
  }
  return {
    status: invalid ? 'invalid entries' : usable ? 'available' : 'unavailable: no usable teams',
    file: filename, entries: value.length, usable, incomplete, invalid, matchingFiles: matches,
  };
}

function main(args) {
  if (args.length !== 2 || !/^gen\d+$/.test(args[0]) || !/^[a-z0-9]+$/.test(args[1]))
    throw new Error('Usage: node validate-data.cjs <exact-generation> <exact-meta>');

  const [generation, meta] = args;
  const dataRoot = path.join(root, 'data');
  const snapshots = validateSnapshots(dataRoot, generation, meta);
  const output = { generation, meta, snapshots };
  if (meta.includes('vgc')) {
    const { FormatCatalog, resolve } = loadTeamResolver();
    output.teams = validateTeams(dataRoot, generation, meta, FormatCatalog, resolve);
  }
  console.log(JSON.stringify(output, null, 2));
  if (Object.values(snapshots).some(item => item.status !== 'ok') ||
      (output.teams && !output.teams.status.startsWith('available') &&
       !output.teams.status.startsWith('unavailable')))
    process.exitCode = 1;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validateSnapshots, validateTeams, loadTeamResolver };
