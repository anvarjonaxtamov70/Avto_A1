/* =============================================================
   AVTO A1 — PR avtomatik tekshiruvi
   1) index.html ichidagi barcha inline <script> bloklari sintaksisi
   2) Hech qaysi faylda ochiq (literal) Telegram bot tokeni yo'qligi
   Xato topilsa exit(1) — GitHub'da PR'ga qizil ✗ chiqadi.
   ============================================================= */
const fs = require('fs');
const cp = require('child_process');
const os = require('os');
const path = require('path');

let failed = false;
const fail = (m) => { console.error('❌ ' + m); failed = true; };
const ok = (m) => { console.log('✅ ' + m); };

// ---------- 1) HTML ichidagi inline JS sintaksisi ----------
try {
  const html = fs.readFileSync('index.html', 'utf8');
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m, count = 0, syntaxOk = true;
  while ((m = re.exec(html)) !== null) {
    if (/\bsrc\s*=/.test(m[1] || '')) continue; // tashqi skriptlarni o'tkazib yuboramiz
    const code = m[2];
    const startLine = html.slice(0, m.index).split('\n').length;
    const tmp = path.join(os.tmpdir(), `avto_block_${count}.js`);
    fs.writeFileSync(tmp, code);
    try {
      cp.execSync(`node --check "${tmp}"`, { stdio: 'pipe' });
    } catch (e) {
      syntaxOk = false;
      fail(`JS sintaksis xatosi (index.html, ~${startLine}-qator atrofida):\n${e.stderr.toString()}`);
    }
    count++;
  }
  if (syntaxOk) ok(`index.html: ${count} ta inline <script> bloki sintaktik toza`);
} catch (e) {
  fail('index.html o\'qilmadi: ' + e.message);
}

// ---------- 2) Tracked text secret scanner ----------
try {
  const scanner = require('./secret-scan');
  scanner.selfTest();
  const result = scanner.scanTrackedFiles();
  for (const hit of result.hits) fail('Possible secret [' + hit.rule + '] ' + JSON.stringify(hit.file) + ':' + hit.line);
  if (!result.hits.length) ok('Secret scan: ' + result.textFiles + ' tracked text files clean for configured patterns; ' + result.skipped + ' binary/nonregular files skipped');
} catch (_) {
  fail('Secret scanner or its regression tests failed');
}

// ---------- Yakun ----------
if (failed) {
  console.error('\n🚫 Tekshiruv MUVAFFAQIYATSIZ — yuqoridagi xatolarni tuzating.');
  process.exit(1);
}
console.log('\n🎉 Barcha tekshiruvlar muvaffaqiyatli o\'tdi!');
