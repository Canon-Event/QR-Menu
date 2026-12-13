const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { posDatabase } = require('./helpers/pos-database.cjs')
const { installServiceMigrations } = require('./helpers/service-migrations.cjs')

test('kitchen, waiter and table calls share scoped, rate-limited transitions', async t => {
  const h = await posDatabase()
  t.after(() => h.db.close())
  await installServiceMigrations(h.db)
  const migration = fs.readFileSync('supabase/phase-floor-service.sql','utf8')
  await h.db.exec(migration)
  await h.db.exec(migration)
  const waiter = randomUUID(), kitchen = randomUUID()
  for (const [id, role] of [[waiter,'waiter'],[kitchen,'kitchen']]) {
    await h.db.query('insert into auth.users(id) values($1)', [id])
    await h.db.query('insert into restaurant_team(restaurant_id,user_id,role,display_name) values($1,$2,$3,$3)', [h.restaurant,id,role])
  }
  await h.as(h.owner)
  await h.ownerAction('settings',h.settings)
  const table = await h.ownerAction('table_create',{name:'Patio',seats:2})
  const visit = await h.ownerAction('visit_open',{table_id:table.id})
  const { scan_token: scan } = (await h.db.query('select scan_token from pos_tables where id=$1',[table.id])).rows[0]
  const guest = async (action, target=visit.id, previous=null, code=scan) => {
    await h.as(null,'service_role')
    return (await h.db.query("select guest_waiter_call('green-bistro',null,$1,null,$2,$3,$4,$5) v",
      [code,'b'.repeat(64),action,target,previous])).rows[0].v
  }
  const floor = async (actor,action,id=null,version=null,restaurant=h.restaurant) => {
    await h.as(actor)
    return (await h.db.query('select staff_floor($1,$2,$3,$4) v',[restaurant,action,id,version])).rows[0].v
  }

  assert.equal((await guest('status',null)).state,'idle')
  assert.equal((await guest('call',randomUUID())).state,'unavailable')
  assert.equal((await guest('call',visit.id,null,randomUUID())).state,'unavailable')
  const first = await guest('call')
  assert.equal((await guest('call')).call,first.call)
  assert.equal((await floor(waiter,'list')).calls.length,1)
  await assert.rejects(()=>floor(kitchen,'list'),/access denied/i)
  await assert.rejects(()=>floor(waiter,'acknowledge',first.call,null,h.otherRestaurant),/access denied/i)
  assert.equal((await floor(waiter,'resolve',first.call)).http_status,409)
  let previous = null
  for(let i=0;i<3;i++) {
    const call = await guest('call',visit.id,previous)
    await floor(waiter,'acknowledge',call.call)
    assert.equal((await guest('status')).state,'acknowledged')
    await floor(waiter,'resolve',call.call)
    assert.equal((await guest('call',visit.id,previous)).state,'resolved','delayed retry must not ring again')
    previous=call.call
  }
  assert.equal((await guest('call',visit.id,previous)).http_status,429)
  await h.db.exec('reset role')
  await h.db.query('update restaurants set table_verification_required=true where id=$1',[h.restaurant])
  assert.equal((await guest('call')).state,'unavailable','scan alone cannot bypass waiter approval')
  const order = await h.order()
  await h.as(kitchen)
  const tickets = (await h.db.query('select team_workspace($1) v',[h.restaurant])).rows[0].v.kitchen
  const ticket = tickets.find(k => k.order_id===order)
  assert.equal((await floor(waiter,'serve',ticket.id,ticket.version)).http_status,409)
  for(const [index,state] of ['preparing','ready'].entries()) {
    await h.as(kitchen)
    await h.ownerAction('kitchen_move',{ticket_id:ticket.id,version:ticket.version+index,state})
    await h.as(h.owner)
    assert.equal((await h.db.query('select status from orders where id=$1',[order])).rows[0].status,state)
  }
  const ready = (await floor(waiter,'list')).tickets[0]
  assert.equal((await floor(waiter,'serve',ready.id,ready.version-1)).http_status,409)
  assert.equal((await floor(waiter,'serve',ready.id,ready.version)).ok,true)
  assert.equal((await floor(waiter,'serve',ready.id,ready.version)).http_status,409)
  await h.as(h.owner)
  assert.equal((await h.db.query('select status from orders where id=$1',[order])).rows[0].status,'completed')
  await h.ownerAction('visit_close',{visit_id:visit.id})
  await h.ownerAction('visit_open',{table_id:table.id})
  await h.db.exec('reset role')
  await h.db.query('update restaurants set table_verification_required=false where id=$1',[h.restaurant])
  assert.equal((await guest('call')).state,'unavailable','old visit cannot call on behalf of the next guests')
  await h.as(null)
  await assert.rejects(()=>h.db.query('select * from waiter_calls'),/permission denied/)
  await assert.rejects(()=>h.db.query("select guest_waiter_call('green-bistro',null,null,null,null,'status',null)"),/permission denied/)
})

