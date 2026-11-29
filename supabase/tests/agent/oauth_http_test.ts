let handler:(req:Request)=>Promise<Response>;
const serve=Deno.serve,originalFetch=globalThis.fetch;(Deno as any).serve=(fn:typeof handler)=>{handler=fn;return {}};
Deno.env.set('SUPABASE_URL','https://local.invalid');Deno.env.set('SUPABASE_SERVICE_ROLE_KEY','test-service');Deno.env.set('SUPABASE_ANON_KEY','test-anon');
const id='00000000-0000-4000-8000-000000000001';let exchanges=0;
globalThis.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
 const url=String(input instanceof Request?input.url:input),json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 if(url.includes('/rpc/agent_oauth_rate'))return json(null);
 if(url.includes('/rpc/exchange_agent_oauth')){exchanges++;return json({expires_in:3600,scope:'wallet.read'})}
 if(url.includes('/rest/v1/agent_oauth_clients'))return json(init?.method==='POST'?{id}:{id,redirect_uris:['https://claude.ai/api/mcp/auth_callback']});
 if(url.includes('/rest/v1/agent_oauth_requests'))return json({id});
 throw Error('Unexpected fetch '+url);
};
await import('../../functions/agent-oauth/index.ts');Deno.serve=serve;
const request=async(path:string,method='GET',body?:string,type='application/json')=>handler(new Request('https://local.invalid/functions/v1/agent-oauth/'+path,{method,headers:{'content-type':type,'x-forwarded-for':'127.0.0.1'},body}));
const assert=(v:unknown,msg:string)=>{if(!v)throw Error(msg)};
Deno.test('OAuth HTTP metadata, registration, redirect exactness, PKCE and resource',async()=>{
 const m=await(await request('metadata')).json();assert(m.code_challenge_methods_supported[0]==='S256'&&!m.grant_types_supported.includes('client_credentials'),'safe metadata');
 assert((await request('register','POST',JSON.stringify({redirect_uris:['http://evil.invalid/callback']}))).status===400,'insecure redirect');
 assert((await request('register','POST',JSON.stringify({client_name:'Test',redirect_uris:['https://claude.ai/api/mcp/auth_callback']}))).status===201,'registration');
 const q=new URLSearchParams({client_id:id,redirect_uri:'https://claude.ai/api/mcp/auth_callback',response_type:'code',code_challenge:'a'.repeat(43),code_challenge_method:'S256',resource:'https://local.invalid/functions/v1/agent-api',scope:'wallet.read',state:'preserved'});
 let r=await request('authorize?'+q);assert(r.status===302&&r.headers.get('location')?.includes('/agent-authorize?request_id='),'consent route');
 q.set('redirect_uri','https://attacker.invalid/callback');assert((await request('authorize?'+q)).status===400,'redirect not registered');
 q.set('redirect_uri','https://claude.ai/api/mcp/auth_callback');q.set('code_challenge_method','plain');assert((await request('authorize?'+q)).status===400,'plain PKCE rejected');
 const token=new URLSearchParams({grant_type:'authorization_code',client_id:id,code:'a'.repeat(64),code_verifier:'b'.repeat(43),redirect_uri:'https://claude.ai/api/mcp/auth_callback',resource:'https://wrong.invalid'});
 assert((await request('token','POST',token.toString(),'application/x-www-form-urlencoded')).status===400&&exchanges===0,'wrong resource not exchanged');
 token.set('resource','https://local.invalid/functions/v1/agent-api');token.delete('redirect_uri');assert((await request('token','POST',token.toString(),'application/x-www-form-urlencoded')).status===400&&exchanges===0,'missing redirect not exchanged');token.set('redirect_uri','https://claude.ai/api/mcp/auth_callback');r=await request('token','POST',token.toString(),'application/x-www-form-urlencoded');const result=await r.json();assert(r.status===200&&result.access_token.startsWith('cm_agent_')&&result.expires_in===3600,'dedicated bounded token');
});
