// يستخرج كود قِسمة نفسه من ملف التطبيق ويغلّفه كوحدة تشتغل بدون متصفح.
// ما فيه أي معادلة منسوخة أو معاد كتابتها هنا: الموصّل يحسب ويحفظ بنفس كود التطبيق.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
// النسخة اللي يستخدمها عبدالعزيز (الواجهة الجديدة). لو تغيّر اسم الملف يتغيّر هنا بس
export const APP_FILE = 'qisma-v2.html';
export function build(src = process.env.QISMA_HTML || path.join(here, '..', APP_FILE), outFile = path.join(here, 'src/generated/app.mjs')) {
  const html = readFileSync(src);
  const text = html.toString('utf8');
  const blocks = [...text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (!blocks.length) throw new Error('ما لقيت كود التطبيق في ' + src);
  const pick = (re, name) => { const m = text.match(re); if (!m) throw new Error('ما لقيت ' + name); return m[1]; };
  const cfg = {
    apiKey: pick(/apiKey:\s*"([^"]+)"/, 'apiKey'),
    authDomain: pick(/authDomain:\s*"([^"]+)"/, 'authDomain'),
    projectId: pick(/projectId:\s*"([^"]+)"/, 'projectId'),
    owner: pick(/OWNER_EMAIL='([^']+)'/, 'OWNER_EMAIL').toLowerCase(),
    firebaseJs: pick(/firebasejs\/([\d.]+)\//, 'firebasejs'),
  };
  const out = `// مولَّد من ملف التطبيق — لا تعدّله بيدك (npm run build)
export const APP_SHA256 = ${JSON.stringify(createHash('sha256').update(html).digest('hex'))};
export const APP_FILE = ${JSON.stringify(APP_FILE)};
export const CFG = ${JSON.stringify(cfg)};
export function makeApp(__env) {
  const { window, document, localStorage, navigator, setTimeout, clearTimeout, setInterval, Date, Notification } = __env;
  const firebase = undefined;
${blocks.join('\n')}
  render = function () {};
  return {
    get S() { return S; }, set S(v) { S = v; },
    get modal() { return modal; }, set modal(v) { modal = v; },
    get dialog() { return dialog; }, set dialog(v) { dialog = v; },
    get msg() { return msg; }, set msg(v) { msg = v; },
    get ui() { return ui; },
    set cloudUser(v) { cloudUser = v; },
    get auditKey() { return AUD_Q; },
    blank, migrate, auditReset, recurGen, commit, clearCaches, renderModal, R, unitById, nights, netOf, commDue,
    steps, isDone, checkBooking, stmtDataFor, monthOf, lastDay, mLabel, ptName, ownerCut, myCut, today, ledgerFrom,
    roomVat: typeof roomVat === 'function' ? roomVat : null,
    ownerNote: typeof ownerNote === 'function' ? ownerNote : null,
    psfOf: typeof psfOf === 'function' ? psfOf : null,
  };
}
`;
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, out);
  return outFile;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log('built', build());
