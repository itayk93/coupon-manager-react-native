// Isolated request tests. Mock database/provider transport, no production calls.
let handler:(req:Request)=>Promise<Response>;
const originalServe=Deno.serve,originalFetch=globalThis.fetch;
(Deno as any).serve=(fn:typeof handler)=>{handler=fn;return {}};
Deno.env.set('SUPABASE_URL','https://local.invalid');Deno.env.set('SUPABASE_SERVICE_ROLE_KEY','local-service-test-only');
let scopes=['wallet.read'],revoked=false;
globalThis.fetch=async(input:RequestInfo|URL)=>{
 const url=String(input instanceof Request?input.url:input);
 const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 if(url.includes('/rpc/authenticate_agent_connection'))return revoked?json({message:'INVALID_CONNECTION',code:'28000'},401):json({id:'connection-1',user_id:1,scopes});
 if(url.includes('/rest/v1/users'))return json({id:1,public_id:'user1',email:'one@example.com',is_deleted:false,auth_user_id:'auth1'});
 if(url.includes('/rest/v1/coupon_usage')||url.includes('/rest/v1/coupon_transaction'))return json([]);
 if(url.includes('/rest/v1/coupon_shares'))return json([]);
 if(url.includes('/rest/v1/coupon?'))return json([{id:1,user_id:1,company:'A',code:'SECRET',description:'SECRET',cvv:'123',value:100}]);
 if(url.includes('/rest/v1/agent_audit'))return json(null,201);
 throw Error('Unexpected test fetch '+url);
};
await import('../../functions/agent-api/index.ts');
Deno.serve=originalServe;
const request=async(body:unknown,token='cm_agent_'+'a'.repeat(64))=>{const response=await handler(new Request('https://local.invalid/functions/v1/agent-api',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()}};
const assert=(ok:unknown,why:string)=>{if(!ok)throw Error(why)};
Deno.test('token scope, own read redaction, missing fields, write approval and MCP boundaries',async()=>{
 assert((await request({mode:'catalog'},'bad')).status===401,'invalid token');
 revoked=true;assert((await request({mode:'catalog'})).status===401,'revoked token');revoked=false;
 const read=await request({mode:'read',operation:'wallet.list'});assert(read.status===200,'read succeeds');assert(read.body.data[0].company==='A'&&!('code'in read.body.data[0]),'secrets redacted');
 const denied=await request({mode:'prepare',operation:'wallet.create',input:{coupon:{company:'A',code:'secret'}},idempotency_key:'test-key-1'});assert(denied.status===403,'write scope rejected');
 scopes=['wallet.read','usage.write'];const missing=await request({mode:'prepare',operation:'usage.record',input:{},idempotency_key:'test-key-2'});assert(missing.body.state==='needs_input'&&missing.body.saved===false,'no guess/no save');
 const unsafe=await request({mode:'read',operation:'wallet.list',input:{user_id:2}});assert(unsafe.status===400,'identity override rejected');
 const commit=await request({mode:'approve',operation:'usage.record',input:{}});assert(commit.body.state==='needs_input'||commit.status===400,'no agent approval');
 const mcp=await request({jsonrpc:'2.0',id:3,method:'tools/list'});assert(mcp.body.result.tools[0].name==='coupon_master','MCP tool schema');
 globalThis.fetch=originalFetch;
});
