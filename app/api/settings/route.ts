import { menuTemplateIds } from '@/lib/template-catalog'
import { readJsonBody } from '@/lib/request-security'
import { NextResponse } from 'next/server'
import { getOwnedRestaurant, menuDatabaseError, rejectUnsafeRequest } from '@/lib/menu-api'
import { cleanText } from '@/lib/menu-validation'
import { MENU_FONT_KEYS } from '@/lib/menu-fonts'
import { parseCategoryPresentation } from '@/lib/menu-layout'
import { requireService } from '@/lib/service-access'

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const colorPattern = /^#[0-9a-f]{6}$/i
// Menu messages and opening hours are intentionally multiline in the editor.
const cleanMenuMultiline = (value: unknown, limit: number) => typeof value === 'string'
  ? value.replace(/\r\n?/g, '\n').split('\n').map(line => cleanText(line, limit)).join('\n').trim().slice(0, limit)
  : ''

export async function PATCH(request: Request) {
  const unsafe = rejectUnsafeRequest(request); if (unsafe) return unsafe
  const auth = await getOwnedRestaurant(); if ('error' in auth) return auth.error
  const body = (await readJsonBody(request) ?? {})
  const section = body?.section
  if(['template','template_customization','qr'].includes(section)){const denied=await requireService(auth.restaurantId,'menu_design');if(denied)return denied}
  if(section==='menu_mode'&&body.menuMode==='ordering'){const denied=await requireService(auth.restaurantId,'orders');if(denied)return denied}

  if (section === 'account') {
    const displayName = cleanText(body?.displayName, 100)
    if (displayName.length < 2 || displayName.length > 100) return NextResponse.json({ error: 'Display name must be 2–100 characters.' }, { status: 400 })
    const { error } = await auth.supabase.auth.updateUser({ data: { full_name: displayName } })
    if (error) return NextResponse.json({ error: 'Could not update your account profile.' }, { status: 503 })
    return NextResponse.json({ displayName })
  }

  const updates: Record<string, unknown> = {}
  if (section === 'restaurant') {
    const name = cleanText(body?.name, 100)
    const slug = typeof body?.slug === 'string' ? body.slug.trim().toLowerCase() : ''
    const description = cleanText(body?.description, 300)
    const address = cleanText(body?.address, 250)
    const phone = cleanText(body?.phone, 30)
    const logoUrl = typeof body?.logoUrl === 'string' ? body.logoUrl.trim() : ''
    const currency = ['INR', 'USD', 'EUR', 'GBP', 'AED'].includes(body?.currency) ? body.currency : null
    if (name.length < 2 || name.length > 100) return NextResponse.json({ error: 'Restaurant name must be 2–100 characters.' }, { status: 400 })
    if (!slugPattern.test(slug) || slug.length < 3 || slug.length > 50) return NextResponse.json({ error: 'Menu address must use 3–50 lowercase letters, numbers, and hyphens.' }, { status: 400 })
    if (description.length > 300 || address.length > 250 || phone.length > 30) return NextResponse.json({ error: 'One or more fields are too long.' }, { status: 400 })
    if (logoUrl && (!/^https:\/\//i.test(logoUrl) || logoUrl.length > 2048)) return NextResponse.json({ error: 'Logo must be a valid HTTPS URL.' }, { status: 400 })
    if (!currency) return NextResponse.json({ error: 'Select a supported currency.' }, { status: 400 })
    Object.assign(updates, { name, slug, description: description || null, address: address || null, phone: phone || null, logo_url: logoUrl || null, currency })
  } else if (section === 'menu_mode') {
    if (body?.menuMode !== 'ordering' && body?.menuMode !== 'view_only') return NextResponse.json({ error: 'Choose a valid menu mode.' }, { status: 400 })
    updates.menu_mode = body.menuMode
  } else if (section === 'template') {
    if (!menuTemplateIds.includes(body?.template)) return NextResponse.json({ error: 'Select a valid template.' }, { status: 400 })
    updates.template = body.template
    updates.menu_presentation = 'template'
  } else if (section === 'template_customization') {
    const template = menuTemplateIds.includes(body?.template) ? body.template : null
    const rawFont = typeof body?.font === 'string' ? body.font.trim() : ''
    const font = MENU_FONT_KEYS.includes(rawFont as typeof MENU_FONT_KEYS[number]) || /^[A-Za-z0-9 .'-]{1,100}$/.test(rawFont) ? rawFont : null
    const primaryColor = typeof body?.primaryColor === 'string' && colorPattern.test(body.primaryColor) ? body.primaryColor.toLowerCase() : null
    const sizes = {
      restaurantNameSize: Number(body?.restaurantNameSize),
      subtitleSize: Number(body?.subtitleSize),
      menuTitleSize: Number(body?.menuTitleSize),
      categorySize: Number(body?.categorySize),
      dishNameSize: Number(body?.dishNameSize),
      descriptionSize: Number(body?.descriptionSize),
      priceSize: Number(body?.priceSize),
      addressSize: Number(body?.addressSize),
    }
    const imageUrl = typeof body?.imageUrl === 'string' ? body.imageUrl.trim() : ''
    const menuPageLayout = ['four', 'botanical', 'both'].includes(body?.menuPageLayout) ? body.menuPageLayout : 'both'
    const copy = {
      coverEyebrow: cleanText(body?.coverEyebrow, 100),
      coverSideNote: cleanText(body?.coverSideNote, 100),
      coverTagline: cleanText(body?.coverTagline, 100),
      menuLabel: cleanText(body?.menuLabel, 40),
      sectionKicker: cleanText(body?.sectionKicker, 100),
      categoryTagline: cleanText(body?.categoryTagline, 100),
      thankYouTitle: cleanText(body?.thankYouTitle, 80),
      thankYouSubtitle: cleanText(body?.thankYouSubtitle, 100),
      thankYouMessage: cleanMenuMultiline(body?.thankYouMessage, 240),
      openingHours: cleanMenuMultiline(body?.openingHours, 160),
      coverMenuNote: cleanText(body?.coverMenuNote, 140),
      coverFooter: cleanText(body?.coverFooter, 140),
      socialHandle: cleanText(body?.socialHandle, 80),
      reserveLabel: cleanText(body?.reserveLabel, 80),
      reserveMessage: cleanMenuMultiline(body?.reserveMessage, 140),
      ingredientNoteTitle: cleanText(body?.ingredientNoteTitle, 100),
      ingredientNote: cleanMenuMultiline(body?.ingredientNote, 300),
      closingFooter: cleanText(body?.closingFooter, 140),
    }
    const artwork = {
      menuImageOne: typeof body?.menuImageOne === 'string' ? body.menuImageOne.trim() : '',
      menuImageTwo: typeof body?.menuImageTwo === 'string' ? body.menuImageTwo.trim() : '',
      menuImageThree: typeof body?.menuImageThree === 'string' ? body.menuImageThree.trim() : '',
      menuImageFour: typeof body?.menuImageFour === 'string' ? body.menuImageFour.trim() : '',
      backImageUrl: typeof body?.backImageUrl === 'string' ? body.backImageUrl.trim() : '',
    }
    if (!template || !font || !primaryColor || Object.values(sizes).some(size => !Number.isInteger(size) || size < 8 || size > 96)) return NextResponse.json({ error: 'Choose valid template settings. Text sizes must be whole pixels between 8 and 96.' }, { status: 400 })
    if (imageUrl && (!/^https:\/\//i.test(imageUrl) || imageUrl.length > 2048)) return NextResponse.json({ error: 'Background image must be a valid HTTPS URL.' }, { status: 400 })
    if (Object.values(artwork).some(url => url && (!/^https:\/\//i.test(url) || url.length > 2048))) return NextResponse.json({ error: 'Every custom artwork URL must use HTTPS.' }, { status: 400 })
    let categoryPresentation
    if (body.categoryPresentation !== undefined) {
      try { categoryPresentation = parseCategoryPresentation(body.categoryPresentation) }
      catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid category settings.' }, { status: 400 }) }
    }
    const { data: current, error: currentError } = await auth.supabase.from('restaurants').select('template_settings').eq('id', auth.restaurantId).maybeSingle()
    if (currentError) return menuDatabaseError(currentError)
    updates.template_settings = { ...(current?.template_settings || {}), [template]: { ...current?.template_settings?.[template], font, primaryColor, imageUrl, menuPageLayout, ...sizes, ...copy, ...artwork, ...(categoryPresentation !== undefined ? { categoryPresentation } : {}) } }
  } else if (section === 'qr') {
    const margin = Number(body?.margin)
    if (!colorPattern.test(body?.foreground) || !colorPattern.test(body?.background) || !Number.isInteger(margin) || margin < 0 || margin > 8) return NextResponse.json({ error: 'Choose valid QR colors and a margin from 0–8.' }, { status: 400 })
    if (body.foreground.toLowerCase() === body.background.toLowerCase()) return NextResponse.json({ error: 'QR foreground and background must be different.' }, { status: 400 })
    Object.assign(updates, { qr_foreground: body.foreground.toLowerCase(), qr_background: body.background.toLowerCase(), qr_margin: margin })
  } else if (section === 'publishing') {
    if (typeof body?.isActive !== 'boolean') return NextResponse.json({ error: 'Invalid publishing status.' }, { status: 400 })
    updates.is_active = body.isActive
  } else return NextResponse.json({ error: 'Invalid settings section.' }, { status: 400 })

  const { data, error } = await auth.supabase.from('restaurants').update(updates).eq('id', auth.restaurantId).select('*').maybeSingle()
  if (error) {
    if (section === 'menu_mode' && (error.code === '42703' || error.code === 'PGRST204')) return NextResponse.json({ error: 'Menu modes are not configured yet. Run supabase/phase-menu-modes.sql in the Supabase SQL Editor.' }, { status: 503 })
    if (error.code === '23505') return NextResponse.json({ error: 'That menu address is already taken.' }, { status: 409 })
    return menuDatabaseError(error)
  }
  if (!data) return NextResponse.json({ error: 'Restaurant not found.' }, { status: 404 })
  return NextResponse.json({ restaurant: data })
}
