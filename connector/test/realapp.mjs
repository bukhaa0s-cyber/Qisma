// قِسمة الحقيقية (qisma.html كما هو) داخل DOM كامل، تُضغط أزرارها وتُعبّى خاناتها فعلياً — المرجع اللي نقارن عليه
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
export class RealApp {
  constructor(file, json) {
    const html = readFileSync(file, 'utf8').replace(/<script src=[^>]*><\/script>/g, '');
    this.dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.test/', virtualConsole: new VirtualConsole(),
      beforeParse(w) { w.localStorage.setItem('qisma.v2', json); w.open = (u) => { w.__opened = u; }; w.setInterval = () => 0; w.setTimeout = () => 0; } });
    this.w = this.dom.window;
    this.w.eval(`authState='in'; S=migrate(Object.assign(blank(),JSON.parse(${JSON.stringify(json)}))); auditReset(); if(recurGen()) commit(); else render();`);
  }
  get d() { return this.w.document; }
  ev(x) { return this.w.eval(x); }
  click(sel) { const e = this.d.querySelector(sel); if (!e) throw new Error('no ' + sel); e.dispatchEvent(new this.w.MouseEvent('click', { bubbles: true, cancelable: true })); }
  set(attr, k, v) {
    let e = this.d.querySelector(`[data-${attr}="${k}"]`); if (!e) { this.click('[data-act="togAdv"]'); e = this.d.querySelector(`[data-${attr}="${k}"]`); }
    e.value = typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
    e.dispatchEvent(new this.w.Event('input', { bubbles: true })); e.dispatchEvent(new this.w.Event('change', { bubbles: true }));
  }
  day(iso) { for (let i = 0; i < 60; i++) { if (this.d.querySelector(`[data-act="pickD"][data-d="${iso}"]`)) return this.click(`[data-act="pickD"][data-d="${iso}"]`);
    const ym = this.ev(`modal.data.calYm||(modal.data.checkin||today()).slice(0,7)`); this.click(`[data-act="mShift"][data-d="${iso.slice(0, 7) < ym ? -1 : 1}"]`); } throw new Error('day ' + iso); }
  state() { return JSON.parse(this.ev('JSON.stringify(S)')); }
  close() { this.w.close(); }
}
