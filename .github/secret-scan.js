'use strict';
// Scan all tracked UTF-8 text, including Python, JSON, YAML and source fragments.
// Never print the matching value. Provider-specific formats avoid flagging public Firebase config.
const fs = require('node:fs');
const cp = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');

const rules = [
  ['imgbb-upload-key', /\bIMGBB_API_KEY\s*[:=]\s*["'][A-Za-z0-9_-]{24,}["']/g],
  ['telegram-bot-token', /\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/g],
  ['groq-key', /\bgsk_[A-Za-z0-9]{40,}\b/g],
  ['openai-project-key', /\bsk-(?:proj|svcacct)-[A-Za-z0-9_-]{40,}\b/g],
  ['stripe-live-key', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/g],
  ['google-oauth-token', /\bya29\.[A-Za-z0-9_-]{30,}\b/g],
  ['npm-token', /\bnpm_[A-Za-z0-9]{36,}\b/g],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g],
  ['private-key-material', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:\r?\n|\\r?\\n|\\n)[A-Za-z0-9+/=]{24,}/g],
];

function scanText(content) {
  const hits = [];
  for (const [rule, pattern] of rules) {
    for (const match of content.matchAll(pattern)) {
      hits.push({ rule, line: content.slice(0, match.index).split('\n').length });
    }
  }
  return hits;
}

function isSensitiveFile(file) {
  const name = path.basename(file);
  return (/^\.env(?:\.|$)/.test(name) && !/\.(?:example|sample|template|dist)$/.test(name))
    || /^(?:service[-_]?account|firebase[-_]?adminsdk).*\.json$/i.test(name)
    || /^(?:id_rsa|id_ed25519|id_ecdsa)$/i.test(name);
}

function scanTrackedFiles(root = process.cwd()) {
  const list = cp.execFileSync('git', ['ls-files', '-z', '--cached'], {
    cwd: root, maxBuffer: 16 * 1024 * 1024
  }).toString('utf8').split('\0').filter(Boolean);
  if (!list.length) throw new Error('No tracked files to scan');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const hits = [];
  let textFiles = 0, skipped = 0;
  for (const file of new Set(list)) {
    if (isSensitiveFile(file)) hits.push({ file, rule: 'sensitive-filename', line: 1 });
    const full = path.join(root, file);
    if (!fs.lstatSync(full).isFile()) { skipped++; continue; }
    const bytes = fs.readFileSync(full);
    if (bytes.includes(0)) { skipped++; continue; }
    let content;
    try { content = decoder.decode(bytes); } catch (_) { skipped++; continue; }
    textFiles++;
    for (const hit of scanText(content)) hits.push({ file, ...hit });
  }
  return { textFiles, skipped, hits };
}

function selfTest() {
  const cases = [
    ['imgbb-upload-key', 'IMGBB_API_KEY = ' + '"' + 'A'.repeat(32) + '"'],
    ['telegram-bot-token', '123456789' + ':' + 'A'.repeat(35)],
    ['github-token', 'gh' + 'p_' + 'B'.repeat(36)],
    ['groq-key', 'gs' + 'k_' + 'C'.repeat(45)],
    ['openai-project-key', 'sk-' + 'proj-' + 'D'.repeat(45)],
    ['stripe-live-key', 'sk_' + 'live_' + 'E'.repeat(24)],
    ['google-oauth-token', 'ya' + '29.' + 'F'.repeat(32)],
    ['npm-token', 'npm' + '_' + 'G'.repeat(36)],
    ['slack-token', 'xox' + 'b-' + 'H'.repeat(24)],
    ['private-key-material', '-----BEGIN ' + 'PRIVATE KEY-----\n' + 'I'.repeat(48)],
    ['private-key-material', '-----BEGIN ' + 'RSA PRIVATE KEY-----\\n' + 'J'.repeat(48)]
  ];
  for (const [rule, value] of cases) {
    assert.deepEqual(scanText('prefix\n' + value), [{ rule, line: 2 }]);
  }
  assert.deepEqual(scanText('BOT_TOKEN=replace_me\nGROQ_API_KEY=\n' +
    'apiKey: "AIzaPublicFirebaseClientConfig"\n-----BEGIN PRIVATE KEY-----'), []);
  for (const file of ['bot/.env', 'bot/.env.local', 'service-account.json', 'id_ed25519']) {
    assert.equal(isSensitiveFile(file), true);
  }
  for (const file of ['bot/.env.example', 'package.json', 'database.rules.json']) {
    assert.equal(isSensitiveFile(file), false);
  }
}

module.exports = { scanText, scanTrackedFiles, selfTest };
