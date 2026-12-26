// أهم اختبار: نفس العملية في قِسمة الحقيقية وفي الموصّل لازم تعطي نفس البيانات المحفوظة ونفس الأرقام بالضبط
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, APP_FILE } from '../build.mjs';
import { Qisma } from '../src/engine.mjs';
import { ops } from '../src/ops.mjs';
import { RealApp } from './realapp.mjs';
import { seed, units, rng } from './fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const HTML = process.env.QISMA_HTML || path.join(here, '../..', APP_FILE);
const { makeApp } = await import(build(HTML, path.join(here, '../src/generated/app.mjs')));
const inTZ = (tz, f) => { const o = process.env.TZ; process.env.TZ = tz; try { return f(); } finally { process.env.TZ = o || 'UTC'; } };
const real = (f) => inTZ('Asia/Riyadh', f), conn = (f) => inTZ('UTC', f);
const hasRV = /data-b="roomVat"/.test(makeApp.toString()), hasPF = /data-b="payFee"/.test(makeApp.toString());

// المعرّفات عشوائية في الطرفين: نوحّدها حسب ترتيب الظهور
function canon(st) {
  const map = new Map(), known = new Set(seedIds);
  const id = (x) => { if (known.has(x)) return x; if (!map.has(x)) map.set(x, 'new' + map.size); return map.get(x); };
  const c = structuredClone(st);
  for (const k of ['bookings', 'expenses', 'ownerTx']) for (const x of c[k] || []) { if (x.id) x.id = id(x.id); if (x.bookingId) x.bookingId = id(x.bookingId); }
  c.transfers = Object.fromEntries(Object.entries(c.transfers).map(([k, v]) => [id(k), v]));
  return c;
}
const base = seed(304), JSON0 = JSON.stringify(base);
const seedIds = [...base.bookings, ...base.expenses].map((x) => x.id);
const FIG = `JSON.stringify(S.bookings.map(b=>{const r=R(b);return [b.ref,netOf(b),commDue(b),r.base,r.myNet,r.moh,r.ownerNet,r.costs]}))`;
const figs = (q) => q.S.bookings.map((b) => { const r = q.app.R(b); return [b.ref, q.app.netOf(b), q.app.commDue(b), r.base, r.myNet, r.moh, r.ownerNet, r.costs]; });
const STMT = (u, m) => `(()=>{const D=stmtDataFor('${u}','${m}-01',lastDay('${m}'));return JSON.stringify([D.dueT,D.trf,D.remain,D.exT,D.T.own])})()`;

