// القراءة والكتابة في السحابة بنفس دخول عبدالعزيز في قِسمة، وتحت نفس قواعد Firestore. ما فيه مفتاح إداري.
import { QismaError } from './engine.mjs';
import { APP_FILE } from './generated/app.mjs';

const enc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isSafeInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: encFields(v) } };
};
const encFields = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, enc(v)]));

const EP = (env) => ({
  token: env.TEST_TOKEN_URL || 'https://securetoken.googleapis.com/v1/token',
  idt: env.TEST_IDENTITY_URL || 'https://identitytoolkit.googleapis.com/v1',
  fs: env.TEST_FIRESTORE_URL || 'https://firestore.googleapis.com/v1',
  page: env.TEST_PAGE_URL || 'https://bukhaa0s-cyber.github.io/Qisma/' + APP_FILE,
});
const j = async (r) => { try { return await r.json(); } catch { return {}; } };

export async function idToken(env, cfg, refresh) {
  const r = await fetch(EP(env).token + '?key=' + cfg.apiKey, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }) });
  const d = await j(r);
  if (r.ok && d.id_token) return d.id_token;
  if (r.status === 400) throw new QismaError('دخول قِسمة انتهى أو انلغى. افصل موصّل قِسمة في Claude واربطه من جديد بحساب Google.', { signin: true });
  throw new QismaError('خدمة الدخول ما ردت الحين. جرّب بعد شوي.');
}
// Google نفسه يأكد مين صاحب الدخول: لازم يكون حساب المالك، بإيميل مؤكد، ومن Google
export async function whoIs(env, cfg, token) {
  const r = await fetch(EP(env).idt + '/accounts:lookup?key=' + cfg.apiKey, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: token }) });
  const u = ((await j(r)).users || [])[0];
  if (!r.ok || !u || u.disabled) return null;
  const google = (u.providerUserInfo || []).some((p) => p.providerId === 'google.com');
  return { email: String(u.email || '').toLowerCase(), ok: String(u.email || '').toLowerCase() === cfg.owner && u.emailVerified === true && google };
}

export class Cloud {
  constructor(env, cfg, token) { this.root = `projects/${cfg.projectId}/databases/(default)/documents`; this.fs = EP(env).fs; this.h = { authorization: 'Bearer ' + token, 'content-type': 'application/json' }; }
  async read() {
    const r = await fetch(`${this.fs}/${this.root}/qisma/data`, { headers: this.h }), d = await j(r);
    if (r.status === 403 || r.status === 401) throw new QismaError('السحابة رفضت الوصول لبيانات قِسمة.');
    if (!r.ok || !d.fields || !d.fields.json) throw new QismaError('ما قدرت أقرأ بيانات قِسمة الحين. جرّب بعد شوي.');
    return { json: d.fields.json.stringValue, updated: Number(d.fields.updated && (d.fields.updated.integerValue ?? d.fields.updated.doubleValue)) || 0, version: d.updateTime };
  }
  commit(writes) { return fetch(`${this.fs}/${this.root}:commit`, { method: 'POST', headers: this.h, body: JSON.stringify({ writes }) }); }
  // نسخة من البيانات قبل أول تعديل في اليوم، مرة وحدة وما تنكتب فوقها
  async backup(json, day) {
    const r = await this.commit([{ update: { name: `${this.root}/qisma/backup-claude-${day}`, fields: encFields({ json, updated: Date.now() }) }, currentDocument: { exists: false } }]);
    if (r.ok) return; const e = (await j(r)).error || {};
    if (e.status === 'ALREADY_EXISTS' || e.status === 'FAILED_PRECONDITION') return;
    throw new QismaError('ما قدرت أحفظ نسخة احتياطية قبل التعديل، فما عدّلت شي.');
  }
  // يرجّع false لو البيانات تغيّرت من مكان ثاني بين القراءة والحفظ (نعيد العملية على النسخة الجديدة)
  async write(json, version, audit, month) {
    const now = Date.now();
    const writes = [{ update: { name: `${this.root}/qisma/data`, fields: encFields({ json, updated: now }) }, currentDocument: { updateTime: version } }];
    if (audit.length) writes.push({ update: { name: `${this.root}/qisma/audit-${month}`, fields: encFields({ updated: now }) }, updateMask: { fieldPaths: ['updated'] }, updateTransforms: [{ fieldPath: 'entries', appendMissingElements: { values: audit.map(enc) } }] });
    let r; try { r = await this.commit(writes); } catch { r = null; }
    if (r && r.ok) return true;
    const e = r ? (await j(r)).error || {} : {};
    if (e.status === 'FAILED_PRECONDITION' || e.status === 'ABORTED') return false;
    if (r && r.status < 500) throw new QismaError('السحابة رفضت الحفظ، فما تغيّر شي.');
    // انقطع الرد: نتأكد هل انحفظ فعلاً قبل ما نقول أي شي
    const cur = await this.read(); if (cur.updated === now && cur.json === json) return true;
    if (cur.version === version) throw new QismaError('الحفظ ما وصل، وما تغيّر شي. جرّب مرة ثانية.');
    return false;
  }
}

// الموصّل فيه نسخة من كود قِسمة. لو نزلت نسخة أحدث في الموقع نوقف الكتابة لين يتحدث الموصّل، عشان ما تختلف الأرقام
let live = { at: 0, sha: '' };
export async function sameVersion(env, sha) {
  if (Date.now() - live.at > 120e3 || live.sha !== sha) {
    const r = await fetch(EP(env).page, { headers: { 'cache-control': 'no-cache' } }); if (!r.ok) throw new QismaError('ما قدرت أتأكد من نسخة قِسمة المنشورة، فما عدّلت شي. جرّب بعد شوي.');
    const d = await crypto.subtle.digest('SHA-256', await r.arrayBuffer());
    live = { at: Date.now(), sha: [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('') };
  }
  return live.sha === sha;
}
