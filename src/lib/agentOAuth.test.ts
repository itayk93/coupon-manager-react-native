import{describe,it,expect}from'vitest';
// @ts-ignore Deno requires explicit extension.
import{validRedirect,pkceChallenge,oauthScopes}from'../../supabase/functions/_shared/agentOAuth.ts';
describe('agent OAuth boundary',()=>{
 it('accepts HTTPS and explicit native loopback only',()=>{
  expect(validRedirect('https://claude.ai/api/mcp/auth_callback')).toBe(true);
  expect(validRedirect('http://127.0.0.1:3118/callback')).toBe(true);
  for(const url of ['http://outside.invalid/callback','javascript:alert(1)','https://u:p@outside.invalid/callback','https://outside.invalid/#code','file:///tmp/callback'])expect(validRedirect(url)).toBe(false);
 });
 it('derives S256 challenge using the RFC vector',async()=>expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'));
 it('rejects unknown or elevated scopes and unpaired secrets',()=>{
  expect(()=>oauthScopes('wallet.read admin')).toThrow('INVALID_SCOPES');
  expect(()=>oauthScopes('secrets.read')).toThrow('WALLET_READ_REQUIRED');
  expect(oauthScopes(null)).toEqual(['wallet.read']);
 });
});
