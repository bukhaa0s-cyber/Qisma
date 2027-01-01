// رسالة الحجز للمالك: كل شي ببيانات وهمية، وMeta وFirebase هنا تمثيل. ولا رسالة تطلع من هذا الملف. بدون أي مكتبة خارجية.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { build, APP_FILE } from '../build.mjs';
import { seed } from './fixtures.mjs';

registerHooks({
  resolve: (s, c, next) => (s === 'cloudflare:workers' ? { url: 'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}', shortCircuit: true } : next(s, c)),
});
const here = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(here, '../..', APP_FILE), html = readFileSync(SRC);
build(SRC);
const { QismaDesk, ownerMessage } = await import('../src/mcp.mjs');
const { TEMPLATE, templateParams, signed, onStatus } = await import('../src/notify.mjs');
const { CFG } = await import('../src/generated/app.mjs');

const ORIGIN = 'https://bukhaa0s-cyber.github.io', day = (n) => new Date(Date.now() + 3 * 36e5 + n * 864e5).toISOString().slice(0, 10);
function world({ wa = 'on', unit = 'send', meta } = {}) {
  const st = seed(20); Object.assign(st.units.find((u) => u.id === 'u_d'), { waAuto: unit });
  const w = { json: JSON.stringify(st), ver: 1, sent: [], kv: new Map(), meta: meta || (() => Response.json({ messages: [{ id: 'wamid.' + w.sent.length }] })) };
  const R = (o, s = 200) => Response.json(o, { status: s });
  globalThis.fetch = async (u, o = {}) => {
    u = String(u);
    if (u.startsWith('https://graph.facebook.com/')) { w.sent.push({ u, auth: o.headers.authorization, body: JSON.parse(o.body) }); return w.meta(); }
    if (u.includes('securetoken')) return R({ id_token: 'T' });
    if (u.includes('accounts:lookup')) return R({ users: [{ email: JSON.parse(o.body).idToken === 'T' ? CFG.owner : 'x@example.com', emailVerified: true, providerUserInfo: [{ providerId: 'google.com' }] }] });
    if (u.endsWith('/' + APP_FILE)) return new Response(html);
    if (u.endsWith('/qisma/data')) return R({ fields: { json: { stringValue: w.json }, updated: { integerValue: '1' } }, updateTime: 'v' + w.ver });
    if (u.endsWith(':commit')) { for (const x of JSON.parse(o.body).writes) if (x.update.name.endsWith('/qisma/data')) { w.json = x.update.fields.json.stringValue; w.ver++; } return R({}); }
    throw new Error('اتصال غير متوقع: ' + u);
  };
  const storage = { get: async (k) => w.kv.get(k), put: async (k, v) => { if (typeof k === 'string') w.kv.set(k, v); else for (const [a, b] of Object.entries(k)) w.kv.set(a, b); }, delete: async (k) => { for (const x of [].concat(k)) w.kv.delete(x); } };
  w.env = { WA_SEND: wa, WA_TOKEN: 'secret-token', WA_PHONE_ID: '111', WA_APP_SECRET: 'app-secret' };
  w.desk = new QismaDesk({ storage }, w.env); w.storage = storage; w.env.DESK = { idFromName: (x) => x, get: () => w.desk };
  w.call = (n, a) => w.desk.run({ refresh: 'r' }, 'qisma_' + n, a);
  w.app = (id, o = {}) => ownerMessage(new Request('https://l/owner-message', { method: 'POST', headers: { origin: o.origin || ORIGIN, authorization: 'Bearer ' + (o.token || 'T') }, body: JSON.stringify({ booking: id }) }), w.env);
  w.last = () => JSON.parse(w.json).bookings.at(-1);
  return w;
}
const N = { unit: 'وحدة دال', platform: 'Booking', checkin: day(0), checkout: day(2), ref: '5852000001', guest_price: 214.56, commission: 36.48, room_vat: 'excl', paid_via: '', status: 'قيد التحصيل', cleaning: 0, laundry: 0, notes: 'ضيف وهمي' };
const filled = (m) => { const p = m.body.template.components[0].parameters.map((x) => x.text); return TEMPLATE.replace(/\{\{(\d)\}\}/g, (_, i) => p[i - 1]); };

