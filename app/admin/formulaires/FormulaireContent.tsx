'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale'
import {
  UserCheck, Building2, Mail, Phone, MapPin, Globe, FileText, X, ChevronRight,
  Pencil, Check, Ban, RotateCcw, Save,
} from 'lucide-react'
import Card from '@/components/ui/Card'
import { createClient } from '@/lib/supabase/client'

type Status = 'nouvelle' | 'acceptee' | 'refusee'

interface Candidature {
  id: string
  type: 'animateur' | 'entreprise'
  nom: string
  email: string
  data: Record<string, string> | null
  created_at: string
  status?: Status
  processed_at?: string | null
}

type Tab = 'animateur' | 'entreprise'

// Champs modifiables de chaque type de candidature (stockés dans `data`)
const FIELDS: Record<Tab, { key: string; label: string; multiline?: boolean }[]> = {
  animateur: [
    { key: 'telephone', label: 'Téléphone' },
    { key: 'specialite', label: 'Spécialité' },
    { key: 'motivation', label: 'Motivation', multiline: true },
  ],
  entreprise: [
    { key: 'telephone', label: 'Téléphone' },
    { key: 'adresse', label: 'Adresse' },
    { key: 'site_web', label: 'Site web' },
    { key: 'description', label: 'Description', multiline: true },
  ],
}

const STATUS_BADGE: Record<Status, { label: string; className: string }> = {
  nouvelle: { label: 'Nouvelle', className: 'bg-blue-50 text-blue-600' },
  acceptee: { label: 'Acceptée', className: 'bg-green-50 text-green-600' },
  refusee: { label: 'Refusée', className: 'bg-gray-100 text-gray-500' },
}

const inputClass =
  'w-full px-3 py-2 rounded-xl border border-[var(--border)] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent transition'

