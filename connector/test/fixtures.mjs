// بيانات وهمية بالكامل
const U = (id, name, owner, mgmt, own, o = {}) => ({ id, name, owner, rooms: 1, mgmtPct: mgmt, myOwnPct: own, cleanFee: 0, cleanBy: 'owner', laundryFee: 0, laundryBy: 'owner', maintPct: 0, maintBy: 'owner', suppliesPct: 0, suppliesBy: 'owner', fxMode: 'off', ownerPhone: '', waAuto: 'off', airbnb: '', booking: '', gathern: '', maps: '', notes: '', mohPct: 0, mohBase: 'mgmt', ...o });
export const units = [
  U('u_a', 'وحدة ألف', 'مالك١', 0.15, 1, { fxMode: 'mine', cleanFee: 25, laundryFee: 25, mohPct: 0.15, mohBase: 'mynet' }),
  U('u_b', 'وحدة باء', 'مالك٢', 0, 0.5, { maintPct: 0.09, fxMode: 'shared', cleanFee: 25, laundryFee: 25, mohPct: 1, mohBase: 'mynet' }),
  U('u_c', 'وحدة جيم', 'مالك٢', 0.35, 0, { maintPct: 0.09, fxMode: 'shared', cleanFee: 50, laundryFee: 30, cleanBy: 'mgr', mohPct: 0.5 }),
  U('u_d', 'وحدة دال', 'مالك٣', 0.2, 0, { cleanFee: 40, laundryFee: 20, mohPct: 0.5, ownerPhone: '966500000000', waAuto: 'on' }),
  U('u_e', 'مبنى هاء', 'مالك٤', 0.15, 0, { rooms: 9, mohPct: 0.5 }),
];
export function rng(seed) { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export function seed(n = 304, sd = 5) {
  const r = rng(sd), P = ['Airbnb', 'Booking', 'Gathern', 'Google', 'مباشر'], bookings = [], transfers = {};
  const next = {};
  for (let i = 0; i < n; i++) {
    const u = units[i % 5], p = P[Math.floor(r() * 5)]; const nt = 1 + Math.floor(r() * 4);
    const st = next[u.id] || Date.UTC(2026, 5, 1); next[u.id] = st + (nt + Math.floor(r() * 2)) * 864e5;
    const g = Math.round((150 + r() * 900) * 100) / 100, bk = p === 'Booking';
    const b = { id: 'b' + i, unitId: u.id, apt: '', platform: p, ref: 'R' + (1000 + i), checkin: iso(st), checkout: iso(st + nt * 864e5), gross: bk ? g : '', commission: bk ? Math.round(g * 17) / 100 : '', net: bk ? '' : g, fx: '', clean: u.cleanFee, laundry: u.laundryFee, deposit: '', depositKept: '', commVat: true, cashBy: '', cashWho: '', autoNet: true, status: r() < 0.7 ? 'مُحصّل' : 'قيد التحصيل', notes: 'ضيف ' + i, cxFee: false };
    if (r() < 0.3) transfers[b.id] = { owner: true };
    bookings.push(b);
  }
  return { units: structuredClone(units), bookings, expenses: [{ id: 'e1', date: '2026-11-05', unitId: 'u_b', category: 'كهرباء', description: 'فاتورة', amount: 210.5, paidBy: 'أنا', chargeTo: 'shared', collected: 'غير محصّل' }],
    ownerTx: [], payouts: {}, mohPaid: {}, transfers, commPaid: {}, comm: {}, target: {}, claims: [], batches: [{ id: 'bt1', from: '2026-09-01', to: '2026-09-15', date: '2026-09-16', usd: 500, sar: 9000 }],
    recurring: [{ id: 'r1', kind: 'fixed', unitId: 'u_a', category: 'إنترنت', description: 'إنترنت', amount: 99, day: 1, from: '2026-10', paidBy: 'أنا', chargeTo: 'mgr', active: true }],
    closes: { '2026-08': { at: 1, by: 'x', units: {} } } };
}
