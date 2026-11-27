import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { inviteUser, type InvitableRole } from '@/lib/invite-user'

const ALLOWED_ROLES: readonly InvitableRole[] = ['animateur', 'collaborateur', 'participant']

export async function POST(request: NextRequest) {
  // Vérifier que l'appelant est admin
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Non authentifié' }, { status: 401 })
  }

  const { data: profile } = await supabase
    .from('users')
    .select('role')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'admin') {
    return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  }

  // Lire le body
  const body = await request.json()
  const email = String(body.email ?? '').trim().toLowerCase()
  const full_name = String(body.full_name ?? '').trim()
  const phone = String(body.phone ?? '').trim() || null
  const role = body.role ?? 'animateur'

  if (!email || !full_name) {
    return NextResponse.json({ error: 'Email et nom requis' }, { status: 400 })
  }
  if (!ALLOWED_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Rôle invalide' }, { status: 400 })
  }

  const result = await inviteUser(request, { email, full_name, phone, role })
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  return NextResponse.json({ user: { id: result.userId, email: result.email } }, { status: 201 })
}
