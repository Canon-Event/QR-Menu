import { platformGet } from '@/lib/platform-api'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export async function GET(request:Request,context:{params:Promise<{resource:string}>}){return platformGet(request,(await context.params).resource)}
