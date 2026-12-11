// Eligibility rules for the auto-merge-ok workflow in KevinUK/okzest-skill (policy: `auto-merge-policy` document on OKZ-1961,
// built in OKZ-1962; the shape follows .github/scripts/auto-merge-eval.js in KevinUK/OKZest).
// Pure functions only, so they can be tested without GitHub (auto-merge-eval.test.js).
//
// Claude Code users install this plugin straight from `main`, so a merge here is a release. Riker decides the risk
// (`Merge-risk: low` on the current head); the path, manifest and secret rules are the backstop that refuse the dangerous
// changes even when Riker says low.
//
// The rule numbers are the numbers in the policy:
//   1 type   2 scope   3 Riker   4 Jake   5 manifests   6 never auto-merged   7 CI   8 PR state and label

const { findSecret } = require('./secret-patterns.js');

const RULE_NAMES = { 1: 'type', 2: 'scope', 3: 'Riker', 4: 'Jake', 5: 'manifests', 6: 'never auto-merged', 7: 'CI', 8: 'PR state' };

const MAX_FILES = 15;
const MAX_CHANGED_LINES = 400;

const LABEL_AUTO_MERGE = 'auto-merge-ok';

// A sign-off line counts only from the reviewer's own GitHub App login (OKZ-1968). Riker and Jake comment through the
// `okzest-riker` and `okzest-jake` apps, installed on this repo, so a line from KevinUK (or anyone else) is not a sign-off.
// The line is bound to the full head sha, and the comment must have been created at or after the head commit, so an old
// comment cannot be edited or replayed to cover a new push.
const SIGN_OFF_AUTHORS = {
  Riker: ['okzest-riker[bot]'],
  Jake: ['okzest-jake[bot]'],
};

// Sign-off markers are whole comment lines `<Name>: <full 40-char head sha>`.
const marker = (name, sha) => new RegExp(`^\\s*${name}:\\s*${sha}\\s*$`, 'im');
const MERGE_RISK_LINE = /^\s*Merge-risk:\s*(\S+)\s*$/gim;

// PR body must contain a line `Auto-merge: <type> - <reason>`.
const POLICY_TYPES = ['skill', 'docs', 'version'];
const REASON_LINE = new RegExp(`^\\s*Auto-merge:\\s*(${POLICY_TYPES.join('|')})\\s+-\\s+\\S.*$`, 'im');

const PLUGIN_JSON = '.claude-plugin/plugin.json';
const MARKETPLACE_JSON = '.claude-plugin/marketplace.json';

// Paths a PR type may touch (rule 1). Matched case-sensitively, so `Skills/` is not `skills/`.
const SKILL_GLOBS = ['skills/*/SKILL.md', 'skills/*/references/**/*.md'];
const DOCS_GLOBS = ['*.md', 'docs/**/*.md'];
const MANIFEST_GLOBS = [PLUGIN_JSON, MARKETPLACE_JSON];
const TYPE_PATHS = {
  // A new or changed skill may carry its README line and the version bump, as a skill PR does in practice.
  skill: { allowed: [...SKILL_GLOBS, ...DOCS_GLOBS, ...MANIFEST_GLOBS], needs: SKILL_GLOBS, what: 'a skill file, a root `*.md` or a plugin manifest' },
  docs: { allowed: DOCS_GLOBS, needs: DOCS_GLOBS, what: 'a root or `docs/` Markdown file' },
  version: { allowed: MANIFEST_GLOBS, needs: MANIFEST_GLOBS, what: 'a plugin manifest' },
};

// Jake's copy approval: README and the wording people read in the marketplace (rule 4).
const COPY_GLOBS = ['README.md'];

// Never auto-merged, even if Riker says low (rule 6). Matched case-insensitively. `**` crosses folders, `*` does not.
const NEVER_GLOBS = [
  '.github/**',
  '.claude/**',
  '**/.mcp.json',
  '**/LICENSE*',
  '**/LICENCE*',
  '**/AGENTS.md',
  '**/CLAUDE.md',
];
// Keys in a manifest that rule 6 names (rule 5 would refuse any change other than `version` anyway; this gives the reason).
const NEVER_MANIFEST_KEYS = ['userConfig', 'mcpServers', 'source'];

const globCache = new Map();
function globToRegExp(glob, caseInsensitive = false) {
  const key = `${caseInsensitive ? 'i' : 's'}:${glob}`;
  if (!globCache.has(key)) globCache.set(key, buildGlob(glob, caseInsensitive));
  return globCache.get(key);
}

