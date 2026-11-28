#!/usr/bin/env python3
"""مقارنة qisma.html (الحالية) و qisma-v2.html (الواجهة الجديدة) على نفس البيانات.

usage: compare_v1_v2.py qisma.html qisma-v2.html

لكل مجموعة بيانات (بيانات test_core + بيانات fuzz العشوائية بأكثر من بذرة):
  • يفتح الملفين بدون إنترنت (ما فيه Firebase ولا بيانات حقيقية).
  • يمر على كل الشاشات في الملفين (عشان لو الرسم غيّر شي في الحالة ينكشف).
  • يطلع لكل وحدة ولكل شهر: stmtDataFor / stmtData() / ownerBalance، ولكل شريك (محمد وغيره) ptAccount لكل وحدة وشهر.
  • يقارن كل رقم بالهللة (round(x*100)) — لازم يتطابق كل شي.
ويفحص على v2: وضع التجربة شغّال، ما يلمس 'qisma.v2' حتى بعد حفظ حجز، وما يقدر يوصل للسحابة.
"""
import json, sys, os, re
from playwright.sync_api import sync_playwright

V1, V2 = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
HERE = os.path.dirname(os.path.abspath(__file__))


def seed_from(file, argv):
    """يطلع dict البيانات من ملف اختبار موجود (بدون ما يشغّل جزء المتصفح)."""
    src = open(os.path.join(HERE, file), encoding='utf-8').read()
    src = src[:src.index('\nwith sync_playwright')]
    g = {'__name__': 'seedgen'}
    old = sys.argv
    sys.argv = argv
    try:
        exec(compile(src, file, 'exec'), g)
    finally:
        sys.argv = old
    return g['seed']


DATASETS = [('core', seed_from('test_core.py', ['x', V1]))]
for s in (3, 7, 11, 23):
    DATASETS.append(('fuzz-%d' % s, seed_from('fuzz.py', ['x', V1, str(s)])))
# نسخ بدون قائمة شركاء: الترحيل ينشئ «محمد» (p_moh) من نسب الوحدات — عشان حساب محمد ينفحص لكل وحدة وشهر
for name, sd in list(DATASETS):
    v = json.loads(json.dumps(sd)); v.pop('partners', None)
    DATASETS.append((name + '+moh', v))

EXTRACT = r"""()=>{
 const H=x=>Math.round(n(x)*100);
 const RAW=[];   // كل الأرقام الخام بالترتيب — للمقارنة الحرفية (معلومة إضافية)
 function walk(o,d){
  if(o==null) return o;
  if(typeof o==='number'){ RAW.push(o); return H(o); }
  if(typeof o==='string'||typeof o==='boolean') return o;
  if(d>6) return '…';
  if(Array.isArray(o)) return o.map(x=>walk(x,d+1));
  const r={}; Object.keys(o).sort().forEach(k=>{
   if(k==='u') return;                                   // كائن الوحدة نفسه (إعدادات، مو مخرجات)
   if(k==='b'&&o[k]&&o[k].id){ r.b=o[k].id; return; }    // الحجز: نكتفي برقمه
   r[k]=walk(o[k],d+1); });
  return r;
 }
 clearCaches();
 const out={stmt:{},stmtData:{},bal:{},pt:{}};
 const allM=monthsList().slice();
 S.units.forEach(u=>unitMonths(u.id).forEach(m=>{ if(allM.indexOf(m)<0) allM.push(m); }));
 allM.sort();
 S.units.forEach(u=>{
  allM.forEach(m=>{ out.stmt[u.id+'|'+m]=walk(stmtDataFor(u.id,m+'-01',lastDay(m)),0); });
  out.stmt[u.id+'|all']=walk(stmtDataFor(u.id,'',''),0);
  const ob=ownerBalance(u.id); out.bal[u.id]=walk(ob,0);
 });
 // stmtData() نفسها (تقرير المالك) — عبر حالة الشاشة
 const keep=JSON.stringify(ui);
 out.stmtData['default']=walk(stmtData(),0);
 S.units.forEach(u=>allM.forEach(m=>{ ui.repU=u.id; ui.repF=m+'-01'; ui.repT=lastDay(m);
   out.stmtData[u.id+'|'+m]=walk(stmtData(),0); }));
 ui=JSON.parse(keep);
 // حساب محمد (وأي شريك): لكل شهر وكل وحدة
 partners().forEach(p=>{
  out.pt[p.id]=ptAccount(p.id).map(x=>{ const per={}; S.units.forEach((u,i)=>{ per[u.id]=H(x.per[i]); });
    return {m:x.m,per:per,due:H(x.due),exp:H(x.exp),paid:H(x.paid),bal:H(x.bal),cnt:x.cnt,n:x.n}; });
  RAW.push.apply(RAW, ptAccount(p.id).reduce((a,x)=>a.concat(x.per,[x.due,x.exp,x.paid,x.bal]),[]));
 });
 out.counts={units:S.units.length,bookings:S.bookings.length,months:allM.length,partners:partners().length,
   stmt:Object.keys(out.stmt).length,stmtData:Object.keys(out.stmtData).length};
 return {out:out,raw:RAW};
}"""

