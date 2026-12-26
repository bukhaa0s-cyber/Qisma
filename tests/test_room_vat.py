#!/usr/bin/env python3
"""ضريبة الغرفة 15% في حجوزات Booking (بيانات تجريبية فقط).
usage: test_room_vat.py /path/to/qisma.html
يفحص: الحجوزات القديمة أرقامها نفسها، الحساب بالحالات الثلاث (شامل/قبل/بدون)، القسمة والتحويلات والكاش وPayPal والبنك،
والنموذج: ما ينحفظ حجز Booking جديد بدون اختيار، وتعديل حجز قديم ما يضيف له حقل ولا يغيّر رقم، والشهر المقفل.
"""
import json, sys
from playwright.sync_api import sync_playwright

path = sys.argv[1]
U = lambda id, **k: dict(dict(id=id, name=id, owner='مالك', rooms=1, mgmtPct=.2, myOwnPct=0, cleanFee=0, cleanBy='owner', laundryFee=0, laundryBy='owner',
                              maintPct=0, maintBy='owner', suppliesPct=0, suppliesBy='owner', fxMode='off', ownerPhone='', waAuto='off', notes='',
                              mohPct=.5, mohBase='mgmt'), **k)
def B(id, ci, co, **k):
    return dict(dict(id=id, unitId='u1', apt='', platform='Booking', ref='R' + id, checkin=ci, checkout=co, gross=1000, commission=180, net='', fx='', clean=0,
                     laundry=0, deposit='', depositKept='', commVat=True, cashBy='', cashWho='', autoNet=True, status='مُحصّل', notes='', cxFee=False), **k)
bookings = [
    B('old', '2026-10-01', '2026-10-03'),
    B('old_legacy', '2026-06-01', '2026-06-03', commVat=None, autoNet=None, net=820),
    B('nov_unset', '2026-11-03', '2026-11-05'),
    B('incl', '2026-11-06', '2026-11-08', gross=1150, roomVat='incl'),
    B('excl', '2026-11-09', '2026-11-11', roomVat='excl'),
    B('none', '2026-11-12', '2026-11-14', roomVat=''),
    B('bank', '2026-11-15', '2026-11-17', gross=1150, roomVat='incl', payVia='bank'),
    B('pp', '2026-11-18', '2026-11-20', gross=1150, roomVat='incl', payVia='paypal'),
    B('cash', '2026-11-21', '2026-11-23', gross=1150, roomVat='incl', cashBy='owner'),
    B('dec_unset', '2026-12-03', '2026-12-05', commission=170),
    B('dec_excl', '2026-12-06', '2026-12-08', commission=170, roomVat='excl'),
    B('dec_twice', '2026-12-09', '2026-12-11', commission=170, roomVat='incl'),
    B('dec_missed', '2026-12-12', '2026-12-14', gross=1150, commission=170, roomVat='excl'),
    B('air', '2026-11-24', '2026-11-26', platform='Airbnb', gross='', commission='', net=500, roomVat='incl'),
]
for b in bookings:
    for k in [k for k, v in b.items() if v is None]: del b[k]
seed = dict(units=[U('u1')], bookings=bookings, expenses=[], ownerTx=[], payouts={}, mohPaid={}, transfers={}, commPaid={}, comm={}, target={},
            claims=[], batches=[], pagr=[], recurring=[], closes={})
bad = 0
def check(name, ok, d=''):
    global bad
    bad += not ok
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  -> ' + str(d)))

