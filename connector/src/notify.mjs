// إرسال رسالة الحجز الجديد للمالك عن طريق واتساب الرسمي (WhatsApp Cloud API من Meta).
// مطفي ما لم تجتمع: WA_SEND = on، والمفتاحين WA_TOKEN و WA_PHONE_ID في Cloudflare، والوحدة في قِسمة على «تلقائي».
// القاعدة: المالك ما توصله رسالة نفس الحجز مرتين أبداً. لو ما تأكدنا هل وصلت، ما نعيد، ونقول لعبدالعزيز.

// نص القالب اللي ينضاف ويعتمد في WhatsApp Manager (النوع Utility، اللغة Arabic). لازم يطابق نص ownerNote في قِسمة حرفياً
export const TEMPLATE = `حجز جديد — {{1}}
المنصة: {{2}}
الفترة: {{3}}
إجمالي الدخل: {{4}} ر.س
رسوم الإدارة: {{5}} ر.س
نصيبك: {{6}} ر.س`;
const RE = new RegExp('^' + TEMPLATE.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\{\d\}\}/g, '([^\\n\\t]+?)') + '$');

// يطلّع متغيرات القالب من نص التطبيق نفسه. لو شكل الرسالة مختلف (شقة داخل مبنى، أو بدون رسوم إدارة) يرجّع null وما ينرسل شي
export function templateParams(text) {
  const m = RE.exec(text); if (!m) return null;
  const p = m.slice(1);
  return p.every((x) => !/ {4}/.test(x)) && TEMPLATE.replace(/\{\{(\d)\}\}/g, (_, i) => p[i - 1]) === text ? p : null;
}

export const enabled = (env) => env.WA_SEND === 'on' && !!env.WA_TOKEN && !!env.WA_PHONE_ID;
const keyOf = (b) => 'owner:' + [b.unitId, b.platform, String(b.ref || '').trim() || b.checkout, b.checkin].join('|');   // نفس الحجز لو انحذف وانسجّل من جديد
const LAST_FAILED = 'owner-last-failed';

// هل هذا الحجز لازم تنرسل رسالته؟ يرجّع null لو إيه، أو السبب
export function skipReason(q, b) {
  const u = q.app.unitById(b.unitId);
  if (!u || u.waAuto !== 'send') return 'unit_not_automatic';
  if (b.status === 'ملغي') return 'cancelled';
  if (b.checkout < q.app.today()) return 'past_stay';   // تسجيل حجوزات قديمة ما يزعج المالك
  return null;
}

// store: تخزين الموصّل (Durable Object). ينحفظ فيه رقم الحجز والحالة والوقت بس، بدون مبالغ ولا أسماء
export async function sendOwnerNote({ env, store, q, booking: b, fetcher = fetch }) {
  const why = skipReason(q, b); if (why) return { status: 'skipped', reason: why };
  if (!enabled(env)) return { status: 'failed', reason: 'الإرسال التلقائي مو مفعّل في الموصّل.' };
  const was = (await store.get('id:' + b.id)) || (await store.get(keyOf(b)));
  if (was) return { status: was.state === 'sent' ? 'already_sent' : 'unknown', at: was.at };
  const u = q.app.unitById(b.unitId), to = String(u.ownerPhone || '').replace(/\D/g, '');
  if (!/^[1-9]\d{9,14}$/.test(to)) return { status: 'failed', reason: 'جوال المالك ناقص أو مو بالصيغة الدولية (9665…).' };
  const params = templateParams(q.app.ownerNote(b));
  if (!params) return { status: 'failed', reason: 'شكل رسالة هذا الحجز مختلف عن القالب المعتمد في واتساب.' };

  // نكتب «قيد الإرسال» قبل ما نرسل: لو انقطع الاتصال بالنص ما نعيدها ونكررها
  const mark = async (state, extra) => { const v = { state, booking: b.id, checkin: b.checkin, at: new Date().toISOString(), ...extra }; await store.put({ ['id:' + b.id]: v, [keyOf(b)]: v }); };
  await mark('sending');
  let r, d = {};
  try {
    r = await fetcher(`https://graph.facebook.com/${env.WA_API || 'v27.0'}/${env.WA_PHONE_ID}/messages`, {
      method: 'POST', headers: { authorization: 'Bearer ' + env.WA_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
        template: { name: env.WA_TEMPLATE || 'owner_new_booking', language: { code: 'ar' }, components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] } }),
    });
    d = await r.json().catch(() => ({}));
  } catch { r = null; }
  const mid = d.messages && d.messages[0] && d.messages[0].id;
  if (r && r.ok && mid) {
    await mark('sent', { mid }); await store.put('mid:' + mid, { booking: b.id, checkin: b.checkin });
    const bad = await store.get(LAST_FAILED); if (bad) await store.delete(LAST_FAILED);
    return { status: 'sent', ...(bad ? { earlier_failed: bad } : {}) };
  }
  if (r && r.status >= 400 && r.status < 500) {   // رفض واضح: ما انرسلت، فنفك العلامة
    await store.delete(['id:' + b.id, keyOf(b)]);
    return { status: 'failed', reason: explain(d.error && d.error.code) };
  }
  return { status: 'unknown', reason: 'انقطع الرد من واتساب.' };
}
function explain(code) {
  const M = { 190: 'مفتاح واتساب انتهى أو انلغى.', 132001: 'القالب مو معتمد في واتساب.', 132018: 'واتساب رفض بيانات القالب.', 131042: 'فيه مشكلة في وسيلة الدفع عند Meta.', 131030: 'رقم المالك مو مضاف في أرقام التجربة.' };
  return M[code] || 'واتساب رفض الرسالة' + (code ? ' (رمز ' + Number(code) + ').' : '.');
}
// حجز تعدّل أو انلغى بعد ما وصلت رسالته: ما نرسل ثانية، بس نقول إن المالك عنده الأرقام القديمة
export const wasTold = async (store, b) => ((await store.get('id:' + b.id)) || {}).state === 'sent';

// ── حالة التوصيل من Meta (اختياري) ── قبول الرسالة ما يعني وصولها: مشكلة الدفع مثلاً تجي هنا بعدها
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
export async function signed(env, body, header) {
  if (!env.WA_APP_SECRET) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WA_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = 'sha256=' + hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body))), got = String(header || '');
  let x = want.length ^ got.length; for (let i = 0; i < want.length; i++) x |= want.charCodeAt(i) ^ (got.charCodeAt(i) || 0);
  return x === 0;
}
export async function onStatus(store, payload) {
  for (const s of (payload.entry || []).flatMap((e) => e.changes || []).flatMap((c) => (c.value && c.value.statuses) || [])) {
    if (s.status !== 'failed') continue;
    const k = await store.get('mid:' + String(s.id)); if (!k) continue;
    await store.put(LAST_FAILED, { ...k, reason: explain(s.errors && s.errors[0] && s.errors[0].code) });
    const v = await store.get('id:' + k.booking); if (v) await store.put('id:' + k.booking, { ...v, state: 'failed_delivery' });
  }
}
