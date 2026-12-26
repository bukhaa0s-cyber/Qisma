// تجربة كاملة ببيانات وهمية: ربط بـ OAuth ← دخول ← قراءة وكتابة تحت نفس قواعد Firestore
// يحتاج: محاكي Firestore (8085) ومحاكي Auth (9099) و wrangler dev (8787) وصفحة قِسمة محلية (8099). التشغيل: node test/e2e.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { seed } from './fixtures.mjs';

const W = 'http://localhost:8787', FS = 'http://127.0.0.1:8085/v1/projects/qisma-3dc02/databases/(default)/documents', AU = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const html = readFileSync(new URL('../../qisma-v2.html', import.meta.url), 'utf8'), OWNER = /OWNER_EMAIL='([^']+)'/.exec(html)[1], SECOND = /USER_EMAILS=\['([^']+)'/.exec(html)[1], adm = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const get = async (d) => { const r = await fetch(`${FS}/qisma/${d}`, { headers: adm }); return r.ok ? r.json() : null; };
const put = (d, json) => fetch(`${FS}/qisma/${d}`, { method: 'PATCH', headers: adm, body: JSON.stringify({ fields: { json: { stringValue: json }, updated: { integerValue: String(Date.now()) } } }) });
const google = async (email, verified = true) => (await (await fetch(AU + '/accounts:signInWithIdp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestUri: 'http://localhost', returnSecureToken: true, postBody: 'providerId=google.com&id_token=' + encodeURIComponent(JSON.stringify({ sub: 's' + email, email, email_verified: verified })) }) })).json());

await fetch('http://127.0.0.1:8085/emulator/v1/projects/qisma-3dc02/databases/(default)/documents', { method: 'DELETE' });
await put('data', JSON.stringify(seed(304)));

function auth(redirect = 'https://claude.ai/api/mcp/auth_callback') {
  const s = {};
  return { s, redirectUrl: redirect, clientMetadata: { client_name: 'Claude', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' },
    clientInformation: () => s.ci, saveClientInformation: (x) => { s.ci = x; }, tokens: () => s.t, saveTokens: (x) => { s.t = x; }, redirectToAuthorization: (u) => { s.url = u; }, saveCodeVerifier: (v) => { s.v = v; }, codeVerifier: () => s.v };
}
async function consent(url, refresh, decision = 'approve', withCookie = true) {
  const r = await fetch(url, { redirect: 'manual' }), html = await r.text();
  if (r.status !== 200) return { r, html };
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), handle = /name="handle" value="([^"]+)"/.exec(html)[1];
  const p = await fetch(W + '/authorize', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(withCookie ? { cookie } : {}) }, body: new URLSearchParams({ handle, refresh, decision }) });
  return { r: p, html: await p.text(), page: html, csp: r.headers.get('content-security-policy') };
}
async function connect(refresh) {
  const a = auth(), t = new StreamableHTTPClientTransport(new URL(W + '/mcp'), { authProvider: a }), c = new Client({ name: 't', version: '1' });
  await assert.rejects(c.connect(t), UnauthorizedError);
  const o = await consent(a.s.url, refresh); const loc = o.r.headers.get('location');
  if (!loc) return { a, o };
  await t.finishAuth(new URL(loc).searchParams.get('code'));
  const c2 = new Client({ name: 't', version: '1' }); await c2.connect(new StreamableHTTPClientTransport(new URL(W + '/mcp'), { authProvider: a }));
  return { a, o, c: c2 };
}
const call = async (c, name, args) => { const r = await c.callTool({ name: 'qisma_' + name, arguments: args || {} }); const d = JSON.parse(r.content[0].text); return r.isError ? { error: d.error, needs: d.needs } : d; };
const step = (s) => console.log('✓', s);

// 1) مين يقدر يدخل
const me = await google(OWNER), other = await google(SECOND), stranger = await google('someone@example.com');
for (const [n, x] of [['الحساب الثاني في قِسمة', other], ['حساب غريب', stranger]]) { const k = await connect(x.refreshToken); assert.equal(k.o.r.status, 403); step('مرفوض: ' + n); }
{ const k = await connect('garbage'); assert.equal(k.o.r.status, 400); step('مرفوض: دخول مزوّر'); }
{ const a = auth('https://evil.example/cb'), t = new StreamableHTTPClientTransport(new URL(W + '/mcp'), { authProvider: a }); await assert.rejects(new Client({ name: 't', version: '1' }).connect(t)); const o = await consent(a.s.url, me.refreshToken); assert.equal(o.r.status, 400); step('مرفوض: تطبيق غير Claude'); }
{ const a = auth(), t = new StreamableHTTPClientTransport(new URL(W + '/mcp'), { authProvider: a }); await assert.rejects(new Client({ name: 't', version: '1' }).connect(t)); const o = await consent(a.s.url, me.refreshToken, 'approve', false); assert.equal(o.r.status, 400); step('مرفوض: موافقة من متصفح ثاني (بدون الكوكي)');
  const o2 = await consent(a.s.url, '', 'deny'); assert.match(o2.r.headers.get('location'), /access_denied/); step('زر الإلغاء يلغي'); }
assert.equal((await fetch(W + '/mcp', { method: 'POST', headers: { authorization: 'Bearer x' }, body: '{}' })).status, 401); step('مرفوض: توكن عشوائي');

const { c, a, o } = await connect(me.refreshToken); assert.match(o.csp, /frame-ancestors 'none'/); step('حسابه يرتبط مرة وحدة');
const tools = (await c.listTools()).tools; assert.equal(tools.length, 10); assert.ok(!tools.some((t) => /delete|remove/.test(t.name))); step('10 أدوات، بدون حذف');

// 2) قراءة ما تكتب شي
const v0 = (await get('data')).updateTime;
assert.equal((await call(c, 'overview')).bookings, 304); assert.equal((await call(c, 'list_bookings', { unit: 'وحدة دال', limit: 3 })).shown, 3);
const N = { unit: 'وحدة دال', platform: 'Booking', checkin: '2027-01-10', checkout: '2027-01-11', ref: '5852000001', guest_price: 214.56, commission: 36.48, room_vat: 'excl', paid_via: '', status: 'قيد التحصيل', cleaning: 0, laundry: 0, notes: 'ضيف وهمي' };
if (process.env.STALE) { assert.match((await call(c, 'add_booking', N)).error, /نسخة أحدث/); assert.equal((await get('data')).updateTime, v0); step('نزلت نسخة أحدث من قِسمة: الكتابة توقفت وما تغيّر شي'); process.exit(0); }
const dry = await call(c, 'add_booking', { ...N, dry_run: true }); assert.equal(dry.saved.net, 172.61); assert.deepEqual([dry.saved.split.me, dry.saved.split.owner], [17.26, 138.09]);
assert.equal((await get('data')).updateTime, v0); step('القراءة والتجربة ما كتبت شي، وصافي 214.56 طلع 172.61');

// 3) كتابة + سجل + نسخة احتياطية
const add = await call(c, 'add_booking', N); assert.equal(add.saved.net, 172.61); assert.match(add.owner_message_not_sent, /حجز جديد/);
let d = await get('data'), st = JSON.parse(d.fields.json.stringValue); assert.equal(st.bookings.length, 305); assert.ok(d.fields.updated.integerValue);
const mon = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7), day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const aud = (await get('audit-' + mon)).fields.entries.arrayValue.values.map((x) => x.mapValue.fields); const e = aud.find((x) => x.op.stringValue === 'add' && x.coll.stringValue === 'bookings');
assert.equal(e.by.stringValue, OWNER + ' (Claude)'); const bk = JSON.parse((await get('backup-claude-' + day)).fields.json.stringValue); assert.equal(bk.bookings.length, 304); step('انحفظ، وتسجّل باسم Claude في سجل التعديلات، وفيه نسخة قبل التعديل');
assert.equal((await call(c, 'add_booking', N)).needs, 'confirm_duplicate'); step('نفس الحجز مرتين ينوقف');
const up = await call(c, 'update_booking', { booking: N.ref, guest_price: 300, commission: 51 }); assert.deepEqual(up.changed.gross, [214.56, 300]); assert.equal(up.after.net, 241.35);
const trf = await call(c, 'set_transfer', { booking: N.ref, step: 'owner', done: true }); assert.equal(trf.done, true);
st = JSON.parse((await get('data')).fields.json.stringValue); assert.ok(st.ownerTx.some((t) => t.bookingId === up.after.id)); step('تعديل وعلامة تحويل، وحركة المالك تسجلت');
assert.ok((await call(c, 'add_expense', { unit: 'وحدة باء', date: '2026-12-20', amount: 80, category: 'صيانة', charge_to: 'shared' })).saved.id);
const cnt = JSON.parse((await get('backup-claude-' + day)).fields.json.stringValue).bookings.length; assert.equal(cnt, 304); step('النسخة الاحتياطية ما انكتب فوقها');

