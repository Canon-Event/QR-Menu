export const serviceCatalog = [
  {key:'digital_menu',name:'Digital menu',group:'Menu',description:'Publish and manage dishes, categories and the public QR menu.'},
  {key:'photos',name:'Dish photos',group:'Menu',description:'Show and edit dish photography.'},
  {key:'videos',name:'Dish videos',group:'Menu',description:'Show and edit dish videos.'},
  {key:'models_3d',name:'3D dish models',group:'Menu',description:'Show and edit 3D models.'},
  {key:'menu_design',name:'Menu customization',group:'Menu',description:'Change menu templates, typography, colors and template images.'},
  {key:'csv_tools',name:'CSV import & export',group:'Menu',description:'Import and export menu spreadsheets.'},
  {key:'ai_menu',name:'Menu photo import',group:'Menu',description:'Scan menu photos, review drafts and publish extracted dishes.'},
  {key:'orders',name:'Ordering & order dashboard',group:'Restaurant operations',description:'Accept new orders and manage the order queue.'},
  {key:'billing',name:'Billing & POS',group:'Restaurant operations',description:'Invoices, restaurant payments, kitchen and table operations.'},
  {key:'table_verification',name:'Guest phone verification',group:'Restaurant operations',description:'Approve guest phones and manage ordering access.'},
  {key:'inventory',name:'Inventory & recipes',group:'Restaurant operations',description:'Ingredients, stock quantities and dish recipes.'},
  {key:'loyalty',name:'Loyalty & rewards',group:'Restaurant operations',description:'Customer cards, stamps and reward management.'},
  {key:'employees',name:'Employee management',group:'Team & insights',description:'Employee directory, departments, outlets, attendance, leave and payroll.'},
  {key:'team',name:'Staff workspace',group:'Team & insights',description:'Team invitations, staff roles and staff workspace access.'},
  {key:'analytics',name:'Analytics & reports',group:'Team & insights',description:'Menu visits, sales analytics and financial reports.'},
  {key:'notifications',name:'Notifications',group:'Team & insights',description:'In-app alerts, reminders and Web Push subscriptions.'},
] as const
export type ServiceKey=typeof serviceCatalog[number]['key']
export type ServiceFlags=Record<ServiceKey,boolean>
export const serviceKeys=serviceCatalog.map(s=>s.key)
export function isServiceKey(value:unknown):value is ServiceKey{return typeof value==='string'&&serviceKeys.includes(value as ServiceKey)}
export function validServiceFlags(value:unknown,overrides=false){
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const entries=Object.entries(value)
  return (overrides||entries.length===serviceKeys.length)&&entries.every(([k,v])=>isServiceKey(k)&&(typeof v==='boolean'||overrides&&v===null))
}
