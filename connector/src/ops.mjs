// العمليات اللي يقدر عليها الموصّل. ما فيه حذف، ولا تغيير لإعدادات الوحدات أو نسب الشركاء.
import { QismaError } from './engine.mjs';

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const need = (c, m) => { if (!c) throw new QismaError(m); };
const norm = (s) => String(s || '').trim().toLowerCase();

export function findUnit(q, key, withArchived) {
  const U = q.S.units, k = norm(key);
  need(k, 'حدد الوحدة.');
  const L = U.filter((u) => u.id === key || norm(u.name) === k);
  const P = L.length ? L : U.filter((u) => norm(u.name).includes(k));
  need(P.length === 1, (P.length ? 'فيه أكثر من وحدة بهذا الاسم' : 'ما لقيت وحدة باسم «' + key + '»') + '. الوحدات: ' + U.filter((u) => !u.archived).map((u) => u.name).join('، '));
  need(withArchived || !P[0].archived, 'الوحدة «' + P[0].name + '» مؤرشفة.');
  return P[0];
}
function findBooking(q, key) {
  const id = String(key || '').trim(); need(id, 'حدد الحجز.');
  const L = q.S.bookings.filter((b) => b.id === id);
  const M = L.length ? L : q.S.bookings.filter((b) => norm(b.ref) === norm(id));
  need(M.length, 'ما لقيت حجز بهذا الرقم.');
  need(M.length === 1, 'فيه ' + M.length + ' حجوزات بنفس الرقم. استخدم id: ' + M.map((b) => b.id + ' (' + b.checkin + ')').join('، '));
  return M[0];
}

export function viewBooking(q, b, full) {
  const a = q.app, u = a.unitById(b.unitId), r = a.R(b);
  const o = {
    id: b.id, unit: u ? u.name : '', apt: b.apt || undefined, platform: b.platform, ref: b.ref || '', checkin: b.checkin, checkout: b.checkout,
    nights: a.nights(b), status: b.status, notes: b.notes || undefined,
    guest_price: r2(b.gross), commission_with_vat: r2(a.commDue(b)), net: r2(a.netOf(b)),
    split: { me: r2(r.myNet), owner: r2(r.ownerNet), partners: Object.fromEntries(Object.entries(r.parts || {}).map(([k, v]) => [a.ptName(k), r2(v)])), costs: r2(r.costs) },
  };
  if (a.roomVat && a.roomVat(b) > 0) o.room_vat = r2(a.roomVat(b));
  if (a.psfOf && a.psfOf(b) > 0) o.online_payment_fee = r2(a.psfOf(b));
  if (full) {
    o.fields = Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'calYm'));
    o.total_income = r2(r.base); o.fx = r2(r.fxAmt); o.mgmt_fee = r2(r.mgmtFee);
    o.transfers = a.steps(b, u).map((s) => ({ step: s.k, label: s.l, amount: r2(s.v), done: !!a.isDone(b, s.k) }));
    o.warnings = warnings(q, b);
  }
  return o;
}
// تنبيهات التطبيق + تنبيه لو السعر شكله شامل ضريبة الغرفة (العمولة تطلع 15% أو 17% من السعر÷1.15)
function warnings(q, b) {
  const W = q.app.checkBooking(b).map((x) => x.msg);
  if (b.platform === 'Booking' && !(q.app.roomVat && b.roomVat !== undefined) && Number(b.gross) > 0 && Number(b.commission) > 0) {
    const rate = Number(b.commission) / (Number(b.gross) / 1.15);
    if ([0.15, 0.17].some((x) => Math.abs(rate - x) < 0.0006)) W.push('السعر شكله شامل ضريبة الغرفة 15%: العمولة ' + (rate * 100).toFixed(1) + '% من السعر قبل الضريبة (' + r2(b.gross / 1.15) + '). تأكد من صفحة الحجز.');
  }
  return W;
}

const B = { ref: 'ref', apt: 'apt', guest_price: 'gross', commission: 'commission', commission_excludes_vat: 'commVat', net: 'net', auto_net: 'autoNet',
  room_vat: 'roomVat', online_payment_fee: 'payFee', fx: 'fx', cleaning: 'clean', laundry: 'laundry', status: 'status', cancellation_fee: 'cxFee', paid_via: 'payVia',
  cash_received_by: 'cashBy', deposit: 'deposit', deposit_kept: 'depositKept', notes: 'notes' };
// الترتيب مهم: المنصة والوحدة تعبّي أشياء تلقائياً (الحالة والنظافة)، والقيم المكتوبة تجي بعدها
const ORDER = ['paid_via', 'cancellation_fee', 'ref', 'apt', 'guest_price', 'commission', 'commission_excludes_vat', 'auto_net', 'net', 'room_vat', 'online_payment_fee', 'fx', 'cleaning', 'laundry', 'status', 'cash_received_by', 'deposit', 'deposit_kept', 'notes'];

