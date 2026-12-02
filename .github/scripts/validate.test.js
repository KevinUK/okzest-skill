const test = require('node:test');
const assert = require('node:assert/strict');
const { validate, parseFrontmatter } = require('./validate.js');

const plugin = (extra = {}) => JSON.stringify({ name: 'okzest', version: '0.1.0', ...extra });
const market = (version) => JSON.stringify({ name: 'okzest', plugins: [{ name: 'okzest', source: './', ...(version ? { version } : {}) }] });
const skill = (folder, fm = `name: ${folder}\ndescription: Does a thing.`) => ({ path: `skills/${folder}/SKILL.md`, content: `---\n${fm}\n---\n\n# Body\n` });

const good = () => [
  { path: '.claude-plugin/plugin.json', content: plugin() },
  { path: '.claude-plugin/marketplace.json', content: market() },
  { path: '.mcp.json', content: '{"mcpServers":{}}' },
  skill('okzest-images'),
];
const withFile = (...extra) => [...good(), ...extra];
const problems = (files) => validate(files).join('\n');

test('a clean repo passes', () => assert.deepEqual(validate(good()), []));

test('a manifest that is not JSON fails', () => {
  const files = good().map((f) => (f.path === '.claude-plugin/plugin.json' ? { ...f, content: '{"name": ' } : f));
  assert.match(problems(files), /plugin\.json is not valid JSON/);
});

test('.mcp.json that is not JSON fails', () => {
  const files = good().map((f) => (f.path === '.mcp.json' ? { ...f, content: 'nope' } : f));
  assert.match(problems(files), /\.mcp\.json is not valid JSON/);
});

test('a missing manifest fails', () => {
  assert.match(problems(good().filter((f) => f.path !== '.claude-plugin/marketplace.json')), /marketplace\.json is missing/);
});

test('a skill needs frontmatter with name and description', () => {
  assert.match(problems(withFile({ path: 'skills/a/SKILL.md', content: '# no frontmatter' })), /skills\/a\/SKILL\.md has no frontmatter/);
  assert.match(problems(withFile(skill('b', 'description: x'))), /skills\/b\/SKILL\.md frontmatter has no name/);
  assert.match(problems(withFile(skill('c', 'name: c'))), /skills\/c\/SKILL\.md frontmatter has no description/);
});

test('the skill name must match its folder', () => {
  assert.match(problems(withFile(skill('d', 'name: other\ndescription: x'))), /name `other` does not match its folder `d`/);
});

test('quoted frontmatter values are read', () => {
  assert.deepEqual(parseFrontmatter('---\nname: "x"\ndescription: \'y z\'\n---\nbody'), { name: 'x', description: 'y z' });
});

test('plugin.json and marketplace.json versions must match when both carry one', () => {
  const files = good().map((f) => (f.path === '.claude-plugin/marketplace.json' ? { ...f, content: market('0.2.0') } : f));
  assert.match(problems(files), /lists `okzest` at version 0\.2\.0 but \.claude-plugin\/plugin\.json is 0\.1\.0/);
  const same = good().map((f) => (f.path === '.claude-plugin/marketplace.json' ? { ...f, content: market('0.1.0') } : f));
  assert.deepEqual(validate(same), []);
});

test('plugin.json needs a version', () => {
  const files = good().map((f) => (f.path === '.claude-plugin/plugin.json' ? { ...f, content: JSON.stringify({ name: 'okzest' }) } : f));
  assert.match(problems(files), /plugin\.json has no version/);
});

test('secret patterns are found, with the line number', () => {
  const token = 'ghp_' + 'a'.repeat(36);
  const key = ['api', 'key'].join('_') + ' = ' + 'Z9'.repeat(15);
  const pem = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
  for (const [text, what] of [[token, /GitHub token/], [key, /key or token assignment/], [pem, /private key block/]]) {
    assert.match(problems(withFile({ path: 'README.md', content: `line one\n${text}\n` })), new RegExp(`README\\.md:2 looks like a secret \\(${what.source}`));
  }
});

test('placeholders and merge-tag text are not secrets', () => {
  const readme = 'Set `"x-api-key": "${user_config.okzest_api_key}"` and use https://api.okzest.com/image/YOUR_ACCOUNT_KEY/YOUR_DESIGN_ID?first_name={{ first_name|default:"there" }}';
  assert.deepEqual(validate(withFile({ path: 'README.md', content: readme })), []);
});
