import {agentAccessDisabled} from '../_shared/agentLimits.ts';
import {agentDb} from '../_shared/agentDomain.ts';
import {requireUser} from '../_shared/auth.ts';
import {extractClientIp,ipLimitKey} from '../_shared/clientIp.ts';
import {AGENT_SCOPES,validateAgentScopes} from '../_shared/agentCatalog.ts';
import {OAUTH_ISSUER,oauthResource,oauthBase,oauthMetadata,validRedirect,oauthScopes,sha256,randomToken,pkceChallenge} from '../_shared/agentOAuth.ts';
const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type,apikey','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return json({});
 if(agentAccessDisabled())return json({error:'temporarily_unavailable'},503);
 const path=new URL(req.url).pathname.split('/').pop(),db=agentDb();
 try{
  if(req.method==='GET'&&path==='metadata')return json(oauthMetadata());
  if(req.method==='GET'&&path==='resource')return json({resource:oauthResource(),authorization_servers:[OAUTH_ISSUER],scopes_supported:['wallet.read'],bearer_methods_supported:['header']});
  const {error:limit}=await db.rpc('agent_oauth_rate',{p_key:await sha256(ipLimitKey(extractClientIp(req))+':'+path)});if(limit)return json({error:'temporarily_unavailable'},429);
  if(req.method==='POST'&&path==='register'){
   const raw=await req.text();if(raw.length>12000)throw Error('invalid_client_metadata');const b=JSON.parse(raw);
   if(!Array.isArray(b.redirect_uris)||!b.redirect_uris.length||b.redirect_uris.length>10||b.redirect_uris.some((v:unknown)=>!validRedirect(v))||
    (b.token_endpoint_auth_method&&b.token_endpoint_auth_method!=='none')||(b.grant_types&&JSON.stringify(b.grant_types)!=='["authorization_code"]')||
    (b.response_types&&JSON.stringify(b.response_types)!=='["code"]'))throw Error('invalid_client_metadata');
   const name=String(b.client_name||'Unverified external client').trim();if(!name||name.length>100)throw Error('invalid_client_metadata');
   const {data,error}=await db.from('agent_oauth_clients').insert({name,redirect_uris:b.redirect_uris}).select('id').single();if(error)throw Error('server_error');
   return json({client_id:data.id,client_name:name,redirect_uris:b.redirect_uris,token_endpoint_auth_method:'none',grant_types:['authorization_code'],response_types:['code']},201);
  }
  if(req.method==='GET'&&path==='authorize'){
   const q=new URL(req.url).searchParams,client=q.get('client_id'),redirect=q.get('redirect_uri'),challenge=q.get('code_challenge'),state=q.get('state');
   if(!uuid(client)||!validRedirect(redirect)||q.get('response_type')!=='code'||q.get('code_challenge_method')!=='S256'||!challenge||!/^[A-Za-z0-9_-]{43}$/.test(challenge)||q.get('resource')!==oauthResource()||(state&&state.length>1000))throw Error('invalid_request');
   const {data:c,error:e}=await db.from('agent_oauth_clients').select('id,redirect_uris').eq('id',client).single();if(e||!c.redirect_uris.includes(redirect))throw Error('invalid_request');
   const scopes=oauthScopes(q.get('scope'));
   const {data,error}=await db.from('agent_oauth_requests').insert({client_id:client,redirect_uri:redirect,challenge,resource:oauthResource(),scopes,state}).select('id').single();if(error)throw Error('server_error');
   return new Response(null,{status:302,headers:{...headers,Location:OAUTH_ISSUER+'/agent-authorize?request_id='+encodeURIComponent(data.id)}});
  }
  if(req.method==='POST'&&path==='token'){
   if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))throw Error('invalid_request');
   const raw=await req.text();if(raw.length>10000)throw Error('invalid_request');const b=new URLSearchParams(raw),verifier=b.get('code_verifier')||'',code=b.get('code')||'';
   if(b.get('grant_type')!=='authorization_code'||!validRedirect(b.get('redirect_uri'))||!uuid(b.get('client_id'))||!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)||!/^[a-f0-9]{64}$/.test(code)||b.get('resource')!==oauthResource())throw Error('invalid_grant');
   const token='cm_agent_'+randomToken();
   const {data,error}=await db.rpc('exchange_agent_oauth',{p_code_hash:await sha256(code),p_client:b.get('client_id'),p_redirect:b.get('redirect_uri'),p_resource:b.get('resource'),p_challenge:await pkceChallenge(verifier),p_token_hash:await sha256(token),p_prefix:token.slice(0,17)});if(error)throw Error('invalid_grant');
   return json({access_token:token,token_type:'Bearer',expires_in:data.expires_in,scope:data.scope});
  }
  if(req.method==='POST'&&['inspect','consent'].includes(path||'')){
   const owner=await requireUser(req),raw=await req.text();if(raw.length>10000)throw Error('invalid_request');const b=JSON.parse(raw);if(!uuid(b.request_id))throw Error('invalid_request');
   const {data:r,error:e}=await db.from('agent_oauth_requests').select('*,client:client_id(name)').eq('id',b.request_id).is('consent_at',null).is('consumed_at',null).gt('expires_at',new Date().toISOString()).single();if(e)throw Error('invalid_request');
   if(path==='inspect')return json({client_name:r.client.name,redirect_uri:r.redirect_uri,requested_scopes:r.scopes,expires_at:r.expires_at,resource:r.resource});
   if(b.confirmed!==true||b.consent_version!=='coupon-agent-v1')throw Error('access_denied');
   const scopes=validateAgentScopes(b.scopes);if(scopes.some(s=>!r.scopes.includes(s)))throw Error('invalid_scope');
   const code=randomToken();const {data:claimed,error}=await db.from('agent_oauth_requests').update({user_id:owner.id,approved_scopes:scopes,code_hash:await sha256(code),consent_at:new Date().toISOString(),expires_at:new Date(Date.now()+120000).toISOString()}).eq('id',r.id).is('consent_at',null).gt('expires_at',new Date().toISOString()).select('id').single();if(error||!claimed)throw Error('invalid_request');
   const redirect=new URL(r.redirect_uri);redirect.searchParams.set('code',code);if(r.state!==null)redirect.searchParams.set('state',r.state);
   return json({redirect_uri:redirect.toString()});
  }
  return json({error:'invalid_request'},404);
 }catch(e){const message=e instanceof Error?e.message:'';return json({error:['invalid_request','invalid_scope','invalid_grant','invalid_client_metadata','access_denied'].includes(message)?message:'server_error'},message==='UNAUTHENTICATED'?401:400)}
});