// 4) التطبيق مفتوح ويعدّل في نفس الوقت: ولا تعديل يضيع
{ const before = JSON.parse((await get('data')).fields.json.stringValue).bookings.length;
  const jobs = [1, 2, 3].map((i) => call(c, 'add_booking', { ...N, ref: 'C' + i, checkin: `2027-02-0${i}`, checkout: `2027-02-0${i + 1}` }));
  const app = (async () => { for (let k = 0; k < 4; k++) { const x = await get('data'), s = JSON.parse(x.fields.json.stringValue); s.target = { ['k' + k]: 1, ...s.target }; await fetch(`${FS}/qisma/data?currentDocument.updateTime=${encodeURIComponent(x.updateTime)}`, { method: 'PATCH', headers: adm, body: JSON.stringify({ fields: { json: { stringValue: JSON.stringify(s) }, updated: { integerValue: String(Date.now()) } } }) }); } })();
  const rs = await Promise.all(jobs); await app; const okN = rs.filter((r) => r.saved).length; const S = JSON.parse((await get('data')).fields.json.stringValue);
  assert.equal(S.bookings.length, before + okN); rs.filter((r) => !r.saved).forEach((r) => assert.match(r.error, /جهاز ثاني/)); step(`كتابة متزامنة: ${okN} من 3 انحفظت، والعدد في السحابة مطابق للي قلنا إنه انحفظ`); }