function buildGlob(glob, caseInsensitive) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?'; // `**/` also matches zero folders
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else {
      re += c.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`, caseInsensitive ? 'i' : '');
}

const matchesAny = (p, globs, caseInsensitive = false) => globs.some((g) => globToRegExp(g, caseInsensitive).test(p));
const list = (items) => [...new Set(items)].map((p) => `\`${p}\``).join(', ');

// A rename counts both paths.
const changedPaths = (files) => files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]));
const changedLines = (f) => f.additions + f.deletions;

// Patch lines of one file. `sign` is '+' (added), '-' (removed) or undefined (every line, including context).
const patchLines = (f, sign) =>
  String(f.patch || '')
    .split('\n')
    .filter((l) => !l.startsWith('@@') && (!sign || l.startsWith(sign)))
    .map((l) => (sign ? l.slice(1) : l));

// Added lines of a skill file that would run on a user's machine once merged (rule 6): any frontmatter line that is not
// a plain `name:` or `description:` line (allowed-tools, hooks, quoted or explicit keys, flow mappings, a BOM, ...) or a
// shell injection (!`cmd` or a ```! block). An allowlist, so unusual YAML is refused rather than parsed. Frontmatter is
// the block after line 1 up to the closing `---`; the patch may start mid-file, so lines up to FRONTMATTER_SCAN_LINES
// count as frontmatter until a `---` closes it.
const FRONTMATTER_SCAN_LINES = 40;
const SHELL_INJECTION = /!`|```!/;
const FRONTMATTER_ALLOWED_LINE = /^(?:---\s*|(?:name|description):[ \t]+\S.*)$/;
function skillExecutables(f) {
  const hits = [];
  const isSkillMd = matchesAny(f.filename, ['skills/*/SKILL.md'], true);
  let newLine = 0;
  let inFrontmatter = true;
  for (const l of String(f.patch || '').split('\n')) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
    if (hunk) {
      newLine = Number(hunk[1]) - 1;
      continue;
    }
    if (l.startsWith('-')) continue;
    newLine++;
    const body = l.slice(1);
    const added = l.startsWith('+');
    if (isSkillMd && inFrontmatter && newLine > 1 && /^---\s*$/.test(body)) inFrontmatter = false;
    if (!added) continue;
    if (SHELL_INJECTION.test(body)) hits.push('a shell command line');
    else if (isSkillMd && inFrontmatter && newLine <= FRONTMATTER_SCAN_LINES) {
      if (!FRONTMATTER_ALLOWED_LINE.test(body)) hits.push(`a frontmatter line other than name or description (${JSON.stringify(body.slice(0, 40))})`);
    }
  }
  return [...new Set(hits)];
}

// ----- Manifests (rules 5 and 6) -----

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const semver = (v) => {
  const m = typeof v === 'string' ? SEMVER.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const isGreater = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
};

// Every `version` the manifest carries: the top-level one, and the one on each marketplace entry.
const versionsOf = (m) => ({
  top: m && m.version,
  plugins: m && Array.isArray(m.plugins) ? m.plugins.map((p) => p && p.version) : [],
});

// A copy of the manifest with every version removed, so what is left is what a version bump must not change.
function withoutVersions(m) {
  const copy = JSON.parse(JSON.stringify(m));
  if (copy && typeof copy === 'object') {
    delete copy.version;
    if (Array.isArray(copy.plugins)) for (const p of copy.plugins) if (p && typeof p === 'object') delete p.version;
  }
  return copy;
}

// Dotted paths where two parsed JSON values differ (the first level where they stop matching).
function differences(a, b, at = '') {
  const isObj = (x) => x && typeof x === 'object';
  if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b)) {
    return JSON.stringify(a) === JSON.stringify(b) ? [] : [at || '(root)'];
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap((k) => differences(a[k], b[k], at ? `${at}.${k}` : k));
}

