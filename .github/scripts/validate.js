// The `validate` check (auto-merge policy rule 7). Pure checks over {path, content} files so they can be tested without a checkout
// (validate.test.js). Run in CI as `node .github/scripts/validate.js`: prints one line per problem and exits 1 if there are any.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { findSecret } = require('./secret-patterns.js');

const PLUGIN_JSON = '.claude-plugin/plugin.json';
const MARKETPLACE_JSON = '.claude-plugin/marketplace.json';
const JSON_FILES = [PLUGIN_JSON, MARKETPLACE_JSON, '.mcp.json'];

const find = (files, p) => files.find((f) => f.path === p);

function parseJson(file) {
  try {
    return { value: JSON.parse(file.content) };
  } catch (e) {
    return { error: `${file.path} is not valid JSON: ${e.message}` };
  }
}

// Top-level `key: value` lines between the opening and closing `---`. A value may be quoted. Null when there is no frontmatter.
function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\s*(\r?\n|$)/.exec(text);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    out[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

function checkJson(files) {
  const problems = [];
  const parsed = {};
  for (const p of JSON_FILES) {
    const f = find(files, p);
    if (!f) continue;
    const r = parseJson(f);
    if (r.error) problems.push(r.error);
    else parsed[p] = r.value;
  }
  for (const p of [PLUGIN_JSON, MARKETPLACE_JSON]) if (!find(files, p)) problems.push(`${p} is missing`);
  return { problems, parsed };
}

function checkSkills(files) {
  const problems = [];
  const skills = files.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f.path));
  if (!skills.length) problems.push('no skills/<name>/SKILL.md found');
  for (const f of skills) {
    const folder = f.path.split('/')[1];
    const fm = parseFrontmatter(f.content);
    if (!fm) {
      problems.push(`${f.path} has no frontmatter (a block between two --- lines at the top)`);
      continue;
    }
    if (!fm.name) problems.push(`${f.path} frontmatter has no name`);
    else if (fm.name !== folder) problems.push(`${f.path} frontmatter name \`${fm.name}\` does not match its folder \`${folder}\``);
    if (!fm.description) problems.push(`${f.path} frontmatter has no description`);
  }
  return problems;
}

// plugin.json and the marketplace entry for the same plugin must carry the same version. The marketplace entry may leave it out.
function checkVersions(parsed) {
  const plugin = parsed[PLUGIN_JSON];
  const market = parsed[MARKETPLACE_JSON];
  if (!plugin || !market) return [];
  const problems = [];
  if (!plugin.version) problems.push(`${PLUGIN_JSON} has no version`);
  for (const entry of Array.isArray(market.plugins) ? market.plugins : []) {
    if (entry.name === plugin.name && entry.version !== undefined && entry.version !== plugin.version) {
      problems.push(`${MARKETPLACE_JSON} lists \`${entry.name}\` at version ${entry.version} but ${PLUGIN_JSON} is ${plugin.version}`);
    }
  }
  return problems;
}

function checkSecrets(files) {
  const problems = [];
  for (const f of files) {
    f.content.split(/\r?\n/).forEach((line, i) => {
      const what = findSecret(line);
      if (what) problems.push(`${f.path}:${i + 1} looks like a secret (${what})`);
    });
  }
  return problems;
}

function validate(files) {
  const json = checkJson(files);
  return [...json.problems, ...checkSkills(files), ...checkVersions(json.parsed), ...checkSecrets(files)];
}

// Tracked text files of a checkout. Binary files (a NUL byte) are skipped.
function readTrackedFiles(root) {
  const names = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const files = [];
  for (const name of names) {
    const buf = fs.readFileSync(path.join(root, name));
    if (!buf.includes(0)) files.push({ path: name, content: buf.toString('utf8') });
  }
  return files;
}

if (require.main === module) {
  const problems = validate(readTrackedFiles(process.cwd()));
  for (const p of problems) console.log(`::error::${p}`);
  console.log(problems.length ? `validate: ${problems.length} problem(s)` : 'validate: ok');
  process.exit(problems.length ? 1 : 0);
}

module.exports = { validate, parseFrontmatter, checkJson, checkSkills, checkVersions, checkSecrets };
