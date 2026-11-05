import 'server-only'
import type { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

export type InvitableRole = 'animateur' | 'collaborateur' | 'participant'

// Adresse publique du site, pour le lien de l'email d'invitation
export function getSiteUrl(request: NextRequest) {
  const fromEnv = process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL
  if (fromEnv) return fromEnv.replace(/\/+$/, '')
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? 'https'
  return `${proto}://${host}`
}

export type InviteResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; status: number; error: string; alreadyExists?: boolean }

/**
 * Crée le compte, envoie l'email d'invitation et fixe le rôle côté serveur.
 * Le rôle n'est jamais mis dans user_metadata (modifiable par l'utilisateur).
 */
export async function inviteUser(
  request: NextRequest,
  { email, full_name, phone, role }: { email: string; full_name: string; phone: string | null; role: InvitableRole },
): Promise<InviteResult> {
  const adminClient = createAdminClient()

  const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
    data: { full_name, phone },
    redirectTo: `${getSiteUrl(request)}/definir-mot-de-passe`,
  })

  if (error || !data.user) {
    const message = error?.message ?? 'Erreur inconnue'
    if (/already (been )?registered|already exists/i.test(message)) {
      return { ok: false, status: 400, alreadyExists: true, error: 'Un compte existe déjà avec cet email. Changez plutôt son rôle dans la liste des inscrits.' }
    }
    if (/sending|smtp|email/i.test(message)) {
      return { ok: false, status: 502, error: `L'email d'invitation n'a pas pu être envoyé (${message}). Vérifiez la configuration SMTP Brevo dans Supabase.` }
    }
    return { ok: false, status: 400, error: message }
  }

  // Rôle fixé côté serveur uniquement : app_metadata (non modifiable par l'utilisateur)…
  const { error: metaError } = await adminClient.auth.admin.updateUserById(data.user.id, {
    app_metadata: { ...data.user.app_metadata, role },
  })

  // … et table public.users, qui reste la référence pour l'appli et les règles RLS
  const { error: profileError } = await adminClient
    .from('users')
    .update({ role, full_name, phone })
    .eq('id', data.user.id)

  if (metaError || profileError) {
    return {
      ok: false,
      status: 500,
      error: `Invitation envoyée, mais le rôle n'a pas pu être enregistré : ${(metaError ?? profileError)!.message}`,
    }
  }

  return { ok: true, userId: data.user.id, email: data.user.email ?? email }
}