# الأرقام الظاهرة في شاشة تقرير المالك لكل وحدة وشهر: صافي المستحق والمتبقي
# v1 من جدول الكشف، v2 من البطاقة العلوية (لو الشاشة الجديدة موجودة) — لازم يطلع نفس النص
SCREEN = r"""()=>{ const out={}; const keep=JSON.stringify(ui); const months=monthsList();
 S.units.forEach(u=>months.forEach(m=>{ ui.repU=u.id; ui.repF=m+'-01'; ui.repT=lastDay(m); view='rep'; render();
  const t=s=>s?s.textContent.replace(/[^0-9.,−-]/g,'').replace(/−/g,'-'):null;
  let due=null, rem=null;
  const big=document.querySelectorAll('.rbig-v');
  if(big.length){ due=t(big[0]); rem=t(big[1]); }
  else { const tot=document.querySelector('.sum tr.tot .v .num'); const r=document.querySelector('.sum tr.rem .v .num');
    if(tot){ due=t(tot); rem=r?t(r).replace(/^[−-]/,''):'0.00'; } }
  out[u.id+'|'+m]=[due,rem];
  // ملف PDF (stmtMarkup): نفس الرقمين
  const pd=document.createElement('div'); pd.innerHTML=stmtMarkup();
  let pdue=null, prem=null;
  if(pd.querySelector('[data-k=due]')){ pdue=t(pd.querySelector('[data-k=due]')); prem=t(pd.querySelector('[data-k=rem]')); }
  else { const tot=pd.querySelector('.sum tr.tot .v .num'); const r=pd.querySelector('.sum tr.rem .v .num');
    if(tot){ pdue=t(tot); prem=r?t(r).replace(/^[−-]/,''):'0.00'; } }
  out['pdf|'+u.id+'|'+m]=[pdue,prem];
  // نص ملخص الكشف (اللي يطلع في الـPDF) — لازم يطابق حرفياً
  const D=stmtDataFor(u.id,m+'-01',lastDay(m)); const d=document.createElement('div'); d.innerHTML=stmtSummary(D);
  out['sum|'+u.id+'|'+m]=d.textContent;
 }));
 ui=JSON.parse(keep); view='dash'; render(); return out; }"""

# كل نافذة (جديد/تعديل لكل نوع) + نافذة الحجز بأكثر من حالة: أسماء الخانات، الخيارات، العناوين، التنبيهات، الأوامر
MODALS = r"""()=>{ const out={}, keepV=view, keepUi=JSON.stringify(ui);
 const grab=()=>{ const m=document.querySelector('.modal'); if(!m) return null;
  const f=[], acts=[];
  m.querySelectorAll('*').forEach(el=>{ [...el.attributes].forEach(a=>{ if(!a.name.startsWith('data-')) return;
    if(a.name==='data-act') acts.push(a.value); else if(['data-v','data-d','data-id','data-k','data-tip','data-s','data-to','data-step','data-l'].indexOf(a.name)<0) f.push(a.name+'='+a.value); }); });
  m.querySelectorAll('select').forEach(s=>f.push('opts:'+(s.dataset.b||s.dataset.u||s.dataset.e||s.dataset.c||s.dataset.x||s.dataset.g||'')+':'+[...s.options].map(o=>o.value+'/'+o.text).join('|')));
  const labs=[...m.querySelectorAll('.f>span')].map(s=>s.textContent.trim());
  const alerts=[...m.querySelectorAll('.note,.warn')].map(s=>s.textContent.replace(/\s+/g,' ').trim());
  return {f:f.sort(), labs:labs.sort(), alerts:alerts.sort(), acts:[...new Set(acts)].sort()}; };
 msg=''; NAVFLAT.map(x=>x[0]).concat(['exp:claim','exp:rec']).forEach(v=>{
  const [vv,tab]=v.split(':'); view=vv; if(tab) ui.expTab=tab; render();
  const els=[...document.querySelectorAll('[data-act]')].filter(e=>/^(new|edit)/.test(e.dataset.act));
  const seen={};
  els.forEach((e,i)=>{ const k=e.dataset.act; if(seen[k]) return; seen[k]=1;
   view=vv; if(tab) ui.expTab=tab; render();
   const el=[...document.querySelectorAll('[data-act="'+k+'"]')][0]; if(!el) return;
   msg=''; el.click(); const g=grab(); if(g) out[v+'/'+k+(el.dataset.id?'#'+el.dataset.id:'')]=g; modal=null; dialog=null; msg=''; render(); });
 });
 // نافذة الحجز: كل منصة، والخيارات الإضافية مفتوحة، وكاش عند المالك، وحجز موجود
 const u=S.units[0];
 PLAT.forEach(pl=>{ [false,true].forEach(adv=>{ ui.advB=adv;
   modal={t:'b',data:Object.assign({},BLANK_B,{unitId:u.id,platform:pl,checkin:'2026-11-03',checkout:'2026-11-06',net:500,gross:pl==='Booking'?700:'',commission:pl==='Booking'?90:''})}; render();
   out['booking/'+pl+(adv?'+adv':'')]=grab(); }); });
 ui.advB=true; modal={t:'b',data:Object.assign({},BLANK_B,{unitId:u.id,platform:'مباشر',cashBy:'owner',checkin:'2026-11-03',checkout:'2026-11-02',net:500,cxFee:true})}; render();
 out['booking/cash-owner+bad-dates']=grab();
 S.bookings.slice(0,6).forEach(b=>{ modal={t:'b',data:Object.assign({},b)}; render(); out['booking/edit/'+b.id]=grab(); });
 modal=null; ui=JSON.parse(keepUi); ui.advB=false; view=keepV; render(); return out; }"""

