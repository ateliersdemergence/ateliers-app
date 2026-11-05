import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { inviteUser } from '@/lib/invite-user'

// Accepte une candidature du formulaire « Nous rejoindre » (super admin uniquement)
// - animateur : invitation par email avec le rôle animateur, ou passage en
//   animateur d'un compte participant / collaborateur existant
// - entreprise : création de la fiche entreprise partenaire
export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users')
    .select('role, is_super_admin')
    .eq('id', user.id)
    .single()
  if (profile?.role !== 'admin' || !profile.is_super_admin) {
    return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  }

  const body = await request.json().catch(() => null) as { id?: unknown } | null
  const id = typeof body?.id === 'string' ? body.id : null
  if (!id) return NextResponse.json({ error: 'Candidature manquante' }, { status: 400 })

  const admin = createAdminClient()

  // Réserver la candidature : une seule acceptation, même en cas de double clic
  const { data: candidature } = await admin
    .from('candidatures')
    .update({ status: 'acceptee', processed_at: new Date().toISOString(), processed_by: user.id })
    .eq('id', id)
    .neq('status', 'acceptee')
    .select('id, type, nom, email, data, status')
    .maybeSingle()

  if (!candidature) {
    return NextResponse.json({ error: 'Candidature introuvable ou déjà acceptée.' }, { status: 409 })
  }

  // En cas d'échec, la candidature redevient « nouvelle »
  const undo = () => admin
    .from('candidatures')
    .update({ status: 'nouvelle', processed_at: null, processed_by: null })
    .eq('id', id)

  const data = (candidature.data ?? {}) as Record<string, string | undefined>
  const nom = String(candidature.nom ?? '').trim()
  const email = String(candidature.email ?? '').trim().toLowerCase()
  const phone = data.telephone?.trim() || null

  if (!nom || !email) {
    await undo()
    return NextResponse.json({ error: 'Le nom et l’email sont obligatoires.' }, { status: 400 })
  }

  let resultId: string
  let message: string

  if (candidature.type === 'animateur') {
    // Compte déjà existant avec cet email ?
    const { data: existing } = await admin
      .from('users')
      .select('id, role, full_name')
      .eq('email', email)
      .maybeSingle()

    if (existing) {
      if (existing.role === 'admin') {
        await undo()
        return NextResponse.json({ error: 'Cet email correspond à un compte admin : rien à faire.' }, { status: 400 })
      }
      if (existing.role !== 'animateur') {
        // Le trigger sync_role_to_app_metadata recopie le rôle dans app_metadata
        const { error } = await admin.from('users').update({ role: 'animateur' }).eq('id', existing.id)
        if (error) {
          await undo()
          return NextResponse.json({ error: `Le rôle n’a pas pu être modifié : ${error.message}` }, { status: 500 })
        }
      }
      resultId = existing.id
      message = existing.role === 'animateur'
        ? `${existing.full_name ?? nom} était déjà animateur.`
        : `Le compte existant de ${existing.full_name ?? nom} est passé animateur.`
    } else {
      const result = await inviteUser(request, { email, full_name: nom, phone, role: 'animateur' })
      if (!result.ok) {
        await undo()
        return NextResponse.json({ error: result.error }, { status: result.status })
      }
      resultId = result.userId
      message = `Invitation envoyée à ${email} : ${nom} est enregistré comme animateur.`
    }
  } else if (candidature.type === 'entreprise') {
    const { data: duplicate } = await admin
      .from('entreprises')
      .select('id')
      .ilike('name', nom.replace(/[\\%_]/g, '\\$&'))
      .limit(1)
      .maybeSingle()
    if (duplicate) {
      await undo()
      return NextResponse.json({ error: `L’entreprise « ${nom} » existe déjà dans les entreprises partenaires.` }, { status: 409 })
    }

    const website = data.site_web?.trim()
    const { data: entreprise, error } = await admin
      .from('entreprises')
      .insert({
        name: nom,
        contact_email: email,
        contact_phone: phone,
        address: data.adresse?.trim() || null,
        description: data.description?.trim() || null,
        website: website ? (/^https?:\/\//i.test(website) ? website : `https://${website}`) : null,
      })
      .select('id')
      .single()

    if (error || !entreprise) {
      await undo()
      return NextResponse.json({ error: `L’entreprise n’a pas pu être créée : ${error?.message ?? 'erreur inconnue'}` }, { status: 500 })
    }
    resultId = entreprise.id
    message = `${nom} est ajoutée aux entreprises partenaires.`
  } else {
    await undo()
    return NextResponse.json({ error: 'Type de candidature inconnu.' }, { status: 400 })
  }

  await admin.from('candidatures').update({ result_id: resultId }).eq('id', id)

  return NextResponse.json({ ok: true, message, resultId })
}
