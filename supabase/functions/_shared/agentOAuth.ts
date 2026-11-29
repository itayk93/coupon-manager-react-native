// @ts-ignore Explicit extension required by Edge runtime.
import {AGENT_SCOPES,validateAgentScopes} from './agentCatalog.ts';
export const OAUTH_ISSUER='https://coupons.itaykarkason.com';
export const oauthResource=()=>(globalThis as any).Deno.env.get('SUPABASE_URL')+'/functions/v1/agent-api';
export const oauthBase=()=>(globalThis as any).Deno.env.get('SUPABASE_URL')+'/functions/v1/agent-oauth';
export const sha256=async(value:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
export const randomToken=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(v=>v.toString(16).padStart(2,'0')).join('');
export const pkceChallenge=async(verifier:string)=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export function validRedirect(value:unknown):value is string{
 if(typeof value!=='string'||value.length>2048)return false;
 try{const u=new URL(value);return !u.username&&!u.password&&!u.hash&&(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))}catch{return false}
}
export function oauthScopes(value:string|null){const scopes=(value||'wallet.read').split(/\s+/).filter(Boolean);return validateAgentScopes(scopes)}
export function oauthMetadata(){return{issuer:OAUTH_ISSUER,authorization_endpoint:oauthBase()+'/authorize',token_endpoint:oauthBase()+'/token',registration_endpoint:oauthBase()+'/register',response_types_supported:['code'],grant_types_supported:['authorization_code'],token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256'],scopes_supported:AGENT_SCOPES}}
