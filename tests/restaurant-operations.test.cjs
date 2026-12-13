const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { posDatabase } = require('./helpers/pos-database.cjs')
const { installServiceMigrations } = require('./helpers/service-migrations.cjs')

test('recipe stock, batch prep and floor turnover through restaurant entry points', async t => {
  const h = await posDatabase()
  t.after(() => h.db.close())
  const query = async (sql, args = []) => (await h.db.query(sql,args)).rows
  await installServiceMigrations(h.db)
  await h.db.exec(fs.readFileSync('supabase/phase-floor-service.sql','utf8'))
  const migration = fs.readFileSync('supabase/phase-restaurant-operations.sql','utf8')
  await h.db.exec(migration)
  await h.db.exec(migration)
  const ing = randomUUID(), waiter = randomUUID()
  await query("insert into auth.users(id) values($1)",[waiter])
  await query("insert into restaurant_team(restaurant_id,user_id,role,display_name) values($1,$2,'waiter','Floor')",[h.restaurant,waiter])
  await query("insert into ingredients(id,restaurant_id,name,quantity,unit) values($1,$2,'Beans',0.060,'kg')",[ing,h.restaurant])
  const recipe = async (unit, quantity=15) => query('select stock_recipe_replace($1,$2,$3)',[h.restaurant,h.dish,JSON.stringify([{ ingredient_id:ing, unit, quantity }])])
  const qty = async () => {
    await h.db.exec('reset role')
    return Number((await query('select quantity from ingredients where id=$1',[ing]))[0].quantity)
  }
  const submit = async (quantity,note,key=randomUUID()) => {
    await h.as(h.owner)
    return (await query("select team_order($1,$2,'Guest',$3,$4,null) result",[h.restaurant,key,note,JSON.stringify([{dishId:h.dish,quantity}])]))[0].result
  }
  const floor = async (action,id=null) => {
    await h.as(waiter)
    return (await query('select staff_floor($1,$2,$3,null) result',[h.restaurant,action,id]))[0].result
  }
  await h.as(h.owner)
  await recipe('g')
  await assert.rejects(()=>recipe('ml'),/compatible/)
  const options = {...h.settings,stock_enabled:true,batch_enabled:true,floor_details_enabled:true}
  await h.ownerAction('settings',options)
  const key = randomUUID()
  const first = await submit(2,'No sugar',key)
  assert.equal((await submit(2,'No sugar',key)).public_token,first.public_token)
  assert.equal(await qty(),0.030)
  await submit(1,'Extra hot')
  await submit(1,'No sugar')
  assert.equal(await qty(),0)
  assert.deepEqual((await query("select stock_sold_out('green-bistro') id")).map(x=>x.id),[h.dish])
  await assert.rejects(()=>submit(1,'Another'),/insufficient stock/)
  await h.as(h.owner)
  const state = await h.ownerAction('state')
  assert.equal(state.orders.length,3)
  assert.deepEqual(state.batches.map(x=>[x.note,x.quantity]),[['Extra hot',1],['No sugar',3]])
  assert.equal(state.batches[1].tickets.length,2)
  const ticket = state.kitchen.find(k=>k.order_number===first.order_number)
  await h.ownerAction('kitchen_move',{ticket_id:ticket.id,version:ticket.version,state:'preparing'})
  await h.ownerAction('kitchen_move',{ticket_id:ticket.id,version:ticket.version+1,state:'cancelled',reason:'Customer left'})
  assert.equal(await qty(),0)
  await h.as(h.owner)
  const review = (await h.ownerAction('state')).stock_reviews[0]
  await h.as(waiter)
  await assert.rejects(()=>h.ownerAction('stock_review',{order_id:review.id,decision:'returned'}),/access denied/i)
  await h.as(h.owner)
  await h.ownerAction('stock_review',{order_id:review.id,decision:'returned'})
  await assert.rejects(()=>h.ownerAction('stock_review',{order_id:review.id,decision:'returned'}),/handled/)
  assert.equal(await qty(),0.030)
  await h.as(h.owner)
  const queued = state.kitchen.find(k=>k.customer_note==='Extra hot')
  await h.ownerAction('kitchen_move',{ticket_id:queued.id,version:queued.version,state:'cancelled',reason:'Guest cancelled'})
  assert.equal(await qty(),0.045)

  await h.as(h.owner)
  const a = await h.ownerAction('table_create',{name:'A',seats:2})
  const b = await h.ownerAction('table_create',{name:'B',seats:2})
  const visit = await h.ownerAction('visit_open',{table_id:a.id})
  const scan = (await query('select scan_token from pos_tables where id=$1',[a.id]))[0].scan_token
  const call = async action => {
    await h.as(null,'service_role')
    return (await query("select guest_waiter_call('green-bistro',null,$1,null,$2,$3,$4,null) result",[scan,'b'.repeat(64),action,visit.id]))[0].result
  }
  const water = (await call('water')).requests.water.call
  assert.equal((await call('water')).requests.water.call,water)
  assert.equal((await call('bill')).requests.bill.state,'requested')
  assert.deepEqual((await floor('list')).calls.map(x=>x.kind).sort(),['bill','water'])
  await h.as(h.owner)
  await h.ownerAction('visit_transfer',{visit_id:visit.id,table_id:b.id})
  const task = (await floor('list')).cleaning[0]
  assert.equal(task.table,'A')
  await assert.rejects(()=>h.ownerAction('visit_open',{table_id:a.id}),/clean/)
  assert.equal((await floor('clean',task.id)).ok,true)
  await h.ownerAction('visit_close',{visit_id:visit.id})
  assert.equal((await floor('list')).cleaning[0].table,'B')
  const next = await h.ownerAction('visit_open',{table_id:a.id})
  await h.ownerAction('visit_close',{visit_id:next.id})
  assert.equal((await floor('clean',task.id)).http_status,409)
  assert.equal((await floor('list')).cleaning.length,2)
  await h.as(h.owner)
  await h.ownerAction('settings',{...options,floor_details_enabled:false})
  await h.ownerAction('visit_open',{table_id:a.id})
})
