import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

function load(path, deps = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', js)(name => { if (!(name in deps)) throw Error(`Unexpected import ${name}`); return deps[name]; }, exports);
  return exports;
}
const { authRoute, readSession, hasAuthConfig, hasValidCsrfHeaders } = load('../src/worker/auth.ts', { '../shared/desktop-cors': load('../src/shared/desktop-cors.ts') });
class Sql {
  saves = new Map(); portraits = new Map(); daily = new Map();
  lastQuery = '';
  exec(q, ...a) {
    this.lastQuery = q;
    const rows = (items) => ({ toArray: () => items });
    if (q.startsWith('CREATE')) return rows([]);
    if (q.includes('SELECT count FROM daily_write_limit')) return rows(this.daily.has(a[0]) ? [{ count: this.daily.get(a[0]) }] : []);
    if (q.startsWith('INSERT INTO daily_write_limit')) { this.daily.set(a[0], (this.daily.get(a[0]) ?? 0) + 1); return rows([]); }
    if (q.startsWith('DELETE FROM daily_write_limit WHERE')) { for (const k of this.daily.keys()) if (k < a[0]) this.daily.delete(k); return rows([]); }
    if (q.startsWith('SELECT id, saved_at, meta')) return rows([...this.saves.values()].filter(x => x.saved_at > a[0]).sort((x,y) => y.saved_at-x.saved_at));
    if (q.startsWith('SELECT record, etag, saved_at')) { const x = this.saves.get(a[0]); return rows(x ? [x] : []); }
    if (q.startsWith('SELECT size FROM saves')) { const x=this.saves.get(a[0]); return rows(x ? [{size:x.size}] : []); }
    if (q.startsWith('SELECT COUNT(*) n FROM saves')) return rows([{n:this.saves.size}]);
    if (q.includes('SUM(size)') && q.includes('FROM saves')) return rows([{n:[...this.saves.values()].reduce((s,x)=>s+x.size,0)}]);
    if (q.includes('SUM(size)') && q.includes('FROM portraits')) return rows([{n:[...this.portraits.values()].reduce((s,x)=>s+x.size,0)}]);
    if (q.startsWith('INSERT INTO saves')) { this.saves.set(a[0], {id:a[0], saved_at:a[1], meta:a[2], record:a[3], etag:a[4], size:a[5]}); return rows([]); }
    if (q.startsWith('DELETE FROM saves WHERE')) { this.saves.delete(a[0]); return rows([]); }
    if (q.startsWith('DELETE FROM saves')) { this.saves.clear(); return rows([]); }
    if (q.startsWith('SELECT key,size,updated_at FROM portraits')) return rows([...this.portraits.values()].sort((x,y)=>y.updated_at-x.updated_at));
    if (q.startsWith('SELECT data,size FROM portraits')) { const x=this.portraits.get(a[0]); return rows(x ? [x] : []); }
    if (q.startsWith('SELECT COUNT(*) n FROM portraits')) return rows([{n:this.portraits.size}]);
    if (q.startsWith('INSERT INTO portraits')) { this.portraits.set(a[0], {key:a[0],data:a[1],size:a[2],updated_at:a[3]}); return rows([]); }
    if (q.startsWith('DELETE FROM portraits WHERE')) { this.portraits.delete(a[0]); return rows([]); }
    if (q.startsWith('DELETE FROM portraits')) { this.portraits.clear(); return rows([]); }
    if (q.startsWith('DELETE FROM daily_write_limit')) { this.daily.clear(); return rows([]); }
    return rows([]);
  }
}
class DurableObject { constructor(ctx) { this.ctx=ctx; } }
const { UserStore } = load('../src/worker/user-store.ts', {'cloudflare:workers': { DurableObject }});
const protocol = load('../src/shared/protocol.ts', { './broadcast': load('../src/shared/broadcast.ts') });
const desktopCors = load('../src/shared/desktop-cors.ts');
const { default: worker } = load('../src/worker/index.ts', { '../shared/protocol': protocol, './room': { Room: class {} }, './user-store': { UserStore }, './auth': { authRoute, readSession, hasAuthConfig, hasValidCsrfHeaders, clearSessionCookie: () => '' }, '../shared/desktop-cors': desktopCors });
function storeFixture() { const sql = new Sql(); return { sql, store:new UserStore({storage:{sql,deleteAll:async()=>{sql.saves.clear();sql.portraits.clear();sql.daily.clear();}}}, {}) }; }
const tokenContentTypes=[];
const env = { GITHUB_CLIENT_ID:'id', GITHUB_CLIENT_SECRET:'secret', SESSION_SECRET:'test-secret', OAUTH_FETCH: async (url,init) => { if(String(url).includes('/access_token')) { tokenContentTypes.push(init.headers['Content-Type']); return Response.json({access_token:'opaque'}); } return Response.json({id:42,login:'player',name:'Player',avatar_url:'https://avatar.test/a'}); } };
const login = await authRoute(new Request('https://game/api/auth/login/github'), env);
assert.equal(login.status, 302);
const redirect = new URL(login.headers.get('Location'));
assert.ok(redirect.searchParams.get('state'));
assert.ok(redirect.searchParams.get('code_challenge'));
assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
const oauthCookie = login.headers.get('Set-Cookie').split(';')[0];
const rejected = await authRoute(new Request('https://game/api/auth/callback/github?code=x&state=bad', {headers:{Cookie:oauthCookie}}), env);
assert.equal(rejected.status, 400);
const callback = await authRoute(new Request(`https://game/api/auth/callback/github?code=x&state=${redirect.searchParams.get('state')}`, {headers:{Cookie:oauthCookie}}), env);
assert.equal(callback.status, 302);
const sessionCookie = callback.headers.getSetCookie?.()[0]?.split(';')[0] ?? callback.headers.get('Set-Cookie').split(',')[0].split(';')[0];
assert.ok(await readSession(new Request('https://game/', {headers:{Cookie:sessionCookie}}), env.SESSION_SECRET));
assert.equal(await readSession(new Request('https://game/', {headers:{Cookie:sessionCookie.replace(/(.)(.{6})$/, (_m, c, rest) => (c === 'A' ? 'B' : 'A') + rest)}}), env.SESSION_SECRET), null);
const me = await authRoute(new Request('https://game/api/auth/me', {headers:{Cookie:sessionCookie}}), env);
assert.deepEqual(await me.json(), {signedIn:true,provider:'github',name:'Player',avatar:'https://avatar.test/a'});
assert.deepEqual(await (await authRoute(new Request('https://game/api/auth/me'), {})).json(), {signedIn:false,available:false});
assert.deepEqual((await (await authRoute(new Request('https://game/api/auth/me'), env)).json()).providers, ['github'], 'signed-out /me lists only configured providers');
assert.deepEqual((await (await authRoute(new Request('https://game/api/auth/me'), {...env,GOOGLE_CLIENT_ID:'g',GOOGLE_CLIENT_SECRET:'gs'})).json()).providers, ['github','google']);
assert.equal((await authRoute(new Request('https://game/api/auth/login/github'), {})).status, 404);
assert.equal((await authRoute(new Request('https://game/api/auth/me'), {...env,SYNC_ENABLED:'false'})).status, 503);
const googleTokenTypes=[];
const googleEnv = {GOOGLE_CLIENT_ID:'google-id',GOOGLE_CLIENT_SECRET:'google-secret',SESSION_SECRET:'test-secret',OAUTH_FETCH:async (url,init)=>{if(String(url).includes('/token')){googleTokenTypes.push(init.headers['Content-Type']);assert.equal(new URLSearchParams(init.body).get('client_id'),'google-id');return Response.json({access_token:'opaque-google'});}return Response.json({sub:'google-user-7',name:'Google Player',picture:'https://avatar.test/google'});}};
const googleLogin = await authRoute(new Request('https://game/api/auth/login/google'),googleEnv);
assert.equal(new URL(googleLogin.headers.get('Location')).hostname,'accounts.google.com');
const googleState = new URL(googleLogin.headers.get('Location')).searchParams.get('state');
const googleCookie = googleLogin.headers.get('Set-Cookie').split(';')[0];
const googleCallback = await authRoute(new Request(`https://game/api/auth/callback/google?code=x&state=${googleState}`,{headers:{Cookie:googleCookie}}),googleEnv);
assert.equal(googleCallback.status,302);
const googleSession = googleCallback.headers.getSetCookie()[0].split(';')[0];
assert.equal((await readSession(new Request('https://game/',{headers:{Cookie:googleSession}}),googleEnv.SESSION_SECRET)).provider,'google');
assert.deepEqual(googleTokenTypes,['application/x-www-form-urlencoded']);
assert.deepEqual(tokenContentTypes,['application/x-www-form-urlencoded']);
const oldProfile = await readSession(new Request('https://game/',{headers:{Cookie:sessionCookie}}),env.SESSION_SECRET);
assert.equal(oldProfile.uid,'github:42');
assert.equal(await readSession(new Request('https://game/',{headers:{Cookie:sessionCookie}}),'rotated-secret'),null,'rotating the signing secret invalidates existing sessions');
const rotatedEnv = {...env,SESSION_SECRET:'rotated-secret'};
const loginAfterRotation=await authRoute(new Request('https://game/api/auth/login/github'),rotatedEnv);
const rotationState=new URL(loginAfterRotation.headers.get('Location')).searchParams.get('state');
const rotationOAuthCookie=loginAfterRotation.headers.get('Set-Cookie').split(';')[0];
const rotationCallback=await authRoute(new Request(`https://game/api/auth/callback/github?code=x&state=${rotationState}`,{headers:{Cookie:rotationOAuthCookie}}),rotatedEnv);
const rotatedSession=rotationCallback.headers.getSetCookie()[0].split(';')[0];
assert.equal((await readSession(new Request('https://game/',{headers:{Cookie:rotatedSession}}),rotatedEnv.SESSION_SECRET)).uid,oldProfile.uid,'re-login after secret rotation resolves to the same stable user ID');

