# Disposable local fixture DB only. Apply fixture.sql and the three agent/purchase migrations first.
import subprocess,concurrent.futures,json,os
from urllib.parse import urlparse
url=os.environ.get('AGENT_TEST_DATABASE_URL','postgresql://127.0.0.1:55439/postgres')
if urlparse(url).hostname not in ('localhost','127.0.0.1','::1'):raise SystemExit('Refusing nonlocal database')
BASE=['psql',url,'-X','-tA','-v','ON_ERROR_STOP=1']
def q(sql):return subprocess.run(BASE+['-c',sql],capture_output=True,text=True)
def call(i,items=None):
 items=items or '[{"coupon_id":1,"amount":10,"expected_used":10},{"coupon_id":2,"amount":20,"expected_used":20}]'
 return q("set app.test_user='1';select record_coupon_purchase('00000000-0000-4000-8000-%012d','%s','Branch','Address',null);"%(i,items))
q('truncate coupon_usage,coupon_purchases,notifications cascade;update coupon set used_value=case id when 1 then 10 when 2 then 20 else 0 end;')
with concurrent.futures.ThreadPoolExecutor(max_workers=10)as pool:results=list(pool.map(lambda _:call(101),range(10)))
assert all(r.returncode==0 for r in results),[r.stderr for r in results]
r=q("select (select count(*)from coupon_purchases)::text||','||(select count(*)from coupon_usage)::text||','||(select count(*)from notifications)::text||','||(select string_agg(used_value::text,','order by id)from coupon);")
assert r.stdout.strip().splitlines()==['1,2,1,20,40,0'],r.stdout
print('Ten concurrent same-purchase submissions: one receipt, two usages, one notification PASS')
with concurrent.futures.ThreadPoolExecutor(max_workers=2)as pool:results=list(pool.map(lambda i:call(i,'[{"coupon_id":1,"amount":5,"expected_used":20}]'),[102,103]))
assert sum(r.returncode==0 for r in results)==1,[(r.returncode,r.stderr)for r in results]
assert 'BALANCE_CHANGED_REVIEW_AGAIN'in next(r.stderr for r in results if r.returncode),[(r.returncode,r.stderr)for r in results]
r=q("select (select used_value from coupon where id=1)::text||','||(select count(*)from coupon_purchases)::text;")
assert r.stdout.strip().splitlines()==['25,2'],r.stdout
print('Concurrent different purchases with stale same expected balance: one commits, one blocks PASS')
# Cross-coupon stable lock order using reversed request order.
items1='[{"coupon_id":1,"amount":1,"expected_used":25},{"coupon_id":2,"amount":1,"expected_used":40}]'
items2='[{"coupon_id":2,"amount":1,"expected_used":40},{"coupon_id":1,"amount":1,"expected_used":25}]'
with concurrent.futures.ThreadPoolExecutor(max_workers=2)as pool:results=list(pool.map(lambda x:call(*x),[(104,items1),(105,items2)]))
assert sum(r.returncode==0 for r in results)==1,[(r.returncode,r.stderr)for r in results]
assert all('deadlock'not in r.stderr for r in results),[r.stderr for r in results]
print('Reversed cross-coupon request order: no deadlock or partial second write PASS')
