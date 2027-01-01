import { OAuthProvider, AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { CFG } from './generated/app.mjs';
import { idToken, whoIs } from './cloud.mjs';
import { QismaError } from './engine.mjs';
import { mcp, ownerMessage } from './mcp.mjs';
import { signed } from './notify.mjs';
export { QismaDesk } from './mcp.mjs';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const YEAR = 365 * 86400;
const providers = new Map();
function provider(origin) {
  if (!providers.has(origin)) providers.set(origin, new OAuthProvider({
    apiRoute: '/mcp', apiHandler: { fetch: (req, env, ctx) => mcp(req, env, ctx.props) }, defaultHandler: { fetch: site },
    authorizeEndpoint: '/authorize', tokenEndpoint: '/oauth/token', clientRegistrationEndpoint: '/oauth/register',
    scopesSupported: ['qisma', 'offline_access'], requiredScopes: ['qisma'], clientIdMetadataDocumentEnabled: true,
    resourceMetadata: { resource: origin + '/mcp', authorization_servers: [origin], resource_name: 'قِسمة' },
    accessTokenTTL: 3600, refreshTokenTTL: YEAR, refreshTokenIdleTTL: YEAR,
  }));
  return providers.get(origin);
}
export default { fetch: (req, env, ctx) => provider(new URL(req.url).origin).fetch(req, env, ctx) };

// الدخول مسموح لـ Claude فقط: أي تطبيق ثاني يطلب الربط ينرفض حتى لو صاحب الحساب ضغط موافقة
const allowedRedirect = (u) => { try { const x = new URL(u); return (x.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(x.hostname)); } catch { return false; } };
const page = (body, headers, status = 200) => { const h = new Headers(headers); h.set('content-type', 'text/html; charset=utf-8'); h.set('cache-control', 'no-store'); h.set('referrer-policy', 'no-referrer'); h.set('x-content-type-options', 'nosniff'); h.set('x-frame-options', 'DENY');
  return new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ربط قِسمة</title><style>body{font:17px/1.8 system-ui,sans-serif;max-width:440px;margin:8vh auto;padding:0 20px;color:#1c2b28;background:#faf8f3}button{font:inherit;width:100%;padding:13px;border-radius:10px;border:0;background:#164f47;color:#fff;margin-top:14px}button.g{background:none;color:#164f47;border:1px solid #164f47}#m{color:#a33}</style>${body}</html>`, { status, headers: h }); };

async function site(req, env) {
  const url = new URL(req.url), oauth = env.OAUTH_PROVIDER;
  if (url.pathname === '/owner-message') return ownerMessage(req, env);
  if (url.pathname === '/whatsapp-status') return whatsappStatus(req, env, url);
  if (url.pathname !== '/authorize') return new Response('Not found', { status: 404 });
  try {
    if (req.method === 'GET') {
      const r = await oauth.parseAuthRequest(req);
      if (!allowedRedirect(r.redirectUri)) return page('<h1>هذا الربط مخصص لـ Claude فقط</h1>', {}, 400);
      const d = await oauth.describeConsent(r), c = await oauth.beginConsent(r), nonce = crypto.randomUUID();
      c.headers.set('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' https://www.gstatic.com https://apis.google.com; connect-src https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; frame-src https://${CFG.authDomain}; img-src data:; base-uri 'none'; frame-ancestors 'none'`);
      c.headers.set('cross-origin-opener-policy', 'same-origin-allow-popups');
      return page(consent(d, c.handle, nonce), c.headers);
    }
    if (req.method === 'POST') {
      const f = await req.formData(), handle = String(f.get('handle') || '');
      if (f.get('decision') !== 'approve') { const n = await oauth.denyConsent(req, handle); return new Response(null, { status: 302, headers: n.headers }); }
      const refresh = String(f.get('refresh') || '');
      const token = await idToken(env, CFG, refresh), who = await whoIs(env, CFG, token);
      if (!who || !who.ok) return page('<h1>هذا الحساب ما له صلاحية</h1><p>ادخل بنفس حساب Google اللي تفتح فيه قِسمة. ارجع لـ Claude واضغط ربط من جديد.</p>', {}, 403);
      const ap = await oauth.approveConsent(req, handle, { scope: ['qisma', 'offline_access'] });
      if (!allowedRedirect(ap.request.redirectUri)) return page('<h1>هذا الربط مخصص لـ Claude فقط</h1>', {}, 400);
      const { redirectTo } = await oauth.completeAuthorization({ request: ap.request, userId: 'owner', metadata: {}, scope: ap.request.scope, props: { refresh } });
      ap.headers.set('location', redirectTo);
      return new Response(null, { status: 302, headers: ap.headers });
    }
    return new Response(null, { status: 405 });
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof QismaError) return page('<h1>ما كمل الربط</h1><p>' + esc(e.message) + '</p>', {}, 400);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError) return page('<h1>انتهت صفحة الربط</h1><p>ارجع لـ Claude واضغط ربط من جديد.</p>', {}, 400);
    throw e;
  }
}
// Meta تبلّغنا هنا لو رسالة ما وصلت. بدون توقيع Meta الصحيح ما نقرأ شي
async function whatsappStatus(req, env, url) {
  if (req.method === 'GET') {
    const ok = env.WA_VERIFY && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.WA_VERIFY;
    return ok ? new Response(url.searchParams.get('hub.challenge') || '', { headers: { 'content-type': 'text/plain' } }) : new Response(null, { status: 403 });
  }
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  const body = await req.text();
  if (!(await signed(env, body, req.headers.get('x-hub-signature-256')))) return new Response(null, { status: 403 });
  let p; try { p = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
  await env.DESK.get(env.DESK.idFromName('qisma')).deliveryStatus(p);
  return new Response(null, { status: 200 });
}
function consent(d, handle, nonce) {
  const v = 'https://www.gstatic.com/firebasejs/' + CFG.firebaseJs;
  return `<h1>ربط قِسمة بـ Claude</h1>
<p>بعد الموافقة يقدر Claude يقرأ بيانات قِسمة، ويسجّل ويعدّل الحجوزات والمصروفات وعلامات التحويل. ما يقدر يحذف من هنا، ولا يغيّر إعدادات الوحدات والشركاء.</p>
<p>الطلب من <b>${esc(d.clientName)}</b>، والصلاحية تروح لـ <b dir="ltr">${esc(d.redirectHost)}</b>.</p>
<form method="post" id="f"><input type="hidden" name="handle" value="${esc(handle)}"><input type="hidden" name="refresh" id="r"><input type="hidden" name="decision" id="d" value="deny">
<button type="button" id="go">موافق، ادخل بحساب Google</button><button class="g" type="submit">إلغاء</button></form><p id="m" role="alert"></p>
<script nonce="${nonce}" src="${v}/firebase-app-compat.js"></script><script nonce="${nonce}" src="${v}/firebase-auth-compat.js"></script>
<script nonce="${nonce}">
var m=document.getElementById('m'),go=document.getElementById('go');
try{firebase.initializeApp(${JSON.stringify({ apiKey: CFG.apiKey, authDomain: CFG.authDomain, projectId: CFG.projectId })});var ready=firebase.auth().setPersistence(firebase.auth.Auth.Persistence.NONE);}catch(e){m.textContent='ما تحمّلت خدمة الدخول. حدّث الصفحة.';}
go.onclick=function(){m.textContent='';var p=new firebase.auth.GoogleAuthProvider();p.setCustomParameters({prompt:'select_account'});
firebase.auth().signInWithPopup(p).then(function(c){document.getElementById('r').value=c.user.refreshToken;document.getElementById('d').value='approve';go.disabled=true;document.getElementById('f').submit();})
.catch(function(e){m.textContent=e.code==='auth/unauthorized-domain'?'عنوان الموصّل لسه مو مضاف في إعدادات دخول قِسمة.':e.code==='auth/popup-blocked'?'المتصفح منع نافذة الدخول. اسمح بالنوافذ المنبثقة وجرّب.':'ما كمل الدخول. جرّب مرة ثانية.';});};
</script>`;
}