let touched = 0; const stores = new Map();
const namespace = { idFromName: x => x, get: id => { touched++; if (!stores.has(id)) stores.set(id,storeFixture()); return {fetch:(r,init)=>stores.get(id).store.fetch(typeof r === 'string' ? new Request(r,init) : r)}; } };
const apiEnv = {...env, USERS:namespace};
assert.equal((await worker.fetch(new Request('https://game/api/sync/saves'), {...apiEnv, USERS:namespace})).status, 401);
const csrf = await worker.fetch(new Request('https://game/api/sync/saves/a', {method:'PUT',headers:{Cookie:sessionCookie,Origin:'https://game','Content-Type':'application/json'},body:'{}'}), apiEnv);
assert.equal(csrf.status, 403);
const logoutCrossOrigin = await worker.fetch(new Request('https://game/api/auth/logout', {method:'POST',headers:{Cookie:sessionCookie,Origin:'https://other.example','X-DD-Sync':'1'}}), apiEnv);
assert.equal(logoutCrossOrigin.status, 403, 'cross-origin logout is rejected');
assert.deepEqual(await logoutCrossOrigin.json(), {error:'csrf'});
assert.equal(logoutCrossOrigin.headers.get('Set-Cookie'), null, 'rejected cross-origin logout does not clear session cookie');
const logoutMissingHeader = await worker.fetch(new Request('https://game/api/auth/logout', {method:'POST',headers:{Cookie:sessionCookie,Origin:'https://game'}}), apiEnv);
assert.equal(logoutMissingHeader.status, 403, 'logout without X-DD-Sync header is rejected');
assert.equal(logoutMissingHeader.headers.get('Set-Cookie'), null, 'rejected logout without X-DD-Sync does not clear session cookie');
const logoutMissingOrigin = await worker.fetch(new Request('https://game/api/auth/logout', {method:'POST',headers:{Cookie:sessionCookie,'X-DD-Sync':'1'}}), apiEnv);
assert.equal(logoutMissingOrigin.status, 403, 'logout without Origin header is rejected');
assert.equal(logoutMissingOrigin.headers.get('Set-Cookie'), null, 'rejected logout without Origin does not clear session cookie');
const logoutValid = await worker.fetch(new Request('https://game/api/auth/logout', {method:'POST',headers:{Cookie:sessionCookie,Origin:'https://game','X-DD-Sync':'1'}}), apiEnv);
assert.equal(logoutValid.status, 204, 'same-origin logout with X-DD-Sync succeeds');
assert.match(logoutValid.headers.get('Set-Cookie') ?? '', /^dd_session=;.*Max-Age=0/, 'valid logout clears dd_session');
assert.equal((await worker.fetch(new Request('https://game/api/auth/logout', {method:'POST',headers:{Origin:'https://other.example'}}), {...apiEnv,SYNC_ENABLED:'false'})).status, 503, 'disabled sync still returns 503 on logout');
assert.equal((await worker.fetch(new Request('https://game/api/auth/logout', {method:'POST',headers:{Origin:'https://other.example'}}), {})).status, 404, 'unconfigured auth still returns 404 on logout');
const disabled = await worker.fetch(new Request('https://game/api/sync/saves'), {...apiEnv,SYNC_ENABLED:'false'});
assert.equal(disabled.status,503); assert.equal(touched,0);
const syncedPut = await worker.fetch(new Request('https://game/api/sync/saves/save1',{method:'PUT',headers:{Cookie:sessionCookie,Origin:'https://game','X-DD-Sync':'1','Content-Type':'application/json'},body:JSON.stringify({id:'save1',name:'n',savedAt:1,auto:false,clock:'8',turn:null,points:1,calls:0,mode:'live',seed:'x',setup:{},snapshot:{}})}),apiEnv);
assert.equal(syncedPut.status,201);
const internalAttempt=await worker.fetch(new Request('https://game/api/sync/__delete',{method:'POST',headers:{Cookie:sessionCookie,Origin:'https://game','X-DD-Sync':'1'}}),apiEnv);
assert.equal(internalAttempt.status,404,'internal delete paths cannot be called through the public sync API');
const deletedAccount = await worker.fetch(new Request('https://game/api/sync/account',{method:'DELETE',headers:{Cookie:sessionCookie,Origin:'https://game','X-DD-Sync':'1'}}),apiEnv);
assert.equal(deletedAccount.status,204);
assert.deepEqual(await (await worker.fetch(new Request('https://game/api/sync/saves',{headers:{Cookie:sessionCookie}}),apiEnv)).json(),[],'account deletion leaves the existing user store empty');

