/**
 * Inscription à un événement sans être connecté (2026-12-16) : coordonnées de la personne (son compte
 * Tala DZ est créé avec l'inscription), puis l'accord aux conditions et le contrôle anti-robots.
 * Mêmes règles que le serveur (backend/routes/evenementRoutes.js, /:id/inscription-directe).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RequiredLabel, FieldError } from '@/components/ui/required-label';
import { emailValide } from '@/utils/validationChamps';

export interface Coordonnees {
  prenom: string;
  nom: string;
  email: string;
  telephone: string;
}
export type ChampCoordonnees = keyof Coordonnees | 'accepte';
export type ErreursCoordonnees = Partial<Record<ChampCoordonnees, 'requis' | 'invalide'>>;

export const COORDONNEES_VIDES: Coordonnees = { prenom: '', nom: '', email: '', telephone: '' };
const TEL_RE = /^\+?[\d\s().-]{6,20}$/;

/** Erreurs dans l'ordre du formulaire (la première reçoit le curseur) */
export function erreursCoordonnees(c: Coordonnees, accepte: boolean): ErreursCoordonnees {
  const erreurs: ErreursCoordonnees = {};
  if (c.prenom.trim().length < 2) erreurs.prenom = c.prenom.trim() ? 'invalide' : 'requis';
  if (c.nom.trim().length < 2) erreurs.nom = c.nom.trim() ? 'invalide' : 'requis';
  if (!c.email.trim()) erreurs.email = 'requis';
  else if (!emailValide(c.email.trim())) erreurs.email = 'invalide';
  if (c.telephone.trim() && !TEL_RE.test(c.telephone.trim())) erreurs.telephone = 'invalide';
  if (!accepte) erreurs.accepte = 'requis';
  return erreurs;
}

export const idCoordonnee = (champ: ChampCoordonnees) => `visiteur-${champ}`;

interface Props {
  valeur: Coordonnees;
  onChange: (valeur: Coordonnees) => void;
  erreurs: ErreursCoordonnees;
  /** Adresse de retour après la connexion (page de l'événement) */
  retour: string;
}

/** Prénom, nom, e-mail, téléphone (en haut de la fenêtre d'inscription) */
export const CoordonneesInscription: React.FC<Props> = ({ valeur, onChange, erreurs, retour }) => {
  const { t } = useTranslation();
  const message = (champ: ChampCoordonnees) => {
    const e = erreurs[champ];
    if (!e) return undefined;
    if (e === 'requis') return t('event.registration.form.required', 'Réponse obligatoire');
    if (champ === 'email') return t('event.registration.direct.emailInvalide', 'Adresse e-mail invalide');
    if (champ === 'telephone') return t('event.registration.direct.telInvalide', 'Numéro de téléphone invalide');
    return t('event.registration.direct.deuxLettres', 'Au moins 2 lettres');
  };
  const champ = (cle: keyof Coordonnees, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, requis = true) => {
    const id = idCoordonnee(cle);
    const erreur = message(cle);
    return (
      <div className="space-y-1">
        <RequiredLabel htmlFor={id} required={requis} optional={!requis}>{label}</RequiredLabel>
        <Input
          id={id}
          value={valeur[cle]}
          onChange={(e) => onChange({ ...valeur, [cle]: e.target.value })}
          aria-invalid={!!erreur || undefined}
          aria-describedby={erreur ? `${id}-erreur` : undefined}
          {...props}
        />
        <FieldError id={erreur ? `${id}-erreur` : undefined} error={erreur} />
      </div>
    );
  };

  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">{t('event.registration.direct.vosCoordonnees', 'Vos coordonnées')}</legend>
      <p className="text-sm text-muted-foreground">
        {t('event.registration.direct.intro', 'Pas besoin de compte : votre compte Tala DZ sera créé avec votre inscription.')}{' '}
        <Link to={`/auth?redirect=${encodeURIComponent(retour)}`} className="text-primary underline">
          {t('event.registration.direct.dejaUnCompte', 'Déjà un compte ? Se connecter')}
        </Link>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {champ('prenom', t('event.registration.direct.prenom', 'Prénom'), { autoComplete: 'given-name', maxLength: 100 })}
        {champ('nom', t('event.registration.direct.nom', 'Nom'), { autoComplete: 'family-name', maxLength: 100 })}
        {champ('email', t('event.registration.direct.email', 'Adresse e-mail'), { type: 'email', dir: 'ltr', autoComplete: 'email', inputMode: 'email', maxLength: 254 })}
        {champ('telephone', t('event.registration.direct.telephone', 'Téléphone'), { type: 'tel', dir: 'ltr', autoComplete: 'tel', inputMode: 'tel', maxLength: 20 }, false)}
      </div>
    </fieldset>
  );
};

/** Case « J'accepte les conditions » (en bas de la fenêtre, juste avant l'envoi) */
export const AccordConditions: React.FC<{ accepte: boolean; onChange: (v: boolean) => void; erreur?: boolean }> = ({ accepte, onChange, erreur }) => {
  const { t } = useTranslation();
  const id = idCoordonnee('accepte');
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-3">
        <Checkbox id={id} checked={accepte} onCheckedChange={(c) => onChange(c === true)} className="mt-0.5"
          aria-invalid={erreur || undefined} aria-describedby={erreur ? `${id}-erreur` : undefined} />
        <Label htmlFor={id} className="text-sm font-normal leading-snug cursor-pointer">
          {t('event.registration.direct.conditions', 'J’accepte que mon compte Tala DZ soit créé et j’accepte les')}{' '}
          <Link to="/a-propos#conditions" target="_blank" className="text-primary underline">
            {t('event.registration.direct.conditionsLien', 'conditions d’utilisation')}
          </Link>
          <span className="text-destructive ms-1">*</span>
        </Label>
      </div>
      <FieldError id={erreur ? `${id}-erreur` : undefined}
        error={erreur ? t('event.registration.form.mustAccept', 'Veuillez cocher cette case') : undefined} />
    </div>
  );
};
