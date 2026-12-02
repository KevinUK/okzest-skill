// Patterns for things that look like a key or token. Shared by validate.js (whole repo, rule 7)
// and auto-merge-eval.js (added lines of a PR, rule 6). Each pattern is written so it cannot match its own source line.
const SECRET_PATTERNS = [
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['AWS access key id', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Anthropic or OpenAI key', /\bsk-(ant-)?[A-Za-z0-9_-]{32,}/],
  ['Stripe key', /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9]{16,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._~+/-]{24,}=*/],
  ['key in a URL', /[?&](api[_-]?key|access[_-]?token|token|key|secret)=[A-Za-z0-9_\-+/%.]{24,}/i],
  ['key or token assignment', /\b(api[_-]?key|secret|token|passw(or)?d)\b["']?\s*[:=]\s*["']?[A-Za-z0-9_\-+/]{24,}/i],
];

// Name of the first pattern that matches `text`, or null.
function findSecret(text) {
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) return name;
  return null;
}

module.exports = { SECRET_PATTERNS, findSecret };
