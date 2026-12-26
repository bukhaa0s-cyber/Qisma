"""رسوم الدفع أونلاين في Booking (2.19% من سعر الغرفة لما الضيف يدفع لـBooking وهو يحوّل للبنك). بيانات وهمية.
python3 test_online_fee.py /path/qisma-v2.html"""
import json, sys
from playwright.sync_api import sync_playwright
path = sys.argv[1]
def B(id, ci, co, **k):
    return dict(dict(id=id, unitId='u1', apt='', platform='Booking', ref='R' + id, checkin=ci, checkout=co, gross=1000, commission=180, net='', fx='', clean=0,
                     laundry=0, deposit='', depositKept='', commVat=True, cashBy='', cashWho='', autoNet=True, status='مُحصّل', notes='', cxFee=False), **k)
bookings = [
    B('old', '2026-10-01', '2026-10-03'), B('old_empty', '2026-10-05', '2026-10-07', payVia=''), B('old_pp', '2026-10-09', '2026-10-11', payVia='paypal'),
    B('dec_no', '2026-12-01', '2026-12-03', roomVat='excl', payVia=''),
    B('auto', '2026-12-04', '2026-12-06', roomVat='excl', payVia='bank'),
    B('auto_incl', '2026-12-07', '2026-12-09', gross=1150, roomVat='incl', payVia='bank'),
    B('typed', '2026-12-10', '2026-12-12', roomVat='excl', payVia='bank', payFee=25.19),
    B('zero', '2026-12-13', '2026-12-15', roomVat='excl', payVia='bank', payFee=0),
    B('manual', '2026-12-16', '2026-12-18', roomVat='', payVia='bank', autoNet=False, net=700),
    B('twice', '2026-12-19', '2026-12-21', roomVat='excl', payVia='bank', commission=round(180 + 21.9 / 1.15, 2)),
    B('air', '2026-12-22', '2026-12-24', platform='Airbnb', gross='', commission='', net=500, payVia='bank'),
    B('cash', '2026-12-25', '2026-12-27', roomVat='excl', payVia='bank', cashBy='me'),
]
unit = dict(id='u1', name='وحدة', owner='مالك', rooms=1, mgmtPct=.2, myOwnPct=0, cleanFee=0, cleanBy='owner', laundryFee=0, laundryBy='owner', maintPct=0,
            maintBy='owner', suppliesPct=0, suppliesBy='owner', fxMode='off', ownerPhone='', waAuto='off', notes='', mohPct=.5, mohBase='mgmt')