// Problems with one changed manifest, as { rule, message }. `side` is { base, head }: the file text before and after (null = absent).
function manifestProblems(file, side) {
  const out = [];
  const add = (rule, message) => out.push({ rule, message });
  if (!side) return [{ rule: 5, message: `\`${file}\`: the file contents were not supplied, so the change cannot be checked.` }];
  if (side.base === null || side.head === null) {
    return [{ rule: 5, message: `\`${file}\` is ${side.base === null ? 'added' : 'deleted'}; only a \`version\` change to an existing manifest can auto-merge.` }];
  }
  let base;
  let head;
  try {
    base = JSON.parse(side.base);
    head = JSON.parse(side.head);
  } catch (e) {
    return [{ rule: 5, message: `\`${file}\` does not parse as JSON on one side of the diff (${e.message}).` }];
  }
  const diff = differences(withoutVersions(base), withoutVersions(head));
  const named = diff.filter((d) => NEVER_MANIFEST_KEYS.some((k) => d.split('.').includes(k)));
  if (named.length) add(6, `\`${file}\` changes ${list(named)}, which sets the MCP server, its credentials or where the plugin comes from.`);
  const other = diff.filter((d) => !named.includes(d));
  if (other.length) add(5, `\`${file}\` changes more than \`version\`: ${list(other)}.`);

  const before = versionsOf(base);
  const after = versionsOf(head);
  const checkBump = (label, from, to) => {
    if (from === to) return;
    const a = semver(to);
    const b = semver(from);
    if (!a) add(5, `\`${file}\` ${label} \`${to}\` is not \`major.minor.patch\`.`);
    else if (b && !isGreater(a, b)) add(5, `\`${file}\` ${label} goes from \`${from}\` to \`${to}\`, which is not an increase.`);
  };
  checkBump('version', before.top, after.top);
  after.plugins.forEach((v, i) => checkBump(`plugins[${i}].version`, before.plugins[i], v));
  return out;
}

// The text of a manifest `description` changed (people read it in the marketplace, so Jake approves it).
const changesManifestDescription = (f) => [...patchLines(f, '+'), ...patchLines(f, '-')].some((l) => /^\s*"description"\s*:/.test(l));

/**
 * input: {
 *   pr:        { head_sha, head_committed_at (ISO), draft, body, mergeable (true|false|null), mergeable_state, labels: [name] },
 *   files:     [{ filename, previous_filename?, status?, additions, deletions, patch? }],
 *   comments:  [{ user: login, body, created_at (ISO) }],
 *   checks:    [{ name, source, state: 'success'|'failure'|'pending' }]   (own workflow already removed),
 *   manifests: { '<path>': { base: text|null, head: text|null } }  for each changed plugin manifest (base = merge base)
 * }
 * returns {
 *   fail:     [msg]   the PR will not qualify as it stands: strip the label and say why,
 *   wait:     [msg]   not yet, but nothing is wrong (a sign-off or CI still to come): leave it be,
 *   rules:    { 1..8: 'pass' | 'wait' | 'fail' },
 *   eligible: bool
 * }
 */