const DOM = { ref: 'ref', apt: 'apt', guest_price: 'gross', commission: 'commission', commission_excludes_vat: 'commVat', auto_net: 'autoNet', net: 'net', room_vat: 'roomVat', online_payment_fee: 'payFee', fx: 'fx', cleaning: 'clean', laundry: 'laundry', status: 'status', cancellation_fee: 'cxFee', paid_via: 'payVia', cash_received_by: 'cashBy', deposit: 'deposit', deposit_kept: 'depositKept', notes: 'notes' };
const SEQ = ['paid_via', 'cancellation_fee', 'ref', 'apt', 'guest_price', 'commission', 'commission_excludes_vat', 'auto_net', 'net', 'room_vat', 'online_payment_fee', 'fx', 'cleaning', 'laundry', 'status', 'cash_received_by', 'deposit', 'deposit_kept', 'notes'];
const uid = (n) => units.find((u) => u.name === n).id;
function realFill(R, a) {
  if (a.platform !== undefined) R.set('b', 'platform', a.platform);
  if (a.unit !== undefined) R.set('b', 'unitId', uid(a.unit));
  if (a.checkin) { R.day(a.checkin); R.day(a.checkout); }
  for (const k of SEQ) if (a[k] !== undefined) R.set('b', DOM[k], a[k]);
}
const realOps = {
  add_booking(R, a) { R.click('[data-act="go"][data-v="dash"]'); R.click('[data-act="newBQ"]'); realFill(R, a); R.click('[data-act="saveM"]'); },
  update_booking(R, a) { R.ev(`document.querySelector('#app').insertAdjacentHTML('beforeend','<i id="t" data-act="editB" data-id="${a.booking}"></i>')`); R.click('#t'); const { booking, ...c } = a; realFill(R, c); R.click('[data-act="saveM"]'); },
  set_transfer(R, a) { R.ev(`document.querySelector('#app').insertAdjacentHTML('beforeend','<i id="t" data-act="togStep" data-id="${a.booking}" data-k="${a.step}"></i>')`); R.click('#t'); },
  add_expense(R, a) { R.click('[data-act="go"][data-v="dash"]'); R.click('[data-act="newEQ"]'); R.set('e', 'date', a.date); R.set('e', 'unitId', uid(a.unit)); for (const [k, f] of [['category', 'category'], ['description', 'description'], ['amount', 'amount'], ['paid_by', 'paidBy'], ['collected', 'collected'], ['charge_to', 'chargeTo']]) if (a[k] !== undefined) R.set('e', f, a[k]); R.click('[data-act="saveM"]'); },
};
function same(R, q, label) {
  const A = canon(JSON.parse(q.json())), Z = canon(real(() => R.state()));
  for (const k of new Set([...Object.keys(A), ...Object.keys(Z)])) { const x = JSON.stringify(A[k]), y = JSON.stringify(Z[k]); if (x !== y) { let p = 0; while (x && y && x[p] === y[p]) p++; assert.fail(label + ': اختلاف في ' + k + '\nالموصّل: ' + String(x).slice(Math.max(0, p - 150), p + 80) + '\nقِسمة: ' + String(y).slice(Math.max(0, p - 150), p + 80)); } }
  assert.deepEqual(conn(() => figs(q)), real(() => JSON.parse(R.ev(FIG))), label + ': الأرقام');
  for (const u of units) for (const m of ['2026-10', '2026-11', '2026-12']) { const D = conn(() => q.app.stmtDataFor(u.id, m + '-01', q.app.lastDay(m)));
    assert.deepEqual([D.dueT, D.trf, D.remain, D.exT, D.T.own], real(() => JSON.parse(R.ev(STMT(u.id, m)))), label + ': كشف ' + u.name + ' ' + m); }
}

test('304 حجز + 40 عملية عشوائية: الموصّل = قِسمة بالهللة', () => {
  const R = real(() => new RealApp(HTML, JSON0)); let q = conn(() => new Qisma(makeApp, JSON0, 'x'));
  same(R, q, 'البداية');
  const r = rng(99), pick = (L) => L[Math.floor(r() * L.length)], money = () => Math.round((80 + r() * 1200) * 100) / 100;
  let n = 0;
  for (let i = 0; i < 40; i++) {
    const op = pick(['add_booking', 'add_booking', 'update_booking', 'set_transfer', 'add_expense']); let a;
    const d0 = Date.UTC(2027, 0, 1) + i * 5 * 864e5, day = (t) => new Date(t).toISOString().slice(0, 10);
    if (op === 'add_booking') {
      const p = pick(['Booking', 'Airbnb', 'Gathern', 'Google', 'مباشر']); a = { unit: pick(units).name, platform: p, checkin: day(d0), checkout: day(d0 + (1 + Math.floor(r() * 40 % 5)) * 864e5), ref: 'N' + i, status: pick(['قيد التحصيل', 'مُحصّل']), notes: 'ضيف "س" <' + i + '> & غيره' };
      if (p === 'Booking') { a.guest_price = money(); a.commission = Math.round(a.guest_price * 17) / 100; if (hasRV) a.room_vat = pick(['incl', 'excl', '']); if (r() < 0.3) a.cash_received_by = 'owner'; if (hasPF) { a.paid_via = pick(['', 'bank', 'bank', 'paypal']); if (a.paid_via === 'bank' && r() < 0.4) a.online_payment_fee = 9.87; } else if (r() < 0.2) a.paid_via = 'paypal'; if (r() < 0.2) a.cancellation_fee = true; } else a.net = money();
      if (r() < 0.3) { a.deposit = 300; a.deposit_kept = 50; } if (r() < 0.3) a.cleaning = 33.5;
    } else if (op === 'update_booking') { const b = pick(q.S.bookings.filter((x) => x.checkin >= '2026-10-01')); a = { booking: b.id, notes: 'معدّل ' + i }; if (b.platform === 'Booking') a.guest_price = money(); else a.net = money(); if (r() < 0.5) a.status = 'مُحصّل'; }
    else if (op === 'set_transfer') { const b = pick(q.S.bookings.filter((x) => x.checkin >= '2026-10-01' && x.status !== 'ملغي')); const s = pick(conn(() => q.app.steps(b, q.app.unitById(b.unitId)))); a = { booking: b.id, step: s.k, done: !q.app.isDone(b, s.k) }; }
    else a = { unit: pick(units).name, date: day(Date.UTC(2026, 10, 1) + i * 864e5), amount: money(), category: pick(['كهرباء', 'صيانة', 'مياه']), charge_to: pick(['owner', 'shared', 'mgr']), description: 'م' + i };
    let refused = null; try { conn(() => ops[op](q, a)); } catch (e) { refused = e; }
    // المعرّف الجديد يختلف بين الطرفين، فنمرّر معرّف قِسمة المقابل
    const ra = { ...a }; if (a.booking && !seedIds.includes(a.booking)) { const k = q.S.bookings.findIndex((x) => x.id === a.booking); ra.booking = R.state().bookings[k].id; }
    real(() => { realOps[op](R, ra); if (refused) R.ev('modal=null;dialog=null;render()'); });
    if (refused) { assert.fail(op + ' ' + JSON.stringify(a) + ' ← ' + refused.message); }
    same(R, q, i + ' ' + op); n++;
    q = conn(() => new Qisma(makeApp, q.json(), 'x'));   // مثل الواقع: كل طلب يبدأ من نسخة السحابة
  }
  assert.equal(n, 40); R.close();
});