// 5) حماية المدخلات
for (const [n, args, re] of [['add_booking', { ...N, ref: 'q', foo: 1 }, /غير معروفة/], ['add_booking', { ...N, ref: 'q', guest_price: '10' }, /نوع/], ['update_booking', { booking: 'مافيه', notes: 'x' }, /ما لقيت/], ['nope', {}, /غير معروفة/]]) assert.match((await call(c, n, args)).error, re); step('مدخلات غلط تنرفض');

// 6) تجديد التوكن، والإلغاء من جهة الحساب
const oldAccess = a.s.t.access_token; { const r = await fetch(W + '/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: a.s.t.refresh_token, client_id: a.s.ci.client_id }) }); const t = await r.json(); assert.ok(t.access_token && t.access_token !== oldAccess); a.s.t = t; } assert.equal((await call(c, 'overview')).units.length, 5); step('التجديد التلقائي يشتغل بدون دخول');
{ await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/qisma-3dc02/accounts:update', { method: 'POST', headers: adm, body: JSON.stringify({ localId: me.localId, disableUser: true }) }); assert.match((await call(c, 'overview')).error, /انتهى|انلغى/); await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/qisma-3dc02/accounts:update', { method: 'POST', headers: adm, body: JSON.stringify({ localId: me.localId, disableUser: false }) }); step('لو انلغى الدخول يوقف ويقول السبب'); }
{ await fetch(W + '/oauth/token', { method: 'POST', body: new URLSearchParams({ token: a.s.t.refresh_token, client_id: a.s.ci.client_id }) }); assert.equal((await fetch(W + '/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + a.s.t.access_token }, body: '{}' })).status, 401); step('فصل الموصّل يقفل الصلاحية فوراً'); }
console.log('ALL GREEN'); process.exit(0);