function evaluate({ pr, files, comments, checks, manifests = {} }) {
  const fail = [];
  const wait = [];
  const status = { 1: 'pass', 2: 'pass', 3: 'pass', 4: 'pass', 5: 'pass', 6: 'pass', 7: 'pass', 8: 'pass' };
  const failRule = (rule, msg) => {
    fail.push(`**Rule ${rule} (${RULE_NAMES[rule]}):** ${msg}`);
    status[rule] = 'fail';
  };
  const waitRule = (rule, msg) => {
    wait.push(`**Rule ${rule} (${RULE_NAMES[rule]}):** ${msg}`);
    if (status[rule] !== 'fail') status[rule] = 'wait';
  };

  const sha = pr.head_sha;
  const committedAt = Date.parse(pr.head_committed_at);

  // A sign-off is a whole comment line for this exact head, from an allowed login, created at or after the head commit.
  const signOffs = (who, name) =>
    comments.filter(
      (c) => SIGN_OFF_AUTHORS[who].includes(c.user) && marker(name, sha).test(c.body || '') && Date.parse(c.created_at) >= committedAt,
    );
  // Same line on this head from an allowed login, but not accepted: say why instead of waiting in silence.
  const staleSignOffs = (who, name) =>
    comments.filter((c) => SIGN_OFF_AUTHORS[who].includes(c.user) && marker(name, sha).test(c.body || '') && !(Date.parse(c.created_at) >= committedAt));

  const paths = changedPaths(files);
  const uniquePaths = [...new Set(paths)];

  // Rule 1: a line naming a type, and the diff has to be what the type says it is.
  const reason = REASON_LINE.exec(pr.body || '');
  if (!reason) {
    failRule(1, `the PR body needs a line \`Auto-merge: <type> - <reason>\`, where type is one of ${POLICY_TYPES.map((t) => `\`${t}\``).join(', ')}.`);
  }
  const type = reason ? reason[1].toLowerCase() : null;
  if (type) {
    const { allowed, needs, what } = TYPE_PATHS[type];
    const off = uniquePaths.filter((p) => !matchesAny(p, allowed));
    if (off.length) failRule(1, `type is \`${type}\` but ${list(off)} is not ${what}.`);
    else if (!uniquePaths.some((p) => matchesAny(p, needs))) failRule(1, `type is \`${type}\` but the diff changes no ${type === 'skill' ? 'skill file' : type === 'docs' ? 'Markdown doc' : 'plugin manifest'}.`);
  }

  // Rule 2: one PR, one issue; at most 15 files and 400 changed lines.
  if (files.length > MAX_FILES) failRule(2, `${files.length} files changed, the limit is ${MAX_FILES}.`);
  const lines = files.reduce((n, f) => n + changedLines(f), 0);
  if (lines > MAX_CHANGED_LINES) failRule(2, `${lines} lines changed (additions + deletions), the limit is ${MAX_CHANGED_LINES}.`);
  // Binary files report 0 changed lines, so they could hide any amount of change: refuse them.
  const empty = files.filter((f) => changedLines(f) === 0 && !f.previous_filename);
  if (empty.length) failRule(2, `${list(empty.map((f) => f.filename))} shows 0 changed lines (binary or mode-only change), so its size can't be checked.`);
  // The content rules read the patch. GitHub leaves it out of a very large diff.
  const unreadable = files.filter((f) => changedLines(f) > 0 && typeof f.patch !== 'string');
  if (unreadable.length) failRule(2, `GitHub did not return the diff of ${list(unreadable.map((f) => f.filename))}, so the content rules can't be checked.`);

  // Rule 3: Riker's risk call, bound to the current head. The Merge-risk line must be in the same comment as the sha.
  const approvals = signOffs('Riker', 'Riker-approved');
  if (!approvals.length) {
    const stale = staleSignOffs('Riker', 'Riker-approved');
    waitRule(
      3,
      stale.length
        ? `Riker's \`Riker-approved: ${sha}\` comment was created before the head commit (${pr.head_committed_at}), so it does not count. Riker needs to sign off again.`
        : `waiting for a comment from Riker with the lines \`Riker-approved: ${sha}\` and \`Merge-risk: low\`.`,
    );
  } else {
    const risks = [...approvals[approvals.length - 1].body.matchAll(MERGE_RISK_LINE)].map((m) => m[1].toLowerCase());
    if (risks.some((r) => r !== 'low')) failRule(3, `Riker's call on this head is \`Merge-risk: ${risks.find((r) => r !== 'low')}\`, so a person decides.`);
    else if (!risks.length) waitRule(3, "Riker's comment for this head has no `Merge-risk: low` line.");
  }

  // Rule 4: README, or a manifest description, needs Jake's approval of this head.
  const copyFiles = files.filter(
    (f) => changedPaths([f]).some((p) => matchesAny(p, COPY_GLOBS)) || (matchesAny(f.filename, MANIFEST_GLOBS) && changesManifestDescription(f)),
  );
  if (copyFiles.length && !signOffs('Jake', 'Copy-approved').length) {
    const stale = staleSignOffs('Jake', 'Copy-approved');
    waitRule(
      4,
      stale.length
        ? `Jake's \`Copy-approved: ${sha}\` comment was created before the head commit (${pr.head_committed_at}), so it does not count. Jake needs to approve again.`
        : `${list(copyFiles.map((f) => f.filename))} is text people read, so it needs a comment line \`Copy-approved: ${sha}\` from Jake.`,
    );
  }

  // Rule 5: a manifest may change only its version. Rule 6 takes the keys it names (userConfig, mcpServers, source).
  for (const f of files.filter((x) => matchesAny(x.filename, MANIFEST_GLOBS) || (x.previous_filename && matchesAny(x.previous_filename, MANIFEST_GLOBS)))) {
    if (f.previous_filename) {
      failRule(5, `\`${f.previous_filename}\` is renamed to \`${f.filename}\`; a manifest cannot move.`);
      continue;
    }
    for (const p of manifestProblems(f.filename, manifests[f.filename])) failRule(p.rule, p.message);
  }

  // Rule 6: never auto-merged, even if Riker says low.
  const never = paths.filter((p) => matchesAny(p, NEVER_GLOBS, true));
  if (never.length) failRule(6, `${list(never)} is a build, agent, MCP, licence or instruction file, which only Kevin merges.`);
  const deleted = files.filter((f) => matchesAny(f.previous_filename || f.filename, ['skills/**'], true) && (f.status === 'removed' || f.previous_filename));
  if (deleted.length) {
    failRule(6, `${list(deleted.map((f) => f.previous_filename || f.filename))} is deleted or renamed away from \`skills/\`; removing a skill waits for Kevin.`);
  }
  const executable = files
    .filter((f) => matchesAny(f.filename, ['skills/**/*.md'], true))
    .map((f) => [f.filename, skillExecutables(f)])
    .filter(([, hits]) => hits.length);
  for (const [name, hits] of executable) {
    failRule(6, `${list([name])} adds ${hits.join(' and ')}, which can run on a user's machine; only Kevin merges that.`);
  }
  const secrets = files.flatMap((f) => patchLines(f, '+').map((l) => [f, findSecret(l)]).filter(([, hit]) => hit));
  if (secrets.length) {
    failRule(6, `${list(secrets.map(([f]) => f.filename))} adds what looks like a key or token (${[...new Set(secrets.map(([, hit]) => hit))].join(', ')}).`);
  }

  // Rule 7: CI green. The `validate` check from GitHub Actions must have reported on this head, and nothing may be failing.
  const failed = checks.filter((c) => c.state === 'failure');
  const pending = checks.filter((c) => c.state === 'pending');
  if (failed.length) failRule(7, `failing: ${failed.map((c) => `\`${c.name}\``).join(', ')}.`);
  if (pending.length) waitRule(7, `still running: ${pending.map((c) => `\`${c.name}\``).join(', ')}.`);
  if (!checks.some((c) => c.name === 'validate' && c.source === 'github-actions')) waitRule(7, 'the `validate` check has not reported on this head yet.');

  // Rule 8: not a draft, mergeable, labelled.
  if (pr.draft) waitRule(8, 'the PR is a draft.');
  if (pr.mergeable === false || pr.mergeable_state === 'dirty') {
    failRule(8, 'the PR has merge conflicts.');
  } else if (pr.mergeable_state === 'blocked' || pr.mergeable_state === 'behind') {
    // Blocked can be a required check or review still to come, so it is not a hard failure.
    waitRule(8, `GitHub reports the PR as \`${pr.mergeable_state}\`.`);
  } else if (pr.mergeable === null || pr.mergeable_state === 'unknown') {
    waitRule(8, 'GitHub has not worked out mergeability yet.');
  } else if (!['clean', 'has_hooks', 'unstable'].includes(pr.mergeable_state)) {
    waitRule(8, `merge state is \`${pr.mergeable_state}\`, expected \`clean\`.`);
  }
  if (!(pr.labels || []).includes(LABEL_AUTO_MERGE)) waitRule(8, `the PR does not have the \`${LABEL_AUTO_MERGE}\` label.`);

  return { fail, wait, rules: status, eligible: fail.length === 0 && wait.length === 0 };
}

// Reduce check runs (Checks API) and commit statuses (Status API) to {name, source, state}.
function normaliseChecks(checkRuns, statuses, ownWorkflowName) {
  const out = [];
  for (const r of checkRuns) {
    if (!r) continue;
    if (r.app && r.app.slug === 'github-actions' && r.name === ownWorkflowName) continue;
    let state = 'pending';
    if (r.status === 'completed') {
      state = ['success', 'neutral', 'skipped'].includes(r.conclusion) ? 'success' : 'failure';
    }
    out.push({ name: r.name, source: r.app ? r.app.slug : 'unknown', state });
  }
  for (const s of statuses) {
    out.push({
      name: s.context,
      source: 'status',
      state: s.state === 'success' ? 'success' : s.state === 'pending' ? 'pending' : 'failure',
    });
  }
  return out;
}

module.exports = {
  evaluate,
  normaliseChecks,
  manifestProblems,
  globToRegExp,
  LABEL_AUTO_MERGE,
  SIGN_OFF_AUTHORS,
  MANIFEST_GLOBS,
  MAX_FILES,
  MAX_CHANGED_LINES,
  POLICY_TYPES,
  RULE_NAMES,
};