test('الشهر المقفل والحجز المكرر ينرفضون مثل التطبيق، وما يتغيّر شي', () => {
  const q = () => conn(() => new Qisma(makeApp, JSON0, 'x'));
  const aug = base.bookings.find((b) => b.checkin.startsWith('2026-08') && b.platform === 'Airbnb');
  let k = q(), j = k.json();
  assert.throws(() => conn(() => ops.update_booking(k, { booking: aug.id, net: 1 })), /مقفل/); assert.ok(k.json() === j);
  k = q(); j = k.json(); const dupe = { unit: 'وحدة دال', platform: 'Airbnb', checkin: '2027-02-01', checkout: '2027-02-02', ref: 'R1001', net: 100, status: 'قيد التحصيل' };
  assert.throws(() => conn(() => ops.add_booking(k, dupe)), (e) => e.needs === 'confirm_duplicate'); assert.ok(k.json() === j);
  k = q(); conn(() => ops.add_booking(k, { ...dupe, confirm_duplicate: true })); assert.equal(k.S.bookings.length, 305);
  k = q(); assert.throws(() => conn(() => ops.add_booking(k, { ...dupe, ref: undefined })), /رقم الحجز/);
  k = q(); assert.throws(() => conn(() => ops.add_booking(k, { ...dupe, ref: 'Z', unit: 'وحدة' })), /أكثر من وحدة/);
  k = q(); assert.throws(() => conn(() => ops.add_booking(k, { ...dupe, ref: 'Z', status: 'وصل' })), /خيارات/);
  k = q(); assert.throws(() => conn(() => ops.add_booking(k, { ...dupe, ref: 'Z', checkout: '2027-02-31' })), /صحيح/);
  k = q(); const w = conn(() => ops.add_booking(k, { ...dupe, ref: 'Z' })); assert.match(w.owner_message_not_sent, /حجز جديد/);
});

test('تنبيه السعر الشامل لضريبة الغرفة', { skip: hasRV && 'النسخة الجديدة فيها خانة الضريبة' }, () => {
  const k = conn(() => new Qisma(makeApp, JSON0, 'x'));
  const r = conn(() => ops.add_booking(k, { unit: 'وحدة دال', platform: 'Booking', checkin: '2027-02-01', checkout: '2027-02-02', ref: 'V1', guest_price: 583.28, commission: 86.22, status: 'قيد التحصيل' }));
  assert.ok(r.saved.warnings.some((x) => /ضريبة الغرفة/.test(x)));
  const r2 = conn(() => ops.update_booking(k, { booking: 'V1', guest_price: 507.2 }));
  assert.equal(r2.after.net, 408.05); assert.ok(!r2.after.warnings.some((x) => /ضريبة الغرفة/.test(x)));
});

test('عند منتصف الليل بتوقيت السعودية: «اليوم» يوم السعودية', () => {
  const o = Date.now; Date.now = () => Date.UTC(2026, 11, 31, 22, 0, 0);
  try { assert.equal(conn(() => new Qisma(makeApp, JSON0, 'x').app.today()), '2027-01-01'); } finally { Date.now = o; }
});
