// يشغّل كود قِسمة كأن أحد فاتح التطبيق ويضغط أزراره: يفتح النموذج، يعبّي الخانات، ويضغط «حفظ».
// كل فحص ومنع (شهر مقفل، حجز مكرر، رقم حجز ناقص…) يصير من كود التطبيق نفسه.
export class QismaError extends Error {
  constructor(message, extra) { super(message); Object.assign(this, extra || {}); }
}

// التطبيق يقرأ «اليوم» من ساعة الجهاز، والخادم على توقيت عالمي — نعطيه توقيت السعودية (+3 طول السنة)
const RIYADH = 3 * 3600e3;
class RiyadhDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(Date.now() + RIYADH); }
}

const sameDay = (d) => { const x = new Date(d + 'T00:00:00Z'); return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d; };
const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[k]));
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
function attrs(src) {
  const o = {};
  for (const m of src.matchAll(/([a-zA-Z][\w-]*)(?:="([^"]*)")?/g)) o[m[1]] = m[2] === undefined ? '' : unesc(m[2]);
  return o;
}
// خانات النموذج من نفس HTML اللي يرسمه التطبيق
export function parseForm(html) {
  const out = []; let sel = null;
  const re = /<(input|select|option|textarea)\b((?:[^>"]|"[^"]*")*)>|<\/(select|textarea)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[3]) { if (m[3] === 'select' && sel) { if (sel.value === undefined) sel.value = sel.options[0] ? sel.options[0].value : ''; sel = null; } continue; }
    const a = attrs(m[2]);
    if (m[1] === 'option') {
      const end = html.indexOf('</option>', re.lastIndex), label = unesc(html.slice(re.lastIndex, end).replace(/<[^>]*>/g, ''));
      const o = { value: a.value !== undefined ? a.value : label, label };
      if (sel) { sel.options.push(o); if ('selected' in a) sel.value = o.value; }
      continue;
    }
    const el = { tagName: m[1].toUpperCase(), type: m[1] === 'select' ? 'select-one' : (a.type || 'text'), dataset: {}, disabled: 'disabled' in a, options: null, closest: () => el };
    for (const k of Object.keys(a)) if (k.startsWith('data-')) el.dataset[camel(k.slice(5))] = a[k];
    if (m[1] === 'select') { el.options = []; el.value = undefined; sel = el; }
    else if (m[1] === 'textarea') el.value = unesc(html.slice(re.lastIndex, html.indexOf('</textarea>', re.lastIndex)));
    else el.value = a.value || '';
    out.push(el);
  }
  return out;
}

export class Qisma {
  constructor(makeApp, json, who) {
    const on = {}, store = new Map();
    this.opened = []; this.form = []; this.on = on; this.store = store;
    const dummy = () => ({ innerHTML: '', style: {}, dataset: {}, setAttribute() {}, appendChild() {}, removeChild() {} });
    const app = dummy(), self = this;
    const document = {
      body: dummy(), visibilityState: 'visible',
      addEventListener: (t, f) => { (on[t] = on[t] || []).push(f); },
      querySelector: (s) => (s === '#app' ? app : s === '[data-act="saveM"]' ? { click: () => self.click('saveM') } : null),
      querySelectorAll: (s) => { const m = /^\[data-([\w-]+)\]$/.exec(s); return m ? self.form.filter((e) => e.dataset[camel(m[1])] !== undefined) : []; },
      getElementById: () => null, createElement: dummy,
    };
    const localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); },
    };
    const window = { addEventListener() {}, open: (u) => { self.opened.push(String(u)); return null; } };
    const a = this.app = makeApp({ window, document, localStorage, navigator: {}, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, Date: RiyadhDate });
    // نفس خطوات التطبيق لما توصله نسخة السحابة (onCloudSnap)
    const remote = JSON.parse(json);
    if (!remote || !remote.units) throw new QismaError('بيانات قِسمة ما انقرت صح، فما كمّلت.');
    a.S = a.migrate(Object.assign(a.blank(), remote));
    a.auditReset(); a.cloudUser = { email: who };
    this.generated = a.recurGen(); if (this.generated) a.commit();
    a.msg = '';
  }
  get S() { return this.app.S; }
  json() { return JSON.stringify(this.app.S); }
  audit() { return JSON.parse(this.store.get(this.app.auditKey) || '[]'); }

  fire(type, target) { const ev = { target, preventDefault() {}, stopPropagation() {} }; (this.on[type] || []).forEach((f) => f(ev)); }
  refresh() { this.form = this.app.modal ? parseForm(this.app.renderModal()) : []; }
  click(act, data) { const el = { dataset: Object.assign({ act }, data), closest: () => el }; this.fire('click', el); this.refresh(); }
  field(attr, k) { return this.form.find((e) => e.dataset[attr] === k); }
  // تعبئة خانة وحدة مثل ما يعبّيها المستخدم (كتابة ثم خروج من الخانة)
  set(attr, k, v) {
    let el = this.field(attr, k);
    if (!el && attr === 'b' && !this.app.ui.advB) { this.click('togAdv'); el = this.field(attr, k); }
    if (!el) throw new QismaError('الخانة «' + k + '» مو موجودة لهذا النوع من الحجز في نسخة قِسمة الحالية.');
    let s = typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v == null ? '' : v);
    if (el.options) {
      const o = el.options.find((x) => x.value === s) || el.options.find((x) => x.label === s);
      if (!o) throw new QismaError('القيمة «' + s + '» مو من خيارات «' + k + '». الخيارات: ' + el.options.map((x) => x.value || x.label).join('، '));
      s = o.value;
    } else if (el.type === 'number' && s !== '' && !Number.isFinite(Number(s))) throw new QismaError('«' + k + '» لازم يكون رقم.');
    el.value = s;
    this.fire('input', el); this.fire('change', el); this.refresh();
  }
  dates(ci, co) {
    for (const d of [ci, co]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '') || !sameDay(d)) throw new QismaError('التاريخ «' + d + '» مو صحيح. اكتبه بصيغة YYYY-MM-DD.');
    if (co <= ci) throw new QismaError('تاريخ الخروج لازم يكون بعد الدخول.');
    const m = this.app.modal.data;
    if (m.checkin && !m.checkout) { m.checkin = ''; }
    this.click('pickD', { d: ci }); this.click('pickD', { d: co });
  }
  // يضغط حفظ. يرمي خطأ لو التطبيق رفض، ويسأل لو رقم الحجز مسجّل من قبل
  save(dupOk) {
    this.app.msg = '';
    this.click('saveM');
    if (this.app.dialog) {
      const q = this.app.dialog.msg;
      if (!dupOk) throw new QismaError(q, { needs: 'confirm_duplicate' });
      this.click('dlgYes');
    }
    if (this.app.modal || this.app.dialog) throw new QismaError(this.app.msg || 'قِسمة رفضت الحفظ.');
  }
}
