import{beforeEach,describe,it,expect,vi}from'vitest';
const state=vi.hoisted(()=>({session:{user:{id:'a',email:'a@example.com'},access_token:'jwt-a'}as any,invoke:vi.fn(async()=>({data:{data:{token:'secret'}},error:null}))}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{auth:{getSession:async()=>({data:{session:state.session},error:null}),getUser:async()=>({data:{user:state.session?.user},error:null})},functions:{invoke:state.invoke}}}));
import{manageAgent}from'./agentConnections';
beforeEach(()=>{state.session={user:{id:'a',email:'a@example.com'},access_token:'jwt-a'};state.invoke.mockReset();state.invoke.mockResolvedValue({data:{data:{token:'secret'}},error:null})});
describe('connection management account pinning',()=>{
 it('pins transport to canonical current token',async()=>{await manageAgent({action:'create'},'a@example.com');expect(state.invoke).toHaveBeenCalledWith('manage-agent-connections',{body:{action:'create'},headers:{Authorization:'Bearer jwt-a'}})});
 it('rejects an old screen after account switch before mutation',async()=>{await expect(manageAgent({action:'approve'},'b@example.com')).rejects.toThrow();expect(state.invoke).not.toHaveBeenCalled()});
 it('does not reveal a one-time token or receipt after a mid-request account switch',async()=>{state.invoke.mockImplementationOnce(async()=>{state.session={user:{id:'b',email:'b@example.com'},access_token:'jwt-b'};return{data:{data:{token:'secret'}},error:null}});await expect(manageAgent({action:'create'},'a@example.com')).rejects.toThrow('החשבון השתנה')});
});
