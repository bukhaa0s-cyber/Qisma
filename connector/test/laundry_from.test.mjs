// تغيير جهة المغسلة من تاريخ دخول معيّن: الجديد بس يتغيّر، والقديم يبقى بالهللة. بدون أي مكتبة خارجية.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, APP_FILE } from '../build.mjs';
import { Qisma } from '../src/engine.mjs';
import { ops } from '../src/ops.mjs';
import { seed } from './fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const { makeApp } = await import(build(process.env.QISMA_HTML || path.join(here, '../..', APP_FILE), path.join(here, '../src/generated/app.mjs')));
const st = seed(304); st.units.find((u) => u.id === 'u_b').laundryBy = 'mgr';
st.bookings.push({ ...st.bookings[1], id: 'last', platform: 'مباشر', ref: '', checkin: '2027-03-30', checkout: '2027-03-31', gross: '', commission: '', net: 180, clean: 50, laundry: 0 });
const open = () => new Qisma(makeApp, JSON.stringify(st), 'x');
const edit = (q, set) => { q.click('editU', { id: 'u_b' }); for (const [k, v] of Object.entries(set)) q.set('u', k, v); q.save(); return q; };
const figs = (q) => q.S.bookings.map((b) => [b.id, q.app.R(b), q.app.steps(b, q.app.unitById(b.unitId))]);
const stmts = (q) => q.S.units.flatMap((u) => ['06', '07', '08', '09', '10', '11', '12'].map((m) => ops.owner_statement(q, { unit: u.id, month: '2026-' + m })));
const NEW = { laundryFrom: '2027-03-30', laundryBy2: 'owner' };
const book = (q, checkin, checkout, o = {}) => ops.add_booking(q, { unit: 'u_b', platform: 'مباشر', checkin, checkout, net: 200, status: 'قيد التحصيل', ...o }).saved;

test('الحجوزات المسجّلة وكشوفاتها ما تتغيّر بعد حفظ التاريخ', () => {
  const a = open(), q = edit(open(), NEW);
  assert.deepEqual(figs(q), figs(a)); assert.deepEqual(stmts(q), stmts(a));
});
test('من التاريخ وبعده: نظافة ومغسلة مبلغين، والصافي نص بالنص', () => {
  const q = edit(open(), NEW), r = book(q, '2027-04-10', '2027-04-11');
  assert.deepEqual(r.split, { me: 0, owner: 66, partners: { محمد: 66 }, costs: 68 });
  assert.deepEqual(r.transfers.filter((s) => ['clean', 'laundry'].includes(s.step)).map((s) => s.amount), [25, 25]);
  const e = ops.update_booking(q, { booking: 'last', cleaning: 25, laundry: 25 }); assert.deepEqual(e.after.split, e.before.split);
});
test('حجز دخوله قبل التاريخ يبقى على الجهة الأولى', () => {
  const s = book(edit(open(), NEW), '2027-03-20', '2027-03-21').split; assert.equal(s.owner - s.partners['محمد'], 25);
});
test('ما يرجع لورا على شهر مقفل، ولا ينحفظ ناقص', () => {
  assert.throws(() => edit(open(), { ...NEW, laundryFrom: '2026-07-01' }), /مقفل/);
  assert.throws(() => edit(open(), { laundryFrom: '2027-01-01' }), /مع بعض/);
  assert.throws(() => edit(open(), { laundryBy2: 'owner' }), /مع بعض/);
});