// Desktop app: sign in through the system browser, return with a one-time code, then use a bearer token.
const verifier = 'v'.repeat(43);
const challenge = Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
assert.equal((await authRoute(new Request('https://game/api/auth/login/github?app_challenge=short&app_state=x'), env)).status, 400, 'malformed app sign-in request is rejected');
const appLogin = await authRoute(new Request(`https://game/api/auth/login/github?app_challenge=${challenge}&app_state=appstate12345678`), env);
assert.equal(new URL(appLogin.headers.get('Location')).searchParams.get('redirect_uri'), 'https://game/api/auth/callback/github', 'provider still returns to the registered website callback');
const appCallback = await authRoute(new Request(`https://game/api/auth/callback/github?code=x&state=${new URL(appLogin.headers.get('Location')).searchParams.get('state')}`, {headers:{Cookie:appLogin.headers.get('Set-Cookie').split(';')[0]}}), env);
assert.equal(appCallback.status, 200);
assert.ok(!(appCallback.headers.get('Set-Cookie') ?? '').includes('dd_session='), 'app sign-in does not sign the browser in');
const appLink = new URL((await appCallback.text()).match(/href="(decisiondesk:[^"]+)"/)[1].replaceAll('&amp;', '&'));
assert.equal(appLink.host, 'auth');
assert.equal(appLink.searchParams.get('state'), 'appstate12345678');
const appCode = appLink.searchParams.get('code');
const exchange = (body) => worker.fetch(new Request('https://game/api/auth/desktop/token', {method:'POST',headers:{Origin:'http://tauri.localhost','Content-Type':'application/json'},body:JSON.stringify(body)}), apiEnv);
assert.equal((await exchange({code:appCode,verifier:'w'.repeat(43)})).status, 400, 'a stolen code is useless without the verifier');
assert.equal(await readSession(new Request('https://game/', {headers:{Authorization:`Bearer ${appCode}`}}), env.SESSION_SECRET), null, 'a one-time code is not a session');
const exchanged = await exchange({code:appCode,verifier});
assert.equal(exchanged.status, 200);
assert.equal(exchanged.headers.get('access-control-allow-origin'), 'http://tauri.localhost');
const { token } = await exchanged.json();
const appHeaders = {Origin:'http://tauri.localhost', Authorization:`Bearer ${token}`};
const appMe = await worker.fetch(new Request('https://game/api/auth/me', {headers:appHeaders}), apiEnv);
assert.equal((await appMe.json()).name, 'Player');
assert.equal(appMe.headers.get('access-control-allow-origin'), 'http://tauri.localhost');
const appPut = await worker.fetch(new Request('https://game/api/sync/saves/app1', {method:'PUT',headers:{...appHeaders,'X-DD-Sync':'1'},body:JSON.stringify({id:'app1',name:'n',savedAt:1,auto:false,clock:'8',turn:null,points:1,calls:0,mode:'live',seed:'x',setup:{},snapshot:{}})}), apiEnv);
assert.equal(appPut.status, 201);
assert.equal(appPut.headers.get('access-control-allow-origin'), 'http://tauri.localhost');
assert.equal((await worker.fetch(new Request('https://game/api/sync/saves', {headers:{Origin:'http://tauri.localhost'}}), apiEnv)).status, 401);
assert.equal((await worker.fetch(new Request('https://game/api/sync/saves/a', {method:'DELETE',headers:{Cookie:sessionCookie,Origin:'http://tauri.localhost','X-DD-Sync':'1'}}), apiEnv)).status, 403, 'cookie writes stay same-origin only');
const preflight = await worker.fetch(new Request('https://game/api/sync/saves/a', {method:'OPTIONS',headers:{Origin:'http://tauri.localhost'}}), apiEnv);
assert.equal(preflight.status, 204);
for (const h of ['authorization','x-dd-sync','if-none-match']) assert.ok(preflight.headers.get('access-control-allow-headers').includes(h), h);
assert.ok(preflight.headers.get('access-control-allow-methods').includes('DELETE'));