VISIT = r"""()=>{ const errs=[];
 NAVFLAT.map(x=>x[0]).forEach(v=>{ try{ view=v; render(); }catch(e){ errs.push(v+': '+e); } });
 // لوحة القيادة لكل شهر
 try{ monthsList().forEach(m=>{ ui.dashMonth=m; view='dash'; render(); }); ui.dashMonth=''; view='dash'; render(); }catch(e){ errs.push('dash months: '+e); }
 return errs; }"""


def diff(a, b, path='', out=None, lim=12):
    out = [] if out is None else out
    if len(out) >= lim:
        return out
    if type(a) != type(b):
        out.append('%s: %r != %r' % (path, a, b))
    elif isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                out.append('%s.%s: missing in %s' % (path, k, 'v1' if k not in a else 'v2'))
            else:
                diff(a[k], b[k], path + '.' + k, out, lim)
    elif isinstance(a, list):
        if len(a) != len(b):
            out.append('%s: len %d != %d' % (path, len(a), len(b)))
        for i, (x, y) in enumerate(zip(a, b)):
            diff(x, y, '%s[%d]' % (path, i), out, lim)
    elif a != b:
        out.append('%s: %r != %r' % (path, a, b))
    return out


fails = 0
def report(ok, name, detail=''):
    global fails
    fails += 0 if ok else 1
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else '  -> ' + str(detail)))


def run(br, path, seed, mode):
    """mode: 'v1' | 'v2' (الافتراضي: تسجيل دخول وبيانات حقيقية) | 'demo' (?demo=1)"""
    ctx = br.new_context(locale='ar-SA', viewport={'width': 1280, 'height': 900})
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith('file:') else r.abort())
    ctx.add_init_script("try{ if(!sessionStorage.getItem('seeded')){ localStorage.clear(); localStorage.setItem('qisma.v2'," +
                        json.dumps(json.dumps(seed)) + "); sessionStorage.setItem('seeded','1'); } }catch(e){}")
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + path + ('?demo=1' if mode == 'demo' else ''))
    pg.wait_for_timeout(500)
    gate = None
    if mode == 'v2':
        # أول ما يفتح الرابط: لازم تطلع شاشة تسجيل الدخول، والتطبيق على بياناتك الحقيقية (مثل qisma.html)
        gate = pg.evaluate("""()=>({demo:DEMO, cloud:CLOUD_ENABLED, ls:LS, signIn:!!document.querySelector('[data-act=signIn]'),
           app:!!document.querySelector('.shell'), demoBar:!!document.querySelector('.demo-bar')})""")
    pg.evaluate("()=>{ authState='in'; render(); }")
    before = pg.evaluate("()=>JSON.stringify(S)")
    errs += pg.evaluate(VISIT)
    res = {}
    if mode != 'demo':
        res = pg.evaluate(EXTRACT)
        res['screen'] = pg.evaluate(SCREEN)
        res['modals'] = pg.evaluate(MODALS)
    after = pg.evaluate("()=>JSON.stringify(S)")
    extra = {'gate': gate}
    if mode == 'demo':
        extra = pg.evaluate("""()=>{ const r={demo:DEMO, cloud:CLOUD_ENABLED, ls:LS};
          try{ qcol(); r.qcol='open'; }catch(e){ r.qcol='blocked'; }
          return r; }""")
        # حفظ حجز فعلي عبر الواجهة — لازم ينكتب في qisma.demo بس
        real0 = pg.evaluate("()=>localStorage.getItem('qisma.v2')")
        pg.evaluate("""()=>{ const u=S.units[0]; modal={t:'b',data:Object.assign({},BLANK_B,{unitId:u.id,platform:'مباشر',status:'مُحصّل',ref:'DEMO1',checkin:'2026-11-03',checkout:'2026-11-05',net:333})}; render(); }""")
        pg.click('[data-act=saveM]')
        pg.wait_for_timeout(400)
        pg.evaluate("()=>save(true)")
        pg.evaluate("()=>{ window.dispatchEvent(new Event('beforeunload')); }")
        extra['saved'] = pg.evaluate("()=>JSON.parse(localStorage.getItem('qisma.demo')||'{}').bookings.length")
        extra['realSame'] = pg.evaluate("()=>localStorage.getItem('qisma.v2')") == real0 == json.dumps(seed)
        extra['keys'] = pg.evaluate("()=>Object.keys(localStorage).sort()")
    ctx.close()
    return res, errs, before == after, extra