test('الملف المنشور مطفي: لا مفتاح تشغيل ولا رابط في التطبيق', () => {
  assert.match(readFileSync(path.join(here, '../wrangler.jsonc'), 'utf8'), /"WA_SEND": "off"/);
  assert.match(html.toString(), /const OWNER_SEND_URL='';/);
});
test('مطفي = يرجع النص وما ينرسل شي، حتى لو الوحدة على تلقائي', async () => {
  const w = world({ wa: 'off' }), r = (await w.call('add_booking', N)).ok;
  assert.match(r.owner_message_not_sent, /^حجز جديد — وحدة دال\nالمنصة: Booking\nالفترة: /); assert.equal(r.owner_message, undefined); assert.equal(w.sent.length, 0);
  assert.equal((await (await w.app(w.last().id)).json()).status, 'failed'); assert.equal(w.sent.length, 0);
});
test('تجربة بدون حفظ ما ترسل، وتقول إن الحفظ بيرسل', async () => {
  const w = world(), r = (await w.call('add_booking', { ...N, dry_run: true })).ok; assert.equal(r.saving_will_message_owner, true); assert.equal(w.sent.length, 0);
});
test('حجز جديد: رسالة وحدة بنفس نص التطبيق وأرقامه، لرقم المالك', async () => {
  const w = world(), off = world({ wa: 'off' }), text = (await off.call('add_booking', N)).ok.owner_message_not_sent;
  const w2 = world(), r = (await w2.call('add_booking', N)).ok;
  assert.equal(r.owner_message.status, 'sent'); assert.equal(w2.sent.length, 1); assert.equal(w2.sent[0].body.to, '966500000000'); assert.equal(filled(w2.sent[0]), text);
  assert.equal(r.owner_message.text, text); assert.match(text, /\(2 ليال\)\nإجمالي الدخل: 172\.61 ر\.س\nرسوم الإدارة: 34\.52 ر\.س\nنصيبك: 138\.09 ر\.س$/);
  assert.ok(![...w2.kv.values()].some((v) => JSON.stringify(v).includes('138.09'))); void w;
});
test('ولا تكرار: إعادة من التطبيق، تعديل، إلغاء، حذف وتسجيل من جديد', async () => {
  const w = world(); await w.call('add_booking', N); const id = w.last().id;
  const again = await Promise.all([w.app(id), w.app(id)]); for (const r of again) assert.equal((await r.json()).status, 'already_sent');
  assert.match((await w.call('update_booking', { booking: id, guest_price: 300, commission: 51 })).ok.owner_has_old_message, /قبل التعديل/);
  assert.equal((await w.call('update_booking', { booking: id, notes: 'x' })).ok.owner_has_old_message, undefined);
  await w.call('update_booking', { booking: id, status: 'ملغي' });
  const s = JSON.parse(w.json); s.bookings = s.bookings.filter((b) => b.id !== id); w.json = JSON.stringify(s);
  assert.equal((await w.call('add_booking', N)).ok.owner_message.status, 'already_sent'); assert.equal(w.sent.length, 1);
});
test('ما ينرسل: ملغي، إقامة منتهية، وحدة مو على تلقائي، أو طلب «بدون رسالة»', async () => {
  for (const [o, a] of [[{}, { status: 'ملغي' }], [{}, { checkin: day(-5), checkout: day(-3) }], [{ unit: 'on' }, {}], [{ unit: 'off' }, {}], [{}, { notify_owner: false }]]) {
    const w = world(o), r = await w.call('add_booking', { ...N, ...a }); assert.ok(r.ok, r.error); assert.equal(r.ok.owner_message, undefined); assert.equal(w.sent.length, 0);
  }
});
test('رفض واضح من واتساب: الحجز محفوظ والسبب واضح، وتنعاد بعد الإصلاح', async () => {
  const w = world({ meta: () => Response.json({ error: { code: 132001 } }, { status: 404 }) }), r = (await w.call('add_booking', N)).ok;
  assert.equal(r.owner_message.status, 'failed'); assert.match(r.owner_message.reason, /القالب/); assert.match(r.owner_message_not_sent, /نصيبك/); assert.equal(JSON.parse(w.json).bookings.length, 21);
  w.meta = () => Response.json({ messages: [{ id: 'm' }] }); assert.equal((await (await w.app(w.last().id)).json()).status, 'sent');
});
test('انقطاع الرد: ما نعيدها أبداً، ونقول مو متأكدين', async () => {
  for (const meta of [() => { throw new Error('net'); }, () => new Response('x', { status: 500 }), () => Response.json({})]) {
    const w = world({ meta }); assert.equal((await w.call('add_booking', N)).ok.owner_message.status, 'unknown');
    assert.equal((await (await w.app(w.last().id)).json()).status, 'unknown'); assert.equal(w.sent.length, 1);
  }
});
test('شكل مختلف عن القالب ما ينرسل', () => {
  assert.equal(templateParams('حجز جديد — س\nالشقة: 3\nالمنصة: Booking\nالفترة: a\nإجمالي الدخل: 1 ر.س\nرسوم الإدارة: 1 ر.س\nنصيبك: 1 ر.س'), null);
  assert.equal(templateParams('حجز جديد — س\nالمنصة: Booking\nالفترة: a\nإجمالي الدخل: 1 ر.س\nنصيبك: 1 ر.س'), null);
});
test('الباب مقفل: حساب ثاني، موقع ثاني، رقم غلط', async () => {
  const w = world(); await w.call('add_booking', { ...N, notify_owner: false }); const id = w.last().id;
  assert.equal((await w.app(id, { token: 'other' })).status, 403); assert.equal((await w.app(id, { origin: 'https://evil.example' })).status, 403); assert.equal((await w.app('../x')).status, 400);
  assert.equal(w.sent.length, 0); assert.equal((await (await w.app(id)).json()).status, 'sent');
});
test('بلاغ Meta بعدم الوصول: بتوقيع صحيح بس، ويظهر مع الحجز اللي بعده', async () => {
  const w = world(); await w.call('add_booking', N); const body = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status: 'failed', errors: [{ code: 131042 }] }] } }] }] });
  assert.equal(await signed(w.env, body, 'sha256=' + createHmac('sha256', 'app-secret').update(body).digest('hex')), true); assert.equal(await signed(w.env, body, 'sha256=00'), false); assert.equal(await signed({}, body, ''), false);
  await onStatus(w.storage, JSON.parse(body));
  const r = (await w.call('add_booking', { ...N, ref: '5852000002', checkin: day(3), checkout: day(4) })).ok.owner_message; assert.match(r.earlier_failed.reason, /الدفع/);
});