function fill(q, a, isNew) {
  if (a.platform !== undefined) q.set('b', 'platform', a.platform);
  if (a.unit !== undefined) q.set('b', 'unitId', findUnit(q, a.unit).id);
  const cur = q.app.modal.data;
  need(a.online_payment_fee === undefined || (a.paid_via ?? cur.payVia) === 'bank', 'رسوم الدفع أونلاين تنكتب بس لحجز Booking دفعه الضيف أونلاين (paid_via = bank).');
  if (a.checkin !== undefined || a.checkout !== undefined || isNew) q.dates(a.checkin ?? cur.checkin, a.checkout ?? cur.checkout);
  for (const k of ORDER) if (a[k] !== undefined && a[k] !== null) q.set('b', B[k], a[k]);
}
const diff = (o, x) => Object.fromEntries([...new Set([...Object.keys(o), ...Object.keys(x)])].filter((k) => k !== 'calYm' && String(o[k] ?? '') !== String(x[k] ?? '')).map((k) => [k, [o[k] ?? null, x[k] ?? null]]));

export const ops = {
  overview(q) {
    const a = q.app;
    return {
      today: a.today(), bookings: q.S.bookings.length, expenses: q.S.expenses.length, closed_months: Object.keys(q.S.closes || {}),
      units: q.S.units.map((u) => ({ name: u.name, id: u.id, owner: u.owner, archived: !!u.archived || undefined, rooms: u.rooms, management_pct: r2(u.mgmtPct * 100), my_ownership_pct: r2(u.myOwnPct * 100), cleaning_fee: r2(u.cleanFee), laundry_fee: r2(u.laundryFee) })),
    };
  },
  list_bookings(q, a) {
    const u = a.unit ? findUnit(q, a.unit, true) : null, t = norm(a.text), lim = Math.min(Math.max(1, a.limit || 40), 200);
    const L = q.S.bookings.filter((b) => (!u || b.unitId === u.id) && (!a.platform || b.platform === a.platform) && (!a.status || b.status === a.status) &&
      (!a.from || b.checkin >= a.from) && (!a.to || b.checkin <= a.to) && (!t || norm([b.ref, b.notes, b.apt].join(' ')).includes(t)))
      .sort((x, y) => String(y.checkin).localeCompare(String(x.checkin)));
    return { total: L.length, shown: Math.min(L.length, lim), bookings: L.slice(0, lim).map((b) => viewBooking(q, b)) };
  },
  get_booking(q, a) { return viewBooking(q, findBooking(q, a.booking), true); },
  add_booking(q, a) {
    q.click('newBQ'); fill(q, a, true);
    const before = new Set(q.S.bookings.map((b) => b.id));
    q.save(a.confirm_duplicate === true);
    const b = q.S.bookings.find((x) => !before.has(x.id)); need(b, 'الحجز ما انحفظ.');
    const same = q.S.bookings.length === before.size + 1; need(same, 'عدد الحجوزات ما طلع مثل المتوقع، فما كمّلت.');
    return withOwnerNote(q, { saved: viewBooking(q, b, true) });
  },
  update_booking(q, a) {
    const old = findBooking(q, a.booking);
    need(!old.contractId, 'هذي دفعة من عقد شهري. عدّلها من شاشة «الإيجار الشهري» في قِسمة.');
    const { booking, dry_run, confirm_duplicate, ...ch } = a; need(Object.keys(ch).length, 'ما ذكرت وش يتغيّر.');
    const was = viewBooking(q, old, false), prev = Object.assign({}, old);
    q.click('editB', { id: old.id }); fill(q, ch, false); q.save(confirm_duplicate === true);
    const b = q.S.bookings.find((x) => x.id === old.id), now = viewBooking(q, b, true);
    return { changed: diff(prev, b), before: { net: was.net, split: was.split, status: was.status }, after: now };
  },
  set_transfer(q, a) {
    const b = findBooking(q, a.booking), u = q.app.unitById(b.unitId), st = q.app.steps(b, u).find((s) => s.k === a.step);
    need(st, 'الخطوة «' + a.step + '» مو موجودة لهذا الحجز. الموجود: ' + q.app.steps(b, u).map((s) => s.k + ' = ' + s.l).join('، '));
    if (!!q.app.isDone(b, a.step) !== a.done) {
      q.app.msg = ''; q.click('togStep', { id: b.id, k: a.step });
      need(!!q.app.isDone(q.S.bookings.find((x) => x.id === b.id), a.step) === a.done, q.app.msg || 'ما تغيّرت الخطوة.');
    }
    return { step: st.l, amount: r2(st.v), done: a.done, booking: viewBooking(q, findBooking(q, b.id), true) };
  },
  list_expenses(q, a) {
    const u = a.unit ? findUnit(q, a.unit, true) : null, lim = Math.min(Math.max(1, a.limit || 40), 200);
    const L = q.S.expenses.filter((e) => (!u || e.unitId === u.id) && (!a.from || e.date >= a.from) && (!a.to || e.date <= a.to)).sort((x, y) => String(y.date).localeCompare(String(x.date)));
    return { total: L.length, sum: r2(L.reduce((s, e) => s + (Number(e.amount) || 0), 0)), expenses: L.slice(0, lim).map((e) => viewExpense(q, e)) };
  },
  add_expense(q, a) {
    const u = findUnit(q, a.unit);
    const dup = q.S.expenses.filter((e) => e.unitId === u.id && e.date === a.date && Number(e.amount) === Number(a.amount));
    if (dup.length && a.confirm_duplicate !== true) throw new QismaError('فيه مصروف مسجّل بنفس الوحدة والتاريخ والمبلغ: ' + (dup[0].description || dup[0].category), { needs: 'confirm_duplicate' });
    const before = new Set(q.S.expenses.map((e) => e.id));
    q.click('newEQ'); fillExpense(q, a); q.save();
    const e = q.S.expenses.find((x) => !before.has(x.id)); need(e, 'المصروف ما انحفظ.');
    return { saved: viewExpense(q, e) };
  },
  update_expense(q, a) {
    const old = q.S.expenses.find((e) => e.id === a.expense_id); need(old, 'ما لقيت المصروف.');
    const { expense_id, dry_run, ...ch } = a; need(Object.keys(ch).length, 'ما ذكرت وش يتغيّر.');
    const prev = Object.assign({}, old);
    q.click('editE', { id: old.id }); fillExpense(q, ch); q.save();
    const e = q.S.expenses.find((x) => x.id === old.id);
    return { changed: diff(prev, e), after: viewExpense(q, e) };
  },
  owner_statement(q, a) {
    const u = findUnit(q, a.unit, true); need(/^\d{4}-(0[1-9]|1[0-2])$/.test(a.month || ''), 'اكتب الشهر بصيغة YYYY-MM.');
    const D = q.app.stmtDataFor(u.id, a.month + '-01', q.app.lastDay(a.month));
    return { unit: u.name, owner: u.owner, month: a.month, closed: !!D.closed, bookings: D.rows.length, nights: D.T.nt, income: r2(D.T.base), management: r2(D.T.mg), deductions: r2(D.T.ded),
      owner_share: r2(D.T.own), expenses: r2(D.exT), compensations: r2(D.clT), adjustments: r2(D.adj), due_to_owner: r2(D.dueT), cash_owner_took: r2(D.cashT), transferred: r2(D.trf), remaining: r2(D.remain) };
  },
};
function fillExpense(q, a) {
  if (a.date !== undefined) {
    need(/^\d{4}-\d{2}-\d{2}$/.test(a.date) && new Date(a.date + 'T00:00:00Z').toString() !== 'Invalid Date' && new Date(a.date + 'T00:00:00Z').toISOString().slice(0, 10) === a.date, 'التاريخ لازم يكون بصيغة YYYY-MM-DD.');
    q.set('e', 'date', a.date);
  }
  if (a.unit !== undefined) q.set('e', 'unitId', findUnit(q, a.unit).id);
  for (const [k, f] of [['category', 'category'], ['description', 'description'], ['amount', 'amount'], ['paid_by', 'paidBy'], ['collected', 'collected'], ['charge_to', 'chargeTo']]) if (a[k] !== undefined) q.set('e', f, a[k]);
}
function viewExpense(q, e) {
  const u = q.app.unitById(e.unitId);
  return { id: e.id, date: e.date, unit: u ? u.name : '', category: e.category, description: e.description || '', amount: r2(e.amount), paid_by: e.paidBy, charge_to: e.chargeTo, collected: e.collected, owner_part: r2(q.app.ownerCut(e, u)), my_part: r2(q.app.myCut(e, u)) };
}
// نص رسالة المالك من كود التطبيق. الإرسال نفسه (لو كان مفعّل) يصير بعد الحفظ في mcp.mjs
function withOwnerNote(q, o) {
  const b = q.S.bookings.find((x) => x.id === o.saved.id), u = q.app.unitById(b.unitId);
  const opened = q.opened.map((x) => /[?&]text=([^&]*)/.exec(x)).filter(Boolean)[0];   // نسخة من قِسمة ما فيها ownerNote
  if (q.app.ownerNote) { if (u && u.ownerPhone && ['on', 'send'].includes(u.waAuto)) o.owner_message_not_sent = q.app.ownerNote(b); }
  else if (opened) o.owner_message_not_sent = decodeURIComponent(opened[1]);
  return o;
}
export const WRITES = new Set(['add_booking', 'update_booking', 'set_transfer', 'add_expense', 'update_expense']);