with sync_playwright() as p:
    try:
        br = p.chromium.launch()
    except Exception:  # نسخة playwright مختلفة عن المتصفح المثبّت
        br = p.chromium.launch(executable_path='/opt/pw-browsers/chromium')
    for name, seed in DATASETS:
        r1, e1, st1, _ = run(br, V1, seed, 'v1')
        r2, e2, st2, g2 = run(br, V2, seed, 'v2')
        _, e3, _, x2 = run(br, V2, seed, 'demo')
        g = g2['gate']
        report(g['demo'] is False and g['cloud'] is True and g['ls'] == 'qisma.v2' and g['signIn'] and not g['app'] and not g['demoBar'],
               '[%s] v2 opens on the Google sign-in screen, real data key, cloud on (same as qisma.html)' % name, g)
        report(not e3, '[%s] v2 ?demo=1 renders every screen without errors' % name, e3[:3])
        report(not e1, '[%s] v1 renders every screen without errors' % name, e1[:3])
        report(not e2, '[%s] v2 renders every screen without errors' % name, e2[:3])
        report(st1 and st2, '[%s] rendering does not change the data (v1=%s v2=%s)' % (name, st1, st2))
        c = r1['out']['counts']
        for k in ('stmt', 'stmtData', 'bal', 'pt'):
            d = diff(r1['out'][k], r2['out'][k], k)
            report(not d, '[%s] %s identical to the halala (%d entries)' % (name, k, len(r1['out'][k])), d)
        d = diff(r1['screen'], r2['screen'], 'screen')
        report(not d, '[%s] owner report: due/remaining on screen + in PDF + statement summary text identical (%d)' % (name, len(r1['screen'])), d)
        m1, m2 = r1['modals'], r2['modals']
        dm = []
        for k in sorted(set(m1) | set(m2)):
            a, b = m1.get(k), m2.get(k)
            if b is None:
                if '#' not in k:   # نافذة سجل معيّن (أول زر تعديل في الشاشة) — ممكن يختلف أول سجل ظاهر؛ نوافذ الحجوزات تنفحص كلها تحت booking/edit
                    dm.append('%s: missing in v2' % k)
                continue
            if a is None:   # اختصار جديد في v2 (مثلاً من لوحة القيادة) — النافذة نفسها تنفحص من شاشتها الأصلية
                continue
            for part in ('f', 'labs', 'alerts'):
                if a[part] != b[part]:
                    dm.append('%s.%s: v1-only %s / v2-only %s' % (k, part, sorted(set(a[part]) - set(b[part]))[:4], sorted(set(b[part]) - set(a[part]))[:4]))
            lost = set(a['acts']) - set(b['acts'])
            if lost: dm.append('%s.acts lost in v2: %s' % (k, sorted(lost)))
        report(not dm, '[%s] every window keeps all its fields, options, labels, alerts and actions (%d windows)' % (name, len(m1)), dm[:6])
        report(r1['raw'] == r2['raw'], '[%s] raw floats identical too (%d numbers)' % (name, len(r1['raw'])))
        report(x2.get('demo') is True and x2.get('cloud') is False and x2.get('ls') == 'qisma.demo' and x2.get('qcol') == 'blocked',
               '[%s] v2 ?demo=1: no cloud, own storage key' % name, x2)
        report(x2.get('realSame') is True and x2.get('saved') == len(seed['bookings']) + 1,
               '[%s] v2 ?demo=1: a saved booking goes to qisma.demo only; qisma.v2 untouched' % name, x2)
        bad_keys = [k for k in x2.get('keys', []) if k.startswith('qisma') and not k.startswith('qisma.demo') and k != 'qisma.v2']
        report(not bad_keys, '[%s] v2 wrote no other qisma.* keys' % name, bad_keys)
        print('     counts:', c, 'partners:', sorted(r1['out']['pt']))
    br.close()

print('ALL MATCH' if not fails else '%d CHECK(S) FAILED' % fails)
sys.exit(1 if fails else 0)