const {sql,store} = storeFixture();
const record = (id='save1', savedAt=1000) => ({id,name:'night',savedAt,auto:false,clock:'8:00 PM ET',turn:null,points:0,calls:0,mode:'live',seed:'TEST',setup:{seed:'TEST'},snapshot:{t:1}});
const put = (v) => store.fetch(new Request(`https://user/saves/${v.id}`, {method:'PUT',headers:{'X-DD-Sync':'1'},body:JSON.stringify(v)}));
const rotationStores=new Map(), rotationIds=[];
const rotationNamespace={idFromName:id=>{rotationIds.push(id);return id;},get:id=>{if(!rotationStores.has(id))rotationStores.set(id,storeFixture());const instance=rotationStores.get(id).store;return{fetch:(r,init)=>instance.fetch(typeof r==='string'?new Request(r,init):r)};}};
const accountRecord={...record('kept',500),snapshot:{retained:true}};
const oldSecretPut=await worker.fetch(new Request('https://game/api/sync/saves/kept',{method:'PUT',headers:{Cookie:sessionCookie,Origin:'https://game','X-DD-Sync':'1','Content-Type':'application/json'},body:JSON.stringify(accountRecord)}),{...env,USERS:rotationNamespace});
assert.equal(oldSecretPut.status,201);
const afterRotationList=await worker.fetch(new Request('https://game/api/sync/saves',{headers:{Cookie:rotatedSession}}),{...rotatedEnv,USERS:rotationNamespace});
assert.equal(afterRotationList.status,200);
assert.equal((await afterRotationList.json())[0].id,'kept','re-login after secret rotation reads saves from the same user store');
assert.deepEqual(rotationIds,['github:42','github:42']);
assert.equal((await put(record())).status,201);
const list = await store.fetch(new Request('https://user/saves'));
assert.equal((await list.json()).length,1);
assert.equal((await store.fetch(new Request('https://user/saves',{headers:{'If-None-Match':list.headers.get('ETag')}}))).status,304);
assert.equal((await put(record('save1',999))).status,204, 'older records do not overwrite newer saves');
assert.equal((await store.fetch(new Request('https://user/saves/save1'))).status,200);
sql.saves.get('save1').record='this is deliberately invalid JSON and a large record must not be parsed by the list endpoint';
assert.equal((await (await store.fetch(new Request('https://user/saves'))).json()).length,1);
assert.ok(!sql.lastQuery.includes('record'),'save metadata listing does not select the record column');
const portraitPut=await store.fetch(new Request('https://user/portraits/avatar',{method:'PUT',body:'data:image/png;base64,AAAA'}));
assert.equal(portraitPut.status,204);
const portraitList=await store.fetch(new Request('https://user/portraits'));
const portraitMeta=await portraitList.json();
assert.deepEqual(portraitMeta,[{key:'avatar',size:26,updatedAt:sql.portraits.get('avatar').updated_at}]);
assert.equal((await store.fetch(new Request('https://user/portraits',{headers:{'If-None-Match':portraitList.headers.get('ETag')}}))).status,304);
const tooLargeSave=await store.fetch(new Request('https://user/saves/large',{method:'PUT',headers:{'Content-Length':'1600000'},body:'not valid JSON'}));
assert.equal(tooLargeSave.status,413,'oversized save is rejected from Content-Length before JSON parsing');
const tooLargePortrait=await store.fetch(new Request('https://user/portraits/large',{method:'PUT',headers:{'Content-Length':'400000'},body:'too large'}));
assert.equal(tooLargePortrait.status,413,'oversized portrait is rejected from Content-Length before text parsing');
let streamCancelled=false;
const oversizedStream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(1_600_000));},cancel(){streamCancelled=true;}});
const streamedTooLarge=await store.fetch(new Request('https://user/saves/streamed',{method:'PUT',body:oversizedStream,duplex:'half'}));
assert.equal(streamedTooLarge.status,413,'streamed save is capped when Content-Length is absent');
assert.equal(streamCancelled,true,'oversized streamed body is cancelled once it crosses the cap');
for(let i=0;i<30;i++) await put(record(`s${i}`,2000+i));
assert.equal((await put(record('blocked',3000))).status,429);
const oversized = record('big',4000); oversized.snapshot = {text:'x'.repeat(1_600_000)};
const independent = storeFixture();
assert.equal((await independent.store.fetch(new Request('https://user/saves/save1'))).status,404);
assert.equal((await put.bind(null, oversized)()).status, 413);
const wipe = await independent.store.fetch(new Request('https://user/__delete',{method:'POST'})); assert.equal(wipe.status,204);
assert.equal(sql.saves.size,20, 'one user store remains isolated from another');
const quota = storeFixture();
for (let i=0;i<9;i++) assert.equal((await quota.store.fetch(new Request(`https://user/portraits/p${i}`,{method:'PUT',body:`data:image/png;base64,${'A'.repeat(280_000)}`}))).status,204);
for (let i=0;i<7;i++) { const v=record(`q${i}`,5000+i); v.snapshot={text:'x'.repeat(1_500_000)}; const result=await quota.store.fetch(new Request(`https://user/saves/${v.id}`,{method:'PUT',body:JSON.stringify(v)})); if(i<6) assert.equal(result.status,201); else assert.equal(result.status,413,'combined save and portrait storage stays within account quota'); }
console.log('accounts tests passed');