export default function FormulaireContent({ candidatures: initial }: { candidatures: Candidature[] }) {
  const [candidatures, setCandidatures] = useState(initial)
  const [tab, setTab] = useState<Tab>('animateur')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<{ nom: string; email: string; data: Record<string, string> }>({ nom: '', email: '', data: {} })
  const [busy, setBusy] = useState<null | 'save' | 'accept' | 'refuse' | 'reopen'>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const router = useRouter()
  const supabase = createClient()

  const selected = candidatures.find(c => c.id === selectedId) ?? null
  const statusOf = (c: Candidature): Status => c.status ?? 'nouvelle'

  const animateurs = candidatures.filter(c => c.type === 'animateur')
  const entreprises = candidatures.filter(c => c.type === 'entreprise')
  const list = tab === 'animateur' ? animateurs : entreprises
  const pending = (items: Candidature[]) => items.filter(c => statusOf(c) === 'nouvelle').length

  // Grouper par date
  const grouped = list.reduce<Record<string, Candidature[]>>((acc, c) => {
    const date = format(parseISO(c.created_at), 'EEEE d MMMM yyyy', { locale: fr })
    if (!acc[date]) acc[date] = []
    acc[date].push(c)
    return acc
  }, {})

  function open(c: Candidature) {
    setSelectedId(c.id)
    setEditing(false)
    setError('')
    setSuccess('')
  }

  function close() {
    if (busy) return
    setSelectedId(null)
    setEditing(false)
  }

  function startEdit(c: Candidature) {
    setForm({ nom: c.nom, email: c.email, data: { ...(c.data ?? {}) } })
    setEditing(true)
    setError('')
    setSuccess('')
  }

  function patch(id: string, changes: Partial<Candidature>) {
    setCandidatures(prev => prev.map(c => (c.id === id ? { ...c, ...changes } : c)))
  }

  async function handleSave(c: Candidature) {
    const nom = form.nom.trim()
    const email = form.email.trim().toLowerCase()
    if (!nom || !email) { setError('Le nom et l’email sont obligatoires.'); return }
    const data = Object.fromEntries(Object.entries(form.data).map(([k, v]) => [k, v.trim()]))

    setBusy('save'); setError('')
    const { error: err } = await supabase.from('candidatures').update({ nom, email, data }).eq('id', c.id)
    setBusy(null)
    if (err) { setError(err.message); return }
    patch(c.id, { nom, email, data })
    setEditing(false)
    setSuccess('Modifications enregistrées.')
  }

  async function handleStatus(c: Candidature, status: 'refusee' | 'nouvelle') {
    setBusy(status === 'refusee' ? 'refuse' : 'reopen'); setError(''); setSuccess('')
    const { error: err } = await supabase.from('candidatures').update({ status }).eq('id', c.id)
    setBusy(null)
    if (err) { setError(err.message); return }
    patch(c.id, { status, processed_at: status === 'nouvelle' ? null : new Date().toISOString() })
    setSuccess(status === 'refusee' ? 'Candidature refusée.' : 'Candidature remise en attente.')
  }

  async function handleAccept(c: Candidature) {
    setBusy('accept'); setError(''); setSuccess('')
    const res = await fetch('/api/admin/candidatures/accepter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: c.id }),
    })
    const body = await res.json().catch(() => ({})) as { message?: string; error?: string }
    setBusy(null)
    if (!res.ok) { setError(body.error ?? 'L’acceptation a échoué.'); return }
    patch(c.id, { status: 'acceptee', processed_at: new Date().toISOString() })
    setSuccess(body.message ?? 'Candidature acceptée.')
    router.refresh()
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-[var(--foreground)]">Formulaires</h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            {candidatures.length} formulaire{candidatures.length !== 1 ? 's' : ''} reçu{candidatures.length !== 1 ? 's' : ''}
            {pending(candidatures) > 0 && ` · ${pending(candidatures)} à traiter`}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-2 gap-1 bg-white border border-[var(--border)] rounded-2xl p-1 w-fit mb-8">
        {([
          { key: 'animateur', label: `Devenir animateur (${animateurs.length})`, icon: UserCheck },
          { key: 'entreprise', label: `Entreprises partenaires (${entreprises.length})`, icon: Building2 },
        ] as const).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              tab === key
                ? 'bg-[var(--primary)] text-white shadow-sm'
                : 'text-[var(--muted)] hover:text-[var(--foreground)]'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      {/* Liste groupée par date */}
      {list.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[var(--primary-light)] flex items-center justify-center mb-4">
            {tab === 'animateur'
              ? <UserCheck className="w-7 h-7 text-[var(--primary)]" />
              : <Building2 className="w-7 h-7 text-[var(--primary)]" />}
          </div>
          <p className="font-semibold text-[var(--foreground)]">Aucun formulaire</p>
          <p className="text-sm text-[var(--muted)] mt-1">Les candidatures apparaîtront ici.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {Object.entries(grouped).map(([date, items]) => (
            <div key={date}>
              <p className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wider mb-3 capitalize">{date}</p>
              <Card className="divide-y divide-[var(--border)] overflow-hidden">
                {items.map(c => {
                  const badge = STATUS_BADGE[statusOf(c)]
                  return (
                    <button
                      key={c.id}
                      onClick={() => open(c)}
                      className="w-full flex items-center gap-4 p-4 hover:bg-[var(--background)] transition-colors text-left"
                    >
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0 ${
                        c.type === 'animateur' ? 'bg-purple-50' : 'bg-orange-50'
                      }`}>
                        <span className={`text-base font-bold ${c.type === 'animateur' ? 'text-purple-500' : 'text-orange-500'}`}>
                          {c.nom.charAt(0).toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-[var(--foreground)] truncate">{c.nom}</p>
                        <p className="text-xs text-[var(--muted)] truncate">{c.email}</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${badge.className}`}>{badge.label}</span>
                        <span className="text-xs text-[var(--muted)] hidden sm:inline">
                          {format(parseISO(c.created_at), 'HH:mm')}
                        </span>
                        <ChevronRight className="w-4 h-4 text-[var(--muted)]" />
                      </div>
                    </button>
                  )
                })}
              </Card>
            </div>
          ))}
        </div>
      )}

      {/* Modale détail */}
      {selected && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center backdrop-blur-sm bg-black/30 p-4"
          onClick={close}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${selected.type === 'animateur' ? 'bg-purple-50' : 'bg-orange-50'}`}>
                  {selected.type === 'animateur'
                    ? <UserCheck className="w-4 h-4 text-purple-500" />
                    : <Building2 className="w-4 h-4 text-orange-500" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-[var(--foreground)] truncate">{selected.nom}</p>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0 ${STATUS_BADGE[statusOf(selected)].className}`}>
                      {STATUS_BADGE[statusOf(selected)].label}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--muted)] capitalize">
                    {format(parseISO(selected.created_at), "d MMMM yyyy à HH:mm", { locale: fr })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                {!editing && statusOf(selected) !== 'acceptee' && (
                  <button
                    onClick={() => startEdit(selected)}
                    title="Modifier"
                    aria-label="Modifier la candidature"
                    className="p-1.5 rounded-lg hover:bg-[var(--primary-light)] text-[var(--muted)] hover:text-[var(--primary)] transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                )}
                <button onClick={close} className="p-1.5 rounded-lg hover:bg-[var(--border)] text-[var(--muted)] transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
              {editing ? (
                <>
                  <Field label={selected.type === 'entreprise' ? 'Nom de l’entreprise' : 'Nom'}>
                    <input className={inputClass} value={form.nom} onChange={e => setForm(f => ({ ...f, nom: e.target.value }))} />
                  </Field>
                  <Field label="Email">
                    <input type="email" className={inputClass} value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
                  </Field>
                  {FIELDS[selected.type].map(({ key, label, multiline }) => (
                    <Field key={key} label={label}>
                      {multiline ? (
                        <textarea
                          rows={4}
                          className={inputClass + ' resize-none'}
                          value={form.data[key] ?? ''}
                          onChange={e => setForm(f => ({ ...f, data: { ...f.data, [key]: e.target.value } }))}
                        />
                      ) : (
                        <input
                          className={inputClass}
                          value={form.data[key] ?? ''}
                          onChange={e => setForm(f => ({ ...f, data: { ...f.data, [key]: e.target.value } }))}
                        />
                      )}
                    </Field>
                  ))}
                </>
              ) : (
                <CandidatureDetails c={selected} />
              )}
            </div>

            {/* Actions */}
            <div className="px-5 py-4 border-t border-[var(--border)] flex flex-col gap-3">
              {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
              {success && <p className="text-sm text-green-700 bg-green-50 rounded-xl px-3 py-2">{success}</p>}

              {editing ? (
                <div className="flex gap-2">
                  <button
                    onClick={() => setEditing(false)}
                    disabled={!!busy}
                    className="flex-1 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium text-[var(--muted)] hover:bg-[var(--background)] transition-colors disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={() => handleSave(selected)}
                    disabled={!!busy}
                    className="flex-1 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {busy === 'save' ? <Spinner /> : <><Save className="w-4 h-4" /> Enregistrer</>}
                  </button>
                </div>
              ) : statusOf(selected) === 'acceptee' ? (
                <p className="text-sm text-[var(--muted)]">
                  {selected.type === 'animateur'
                    ? 'Acceptée : le compte animateur est créé (voir Utilisateurs).'
                    : 'Acceptée : l’entreprise est enregistrée (voir Entreprises).'}
                </p>
              ) : (
                <div className="flex gap-2">
                  {statusOf(selected) === 'refusee' ? (
                    <button
                      onClick={() => handleStatus(selected, 'nouvelle')}
                      disabled={!!busy}
                      className="flex-1 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium text-[var(--muted)] hover:bg-[var(--background)] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {busy === 'reopen' ? <Spinner dark /> : <><RotateCcw className="w-4 h-4" /> Remettre en attente</>}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleStatus(selected, 'refusee')}
                      disabled={!!busy}
                      className="flex-1 py-2.5 rounded-xl border border-red-200 text-sm font-medium text-red-500 hover:bg-red-50 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {busy === 'refuse' ? <Spinner dark /> : <><Ban className="w-4 h-4" /> Refuser</>}
                    </button>
                  )}
                  <button
                    onClick={() => handleAccept(selected)}
                    disabled={!!busy}
                    className="flex-[1.4] py-2.5 rounded-xl bg-green-500 text-white text-sm font-semibold hover:bg-green-600 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {busy === 'accept' ? <Spinner /> : (
                      <><Check className="w-4 h-4" /> {selected.type === 'animateur' ? 'Accepter comme animateur' : 'Accepter l’entreprise'}</>
                    )}
                  </button>
                </div>
              )}
              {!editing && statusOf(selected) !== 'acceptee' && (
                <p className="text-[11px] text-[var(--muted)] leading-snug">
                  {selected.type === 'animateur'
                    ? 'Accepter envoie une invitation par email pour créer le compte animateur (ou passe animateur un compte existant avec cet email).'
                    : 'Accepter ajoute l’entreprise à la liste des entreprises partenaires.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function CandidatureDetails({ c }: { c: Candidature }) {
  const d = c.data ?? {}
  return (
    <>
      <InfoLine icon={Mail} label="Email" value={c.email} href={`mailto:${c.email}`} />
      {d.telephone && <InfoLine icon={Phone} label="Téléphone" value={d.telephone} href={`tel:${d.telephone}`} />}
      {d.specialite && <InfoLine icon={UserCheck} label="Spécialité" value={d.specialite} />}
      {d.adresse && <InfoLine icon={MapPin} label="Adresse" value={d.adresse} />}
      {d.site_web && (
        <InfoLine
          icon={Globe}
          label="Site web"
          value={d.site_web}
          href={/^https?:\/\//i.test(d.site_web) ? d.site_web : `https://${d.site_web}`}
        />
      )}
      {d.motivation && <LongText label="Motivation" value={d.motivation} />}
      {d.description && <LongText label="Description" value={d.description} />}
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-[var(--muted)]">{label}</span>
      {children}
    </label>
  )
}

function LongText({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1.5 mt-1">
      <div className="flex items-center gap-2"><FileText className="w-3.5 h-3.5 text-[var(--muted)]" /><span className="text-xs font-medium text-[var(--muted)]">{label}</span></div>
      <p className="text-sm text-[var(--foreground)] leading-relaxed bg-[var(--background)] rounded-xl px-3 py-2.5 whitespace-pre-line">{value}</p>
    </div>
  )
}

function Spinner({ dark = false }: { dark?: boolean }) {
  return <span className={`w-4 h-4 border-2 ${dark ? 'border-current' : 'border-white'} border-t-transparent rounded-full animate-spin`} />
}

function InfoLine({ icon: Icon, label, value, href }: { icon: React.ElementType; label: string; value: string; href?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="w-7 h-7 rounded-lg bg-[var(--background)] border border-[var(--border)] flex items-center justify-center flex-shrink-0">
        <Icon className="w-3.5 h-3.5 text-[var(--muted)]" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-[var(--muted)]">{label}</p>
        {href ? (
          <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="text-sm text-[var(--primary)] hover:underline truncate block">{value}</a>
        ) : (
          <p className="text-sm text-[var(--foreground)] truncate">{value}</p>
        )}
      </div>
    </div>
  )
}