with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(locale='ar-SA', viewport={'width': 1280, 'height': 900})
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith('file:') else r.abort())
    ctx.add_init_script("try{localStorage.setItem('qisma.v2'," + json.dumps(json.dumps(seed)) + ");}catch(e){}")
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + path); pg.wait_for_timeout(400)
    pg.evaluate("()=>{ authState='in'; render(); auditReset(); }")
    r = pg.evaluate("""()=>{ const o={}; S.bookings.forEach(b=>{ const u=unitById(b.unitId), c=calc(b,u), s={}; steps(b,u).forEach(x=>s[x.k]=Math.round(x.v*100)/100);
       o[b.id]={net:netOf(b),comm:commDue(b),vat:roomVat(b),due:roomVatDue(b),paid:guestPaid(b),room:roomPrice(b),s:s,sum:c.ownerNet+c.myNet+c.moh+c.costs,base:c.base,own:c.ownerNet,
         pp:ppAmt(b),iss:checkBooking(b).map(x=>x.msg).join('|')}; }); return o; }""")
    check('حجز قديم: الصافي = سعر الضيف − العمولة وضريبتها، بدون ضريبة غرفة', r['old']['net'] == 793 and r['old']['vat'] == 0 and 'rvat' not in r['old']['s'] and 'ضريبة غرفة' not in r['old']['iss'], r['old'])
    check('حجز قديم يدوي (بدون commVat/autoNet): الصافي المكتوب والعمولة المكتوبة', r['old_legacy']['net'] == 820 and r['old_legacy']['comm'] == 180, r['old_legacy'])
    check('حجز نوفمبر ما تحدد له: نفس الرقم الأول وبدون تنبيه (نوفمبر انتهى)', r['nov_unset']['net'] == 793 and 'ضريبة' not in r['nov_unset']['iss'], r['nov_unset'])
    # سعر مسجّل قبل ضريبة الغرفة (زي حجوزات ديسمبر المصححة): ما تنخصم مرة ثانية
    check('ديسمبر ما تحدد له والسعر قبل الضريبة: الصافي نفسه + تنبيه يدل على «قبلها»', r['dec_unset']['net'] == 804.5 and r['dec_unset']['vat'] == 0 and '«قبلها»' in r['dec_unset']['iss'], r['dec_unset'])
    check('نفس الحجز بعد اختيار «قبلها»: الصافي نفسه وبدون تنبيه', r['dec_excl']['net'] == 804.5 and r['dec_excl']['vat'] == 150 and 'ضريبة' not in r['dec_excl']['iss'], r['dec_excl'])
    check('اختيار «شاملها» بالغلط والسعر قبلها: تنبيه بالخصم مرتين', 'مرة ثانية' in r['dec_twice']['iss'], r['dec_twice'])
    check('اختيار «قبلها» بالغلط والسعر شاملها: تنبيه', 'شامل ضريبة الغرفة' in r['dec_missed']['iss'], r['dec_missed'])
    for k in ('incl', 'excl'):
        x = r[k]
        check('%s: غرفة 1000، ضيف 1150، ضريبة 150، عمولة 207، صافي 793' % k,
              (x['room'], x['paid'], x['vat'], x['comm'], x['net'], x['due'], x['s'].get('rvat')) == (1000, 1150, 150, 207, 793, 150, 150), x)
        check('%s: المالك + أنا + الشركاء = الصافي' % k, abs(x['sum'] - 793) < .011 and abs(x['own'] - 634.4) < .011, x)
    check('بدون ضريبة (مراجَع): نفس الأول وبدون تنبيه', r['none']['net'] == 793 and r['none']['vat'] == 0 and 'ضريبة غرفة' not in r['none']['iss'], r['none'])
    for k, net in (('bank', 771.1), ('pp', 793)):
        check('%s: Booking خصم الضريبة — وما فيه طلب دفع' % k, r[k]['net'] == net and r[k]['vat'] == 150 and r[k]['due'] == 0 and 'rvat' not in r[k]['s'], r[k])
    check('PayPal: المتوقع وصوله = سعر الغرفة (بدون الضريبة، والعمولة ما انخصمت)', r['pp']['pp'] == 1000, r['pp'])
    check('كاش عند المالك: يحوّل كل اللي معه ناقص نصيبه (يشمل الضريبة)', abs(r['cash']['s'].get('owner', 0) - (1150 - 634.4)) < .011, r['cash'])
    check('Airbnb ما تنطبق عليه', r['air']['net'] == 500 and r['air']['vat'] == 0 and 'rvat' not in r['air']['s'], r['air'])
    g = pg.evaluate("()=>closeGroups('2026-11').map(x=>[x.k,Math.round(x.tot*100)/100,x.ids.length])")
    check('إغلاق الشهر: مجموعة ضريبة الغرف لحالها (3 حجوزات، 450)', ['rvat', 450, 3] in g, g)
    pg.evaluate("()=>{ view='trf'; render(); document.querySelector('[data-k=\"2026-11|Booking|rvat\"]').click(); }")
    cp = pg.evaluate("()=>S.commPaid")
    check('علامة «دُفعت» لطلب الضريبة مستقلة عن العمولة', cp.get('2026-11|Booking|rvat') is True and not cp.get('2026-11|Booking'), cp)

    # النموذج: حجز جديد
    def open_new():
        pg.evaluate("()=>{ msg=''; dialog=null; modal={t:'b',data:Object.assign({},BLANK_B,{unitId:'u1',checkin:'2026-12-10',checkout:'2026-12-12'})}; render(); }")
        pg.select_option('[data-b=platform]', 'Booking'); pg.wait_for_timeout(50); pg.select_option('[data-b=payVia]', '')
    n0 = pg.evaluate("()=>S.bookings.length")
    open_new(); pg.fill('[data-b=ref]', 'NEW1'); pg.fill('[data-b=commission]', '180'); pg.fill('[data-b=gross]', '1150')
    pg.click('[data-act=saveM]'); pg.wait_for_timeout(100)
    check('حجز Booking جديد بدون اختيار الضريبة ما ينحفظ، والمكتوب باقي', pg.evaluate("()=>S.bookings.length") == n0 and pg.evaluate("()=>modal&&modal.data.gross") == 1150)
    pg.select_option('[data-b=roomVat]', 'incl'); pg.wait_for_timeout(50)
    t = pg.evaluate("()=>document.querySelector('.modal').textContent")
    check('النموذج يوري سعر الغرفة والضريبة ونسبة العمولة والصافي', all(x in t for x in ('1,000.00', '150.00', '18%', '793.00')), t[-900:])
    pg.click('[data-act=saveM]'); pg.wait_for_timeout(100)
    s = pg.evaluate("()=>S.bookings.filter(b=>b.ref==='NEW1')[0]")
    check('بعد الاختيار ينحفظ', s and s['roomVat'] == 'incl' and pg.evaluate("()=>netOf(S.bookings.filter(b=>b.ref==='NEW1')[0])") == 793, s)
    pg.evaluate("()=>{ msg=''; modal={t:'b',data:Object.assign({},BLANK_B,{unitId:'u1',platform:'مباشر',status:'مُحصّل',net:300,checkin:'2026-12-20',checkout:'2026-12-22',notes:'MB'})}; render(); }")
    pg.click('[data-act=saveM]'); pg.wait_for_timeout(100)
    check('حجز مباشر جديد: بدون الحقل', pg.evaluate("()=>{ const b=S.bookings.filter(b=>b.notes==='MB')[0]; return !!b&&!('roomVat' in b); }"))

    # تعديل ملاحظة في حجز قديم / غير محدد: ما ينضاف حقل ولا يتغيّر رقم
    for id in ('old', 'old_legacy', 'nov_unset'):
        pg.evaluate("(id)=>{ msg=''; ui.advB=true; modal={t:'b',data:Object.assign({},S.bookings.filter(b=>b.id===id)[0])}; render(); }", id)
        pg.fill('[data-b=notes]', 'x'); pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
        z = pg.evaluate("(id)=>{ const b=S.bookings.filter(b=>b.id===id)[0]; return {has:'roomVat' in b, net:netOf(b), notes:b.notes}; }", id)
        check('تعديل ملاحظة في %s ما يمس الضريبة ولا الصافي' % id, z['has'] is False and z['net'] == r[id]['net'] and z['notes'] == 'x', z)
    # تحديد «بدون» لحجز نوفمبر: التنبيه يختفي والرقم نفسه
    pg.evaluate("()=>{ msg=''; modal={t:'b',data:Object.assign({},S.bookings.filter(b=>b.id==='nov_unset')[0])}; render(); }")
    pg.select_option('[data-b=roomVat]', ''); pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
    z = pg.evaluate("()=>{ const b=S.bookings.filter(b=>b.id==='nov_unset')[0]; return [b.roomVat,netOf(b),checkBooking(b).length]; }")
    check('نوفمبر ← «بدون ضريبة»: ينحفظ والرقم نفسه والتنبيه يختفي', z == ['', 793, 0], z)
    # شهر مقفل: ملاحظات عادي، وتغيير الضريبة مرفوض
    pg.evaluate("()=>{ closeMonth('2026-11'); commit(); msg=''; modal={t:'b',data:Object.assign({},S.bookings.filter(b=>b.id==='none')[0])}; render(); }")
    pg.select_option('[data-b=roomVat]', 'excl'); pg.click('[data-act=saveM]'); pg.wait_for_timeout(80)
    check('شهر مقفل: تغيير ضريبة الغرفة مرفوض', pg.evaluate("()=>S.bookings.filter(b=>b.id==='none')[0].roomVat") == '' and pg.evaluate("()=>!!modal"))
    pg.evaluate("()=>{ modal=null; NAVFLAT.forEach(x=>{ view=x[0]; render(); if(/NaN|undefined/.test(document.querySelector('#app').textContent)) throw new Error('bad text in '+x[0]); }); }")
    check('كل الشاشات تنرسم بدون أخطاء', not errs, errs[:3])
    br.close()
print('SUMMARY room vat: %d failure(s)' % bad)
sys.exit(1 if bad else 0)