seed = dict(units=[unit], bookings=bookings, expenses=[], ownerTx=[], payouts={}, mohPaid={}, transfers={}, commPaid={}, comm={}, target={}, claims=[], batches=[], pagr=[], recurring=[], closes={})
bad = 0
def check(name, ok, d=''):
    global bad
    bad += not ok; print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  -> ' + str(d)))
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(locale='ar-SA', viewport={'width': 1280, 'height': 900})
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith('file:') else r.abort())
    ctx.add_init_script("try{localStorage.setItem('qisma.v2'," + json.dumps(json.dumps(seed)) + ");}catch(e){}")
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + path); pg.wait_for_timeout(400); pg.evaluate("()=>{ authState='in'; render(); auditReset(); }")
    r = pg.evaluate("""()=>{ const o={}; S.bookings.forEach(b=>{ const u=unitById(b.unitId), c=calc(b,u), s={}; steps(b,u).forEach(x=>s[x.k]=Math.round(x.v*100)/100);
       o[b.id]={net:netOf(b),fee:psfOf(b),comm:commDue(b),s:s,sum:c.ownerNet+c.myNet+c.moh+c.costs,own:c.ownerNet,iss:checkBooking(b).map(x=>x.msg).join('|')}; }); return o; }""")
    for k in ('old', 'old_empty', 'old_pp', 'dec_no'):
        check('%s: بدون رسوم والصافي نفسه 793' % k, r[k]['net'] == 793 and r[k]['fee'] == 0 and 'psf' not in r[k]['s'], r[k])
    for k in ('auto', 'auto_incl'):
        check('%s: رسوم 21.90 من سعر الغرفة قبل الضريبة، والصافي 771.10' % k, (r[k]['fee'], r[k]['net'], r[k]['comm'], r[k]['s'].get('psf')) == (21.9, 771.1, 207, 21.9), r[k])
        check('%s: القسمة = الصافي' % k, abs(r[k]['sum'] - 771.1) < .011 and abs(r[k]['own'] - 616.88) < .011, r[k])
    check('الرقم المكتوب يغلب المحسوب', r['typed']['fee'] == 25.19 and r['typed']['net'] == 767.81, r['typed'])
    check('صفر مكتوب = بدون رسوم', r['zero']['fee'] == 0 and r['zero']['net'] == 793, r['zero'])
    check('صافي يدوي: الرقم المكتوب ما ينلمس', r['manual']['net'] == 700, r['manual'])
    check('الرسوم داخل العمولة: تنبيه بالخصم مرتين', 'مرتين' in r['twice']['iss'] and 'مرتين' not in r['auto']['iss'] + r['typed']['iss'], r['twice'])
    check('Airbnb ما تنطبق عليه', r['air']['net'] == 500 and r['air']['fee'] == 0, r['air'])
    check('كاش وأونلاين مع بعض: تنبيه', 'كاش' in r['cash']['iss'], r['cash'])
    g = pg.evaluate("()=>closeGroups('2026-12').filter(x=>x.k==='psf').map(x=>[Math.round(x.tot*100)/100,x.ids.length])")
    want = round(sum(r[k]['fee'] for k in r), 2)
    check('إغلاق الشهر: مجموعة الرسوم لحالها', g == [[want, len([k for k in r if r[k]['fee'] > 0])]], (g, want))
    csv = pg.evaluate("()=>toCSV().split('\\n').map(x=>x.split(',').pop())")
    check('ملف CSV: آخر عمود الرسوم', csv[0] == 'رسوم الدفع أونلاين' and '21.9' in csv, csv)
    for id in ('old', 'old_empty', 'old_pp'):
        pg.evaluate("(id)=>{ msg=''; ui.advB=true; modal={t:'b',data:Object.assign({},S.bookings.filter(b=>b.id===id)[0])}; render(); }", id)
        pg.fill('[data-b=notes]', 'x'); pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
        z = pg.evaluate("(id)=>{ const b=S.bookings.filter(b=>b.id===id)[0]; return [netOf(b),b.notes,b.payVia||'']; }", id)
        check('تعديل ملاحظة في %s ما يغيّر الصافي' % id, z == [793, 'x', 'paypal' if id == 'old_pp' else ''], z)
    # حجز جديد: لازم يختار
    n0 = pg.evaluate("()=>S.bookings.length")
    pg.evaluate("()=>{ msg=''; dialog=null; modal={t:'b',data:Object.assign({},BLANK_B,{unitId:'u1',checkin:'2026-12-28',checkout:'2026-12-30'})}; render(); }")
    pg.select_option('[data-b=platform]', 'Booking'); pg.wait_for_timeout(50)
    pg.fill('[data-b=ref]', 'N1'); pg.fill('[data-b=commission]', '170'); pg.fill('[data-b=gross]', '1000'); pg.select_option('[data-b=roomVat]', 'excl')
    pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
    check('حجز جديد بدون اختيار «دفع أونلاين؟» ما ينحفظ', pg.evaluate("()=>S.bookings.length") == n0)
    pg.select_option('[data-b=payVia]', 'bank'); pg.wait_for_timeout(50)
    check('خانة الرسوم تطلع بالرقم المحسوب', '21.90' in pg.evaluate("()=>document.querySelector('[data-b=payFee]').getAttribute('placeholder')"))
    pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
    z = pg.evaluate("()=>{ const b=S.bookings.filter(b=>b.ref==='N1')[0]; return b&&[b.payVia,psfOf(b),netOf(b)]; }")
    check('ينحفظ والصافي 1000 − 195.50 − 21.90 = 782.60', z == ['bank', 21.9, 782.6], z)
    # حجز منصة ثانية ما ينضاف له شي
    pg.evaluate("()=>{ msg=''; dialog=null; modal={t:'b',data:Object.assign({},BLANK_B,{unitId:'u1',platform:'مباشر',net:300,checkin:'2027-01-02',checkout:'2027-01-04',notes:'MB'})}; render(); }")
    pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
    z = pg.evaluate("()=>{ const b=S.bookings.filter(b=>b.notes==='MB')[0]; return b&&['payVia' in b,'payFee' in b,'roomVat' in b]; }")
    check('الحجز المباشر ما تنضاف له خانات Booking', z == [False, False, False], z)
    # شهر مقفل
    pg.evaluate("()=>{ closeMonth('2026-10'); commit(); msg=''; modal={t:'b',data:Object.assign({},S.bookings.filter(b=>b.id==='old')[0])}; render(); }")
    pg.select_option('[data-b=payVia]', 'bank'); pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
    check('شهر مقفل: إضافة رسوم مرفوضة', pg.evaluate("()=>netOf(S.bookings.filter(b=>b.id==='old')[0])") == 793 and pg.evaluate("()=>!!modal"))
    pg.evaluate("()=>{ modal=null; NAVFLAT.forEach(x=>{ view=x[0]; render(); if(/NaN|undefined/.test(document.querySelector('#app').textContent)) throw new Error('bad text in '+x[0]); }); }")
    check('كل الشاشات تنرسم بدون أخطاء', not errs, errs[:3])
    br.close()
print('SUMMARY online fee: %d failure(s)' % bad); sys.exit(1 if bad else 0)