// ── التطبيق نفسه: تسجيل من الجوال، والرسالة تنطلب بعد ما يوصل الحجز للسحابة ──
async function phone({ url, unit = 'send', reply, offline }) {
  const out = path.join(here, '../src/generated/app.mjs'), tmp = path.join(here, '../src/generated/phone-' + (url ? 1 : 0) + '.mjs');
  const src = readFileSync(out, 'utf8').replace('const firebase = undefined;', 'const firebase = __env.firebase, fetch = __env.fetch;').replace("const OWNER_SEND_URL='';", `const OWNER_SEND_URL='${url || ''}';`);
  writeFileSync(tmp, src); const { makeApp } = await import(tmp + '?' + createHash('md5').update(src).digest('hex'));
  const st = seed(20); Object.assign(st.units.find((u) => u.id === 'u_d'), { waAuto: unit });
  const log = [], cloud = { json: JSON.stringify(st), updated: 5 }; let snap;
  const doc = { onSnapshot: (f) => { snap = f; return () => {}; }, set: async (v) => { if (offline && offline.on) throw new Error('offline'); if (v.json) Object.assign(cloud, v); log.push('cloud'); } };
  const auth = { getRedirectResult: async () => {}, onAuthStateChanged: (f) => { auth.cb = f; }, signOut() {} };
  const fs = () => ({ collection: () => ({ doc: () => doc }) }); fs.FieldValue = { arrayUnion: () => null };
  const env = { firebase: { initializeApp() {}, auth: () => auth, firestore: fs }, fetch: async (u, o) => { log.push('send'); assert.ok(JSON.parse(cloud.json).bookings.some((b) => b.id === JSON.parse(o.body).booking)); assert.equal(o.headers.authorization, 'Bearer T'); return reply(); } };
  const { Qisma } = await import('../src/engine.mjs');
  const q = new Qisma((e) => makeApp({ ...e, ...env, setTimeout: (f, ms) => (ms < 1000 ? (queueMicrotask(f), 1) : 0) }), cloud.json, 'x');
  auth.cb({ email: CFG.owner, emailVerified: true, uid: '1', getIdToken: async () => 'T' });
  const sync = async () => { snap({ metadata: {}, exists: true, data: () => ({ ...cloud }) }); await new Promise((r) => setTimeout(r, 20)); }; await sync(); log.length = 0;
  q.add = async (o = {}) => { q.click('newBQ'); q.set('b', 'platform', 'مباشر'); q.set('b', 'unitId', 'u_d'); q.dates(day(1), day(2)); q.set('b', 'net', 200); q.save(true); await new Promise((r) => setTimeout(r, 20)); };
  return { q, log, sync, form: () => { q.click('editU', { id: 'u_d' }); return q.field('u', 'waAuto').options.map((x) => x.value); } };
}
test('التطبيق مطفي: الخيار ما يظهر لغيره، وحجز وحدة «مفعّل» يفتح واتساب مثل قبل', async () => {
  const p = await phone({ unit: 'on' }); assert.deepEqual(p.form(), ['off', 'on']); p.q.app.modal = null;
  await p.q.add(); assert.equal(p.q.opened.length, 1); assert.match(decodeURIComponent(p.q.opened[0]), /wa\.me\/966500000000\?text=حجز جديد — وحدة دال/); assert.ok(!p.log.includes('send'));
});
test('التطبيق شغّال: السحابة أول ثم الإرسال مرة وحدة، وما ينفتح واتساب', async () => {
  const p = await phone({ url: 'https://l/owner-message', reply: () => Response.json({ status: 'sent' }) }); assert.deepEqual(p.form(), ['off', 'on', 'send']); p.q.app.modal = null;
  await p.q.add(); await p.sync(); assert.equal(p.log.filter((x) => x === 'send').length, 1); assert.ok(p.log.indexOf('cloud') < p.log.indexOf('send')); assert.equal(p.q.opened.length, 0); assert.match(p.q.app.msg, /انرسلت/);
});
test('بدون نت تنتظر وتنرسل مع أول مزامنة، والفشل يعطي زر واتساب', async () => {
  const off = { on: false }; let n = 0; const p = await phone({ url: 'https://l/owner-message', offline: off, reply: () => { n++; if (n === 1) return new Response('{}', { status: 503 }); return Response.json({ status: 'failed', reason: 'السبب.' }); } });
  off.on = true; await p.q.add(); assert.equal(n, 0); off.on = false; p.q.app.commit(); await new Promise((r) => setTimeout(r, 30)); assert.equal(n, 1); await p.sync(); assert.equal(n, 2);
  assert.match(p.q.app.dialog.msg, /السبب/); p.q.click('dlgYes'); assert.equal(p.q.opened.length, 1); await p.sync(); assert.equal(n, 2);
});
