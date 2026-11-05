-- ============================================================
-- Traitement des candidatures (onglet Formulaires du super admin)
--
-- - Statut : nouvelle / acceptée / refusée, avec date, auteur et
--   résultat (compte animateur ou entreprise créé).
-- - Les super admins peuvent modifier une candidature (corriger le nom,
--   l'email, les coordonnées) et la refuser. L'acceptation passe par le
--   serveur (création du compte ou de l'entreprise).
-- - Le formulaire public ne peut déposer qu'une candidature « nouvelle ».
-- Les candidatures existantes passent en « nouvelle ».
-- ============================================================

BEGIN;

ALTER TABLE public.candidatures
  ADD COLUMN IF NOT EXISTS status       text NOT NULL DEFAULT 'nouvelle',
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS processed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS result_id    uuid;

COMMENT ON COLUMN public.candidatures.status       IS 'nouvelle, acceptee ou refusee';
COMMENT ON COLUMN public.candidatures.processed_at IS 'Date de l''acceptation ou du refus';
COMMENT ON COLUMN public.candidatures.processed_by IS 'Super admin qui a traité la candidature';
COMMENT ON COLUMN public.candidatures.result_id    IS 'Compte animateur (users.id) ou entreprise (entreprises.id) créé à l''acceptation';

ALTER TABLE public.candidatures
  DROP CONSTRAINT IF EXISTS candidatures_status_check;
ALTER TABLE public.candidatures
  ADD CONSTRAINT candidatures_status_check CHECK (status IN ('nouvelle', 'acceptee', 'refusee'));

-- Dépôt public : uniquement une candidature nouvelle, sans traitement
DROP POLICY IF EXISTS "Anyone can insert candidatures" ON public.candidatures;
CREATE POLICY "Anyone can insert candidatures" ON public.candidatures
  FOR INSERT WITH CHECK (
    status = 'nouvelle'
    AND processed_at IS NULL
    AND processed_by IS NULL
    AND result_id IS NULL
  );

-- Modification : super admins uniquement
DROP POLICY IF EXISTS "Super admins can update candidatures" ON public.candidatures;
CREATE POLICY "Super admins can update candidatures" ON public.candidatures
  FOR UPDATE USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- Une candidature acceptée ne peut être modifiée que par le serveur
-- (son compte ou son entreprise existe déjà)
CREATE OR REPLACE FUNCTION public.protect_candidature()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'acceptee' THEN
    RAISE EXCEPTION 'Cette candidature a déjà été acceptée' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'acceptee' THEN
    RAISE EXCEPTION 'L''acceptation est faite par le serveur' USING ERRCODE = '42501';
  END IF;
  IF NEW.result_id IS DISTINCT FROM OLD.result_id THEN
    RAISE EXCEPTION 'Champ réservé au serveur' USING ERRCODE = '42501';
  END IF;

  NEW.type := OLD.type;
  NEW.created_at := OLD.created_at;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.processed_at := CASE WHEN NEW.status = 'nouvelle' THEN NULL ELSE now() END;
    NEW.processed_by := CASE WHEN NEW.status = 'nouvelle' THEN NULL ELSE auth.uid() END;
  ELSE
    NEW.processed_at := OLD.processed_at;
    NEW.processed_by := OLD.processed_by;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS protect_candidature ON public.candidatures;
CREATE TRIGGER protect_candidature
  BEFORE UPDATE ON public.candidatures
  FOR EACH ROW EXECUTE FUNCTION public.protect_candidature();

GRANT UPDATE ON public.candidatures TO authenticated;

COMMIT;
