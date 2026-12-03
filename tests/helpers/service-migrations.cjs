const fs=require('node:fs')
async function installServiceMigrations(db){
  await db.exec('reset role')
  for(const file of ['phase-subscriptions.sql','phase-platform-admin.sql','phase-service-access.sql'])await db.exec(fs.readFileSync('supabase/'+file,'utf8'))
}
module.exports={installServiceMigrations}
