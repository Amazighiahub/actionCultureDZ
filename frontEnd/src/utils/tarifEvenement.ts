/**
 * Tarif d'un événement : gratuit, payant (un prix par personne) ou selon le profil du participant
 * (un prix par profil pour tout l'événement, part réduite pour une présence partielle).
 * Même calcul que le serveur (backend/services/evenement/tarification.js) : ici pour l'afficher,
 * le serveur reste seul à enregistrer le montant d'une inscription.
 */
import { listerChamps, type ConfigInscription, type LibelleMultilingue } from '@/utils/formulaireInscription';

/** Nombre de personnes d'une inscription : même limite que le serveur (services/evenement/formulaireInscription.js) */
export const NOMBRE_PERSONNES_MAX = 50;

export type ModeTarif = 'gratuit' | 'payant' | 'profil';

export interface ProfilTarif {
  valeur: string;
  label?: LibelleMultilingue;
  prix: number | string;
  /** Prix pour une personne qui réside à l'étranger, en euros (fixé par l'organisateur) */
  prix_eur?: number | string | null;
}

export interface Tarification {
  mode: ModeTarif;
  /** Mode payant : prix pour l'étranger, en euros */
  prix_eur?: number | string | null;
  profils?: ProfilTarif[];
  partiel_pourcent?: number;
}

export type Devise = 'DZD' | 'EUR';

/** Question « Vous résidez » posée par le serveur quand un prix en euros existe */
export const RESIDENCE = { cle: 'residence', algerie: 'algerie', etranger: 'etranger' };

/** Profils proposés quand le formulaire du type d'événement ne demande pas le profil */
export const PROFILS_DEFAUT: ProfilTarif[] = [
  { valeur: 'Étudiant', label: { fr: 'Étudiant', ar: 'طالب', en: 'Student' }, prix: '' },
  { valeur: 'Professionnel', label: { fr: 'Professionnel', ar: 'مهني', en: 'Professional' }, prix: '' },
  { valeur: 'Retraité', label: { fr: 'Retraité', ar: 'متقاعد', en: 'Retired' }, prix: '' },
  { valeur: 'Bénévole', label: { fr: 'Bénévole', ar: 'متطوع', en: 'Volunteer' }, prix: '' },
];

/** Question « présence » d'un formulaire (chantier-école) : une présence « Partielle » paie une part du prix */
export const PRESENCE_PARTIELLE = { cle: 'presence', valeur: 'Partielle' };

/**
 * Profil « Autre » : il paie au moins le prix professionnel (« Artisan ou professionnel » du
 * chantier-école, « Professionnel » sinon). Vide, ou plus bas, c'est ce prix ; sans profil
 * professionnel, un prix vide reste à convenir avec l'organisateur.
 */
export const PROFIL_AUTRE = 'Autre';
export const PROFILS_PROFESSIONNELS = ['Artisan ou professionnel', 'Professionnel'];

const sansPrix = (prix: unknown) => prix === '' || prix === null || prix === undefined;

/** Prix de référence de « Autre » : celui du profil professionnel, s'il a un prix */
export function prixProfessionnel(profils: ProfilTarif[] | undefined): number | null {
  const reference = (profils || []).find(p => PROFILS_PROFESSIONNELS.includes(p.valeur) && !sansPrix(p.prix));
  return reference ? Number(reference.prix) : null;
}

/** Prix réellement payé pour un profil (null : à convenir) */
export function prixDuProfil(profils: ProfilTarif[] | undefined, profil: ProfilTarif | undefined): number | null {
  if (!profil) return null;
  const prix = sansPrix(profil.prix) ? null : Number(profil.prix);
  if (profil.valeur !== PROFIL_AUTRE) return prix;
  const reference = prixProfessionnel(profils);
  return reference === null ? prix : Math.max(prix ?? 0, reference);
}

const lireJson = (v: unknown): unknown => {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return undefined; }
};

interface EvenementTarife { tarif?: number | string | null; tarification?: unknown }

/** Tarification d'un événement, y compris des anciens (sans tarification : lue depuis tarif) */
export function tarificationDe(evenement: EvenementTarife | null | undefined): Tarification {
  const t = lireJson(evenement?.tarification) as Tarification | undefined;
  if (t && ['gratuit', 'payant', 'profil'].includes(t.mode)) return t;
  return Number(evenement?.tarif) > 0 ? { mode: 'payant' } : { mode: 'gratuit' };
}

/** Options de la question « Vous êtes » (clé profil) du formulaire du type, s'il la pose */
export function optionsProfilDuFormulaire(config: ConfigInscription | null | undefined): ProfilTarif[] | null {
  const champ = listerChamps(config).find(c => c.cle === 'profil' && Array.isArray(c.options) && c.options.length);
  return champ ? champ.options!.map(o => ({ valeur: o.valeur, label: o.label, prix: '' })) : null;
}

/** Le formulaire du type demande-t-il une présence « Partielle » ? */
export function aPresencePartielle(config: ConfigInscription | null | undefined): boolean {
  return listerChamps(config).some(c => c.cle === PRESENCE_PARTIELLE.cle && (c.options || []).some(o => o.valeur === PRESENCE_PARTIELLE.valeur));
}

/** Prix en euros réellement payé pour un profil (« Autre » : au moins celui du profil professionnel) */
export function prixEurDuProfil(profils: ProfilTarif[] | undefined, profil: ProfilTarif | undefined): number | null {
  if (!profil) return null;
  const prix = sansPrix(profil.prix_eur) ? null : Number(profil.prix_eur);
  if (profil.valeur !== PROFIL_AUTRE) return prix;
  const reference = (profils || []).find(p => PROFILS_PROFESSIONNELS.includes(p.valeur) && !sansPrix(p.prix_eur));
  return reference ? Math.max(prix ?? 0, Number(reference.prix_eur)) : prix;
}

/** L'organisateur a-t-il fixé au moins un prix pour l'étranger ? */
export function aPrixEtranger(t: Tarification): boolean {
  if (t.mode === 'payant') return !sansPrix(t.prix_eur);
  if (t.mode === 'profil') return (t.profils || []).some(p => !sansPrix(p.prix_eur));
  return false;
}

/** Plus petit prix pour l'étranger (€) : celui du prix unique, ou le plus bas des profils ; null s'il n'y en a pas */
export function prixEtrangerMin(t: Tarification): number | null {
  if (t.mode === 'payant') return sansPrix(t.prix_eur) ? null : Number(t.prix_eur);
  if (t.mode !== 'profil') return null;
  const connus = (t.profils || []).map(p => prixEurDuProfil(t.profils, p)).filter((x): x is number => x !== null);
  return connus.length ? Math.min(...connus) : null;
}

/** Le profil choisi n'a pas de prix (« Autre ») : à convenir avec l'organisateur */
export function prixAConvenir(evenement: EvenementTarife, reponses: Record<string, unknown> = {}): boolean {
  const t = tarificationDe(evenement);
  const profil = t.mode === 'profil' ? (t.profils || []).find(p => p.valeur === reponses.profil) : undefined;
  return !!profil && prixDuProfil(t.profils, profil) === null;
}

/**
 * Montant et devise : en euros quand la personne réside à l'étranger et qu'un prix pour l'étranger
 * existe (même règle que le serveur, qui seul enregistre le montant).
 */
export function montantEtDevise(
  evenement: EvenementTarife,
  reponses: Record<string, unknown> = {},
  nombrePersonnes = 1
): { montant: number | null; devise: Devise } {
  const t = tarificationDe(evenement);
  const dzd = { montant: montantInscription(evenement, reponses, nombrePersonnes), devise: 'DZD' as Devise };
  if (reponses[RESIDENCE.cle] !== RESIDENCE.etranger || !aPrixEtranger(t)) return dzd;
  const personnes = nombrePersonnes > 1 ? nombrePersonnes : 1;
  let prix: number | null = null;
  if (t.mode === 'payant') prix = sansPrix(t.prix_eur) ? null : Number(t.prix_eur);
  if (t.mode === 'profil') {
    const profil = (t.profils || []).find(p => p.valeur === reponses.profil);
    if (!profil) return dzd;
    // Profil gratuit (0 DA) : gratuit pour tout le monde (même règle que le serveur)
    if (prixDuProfil(t.profils, profil) === 0) return { montant: 0, devise: 'DZD' };
    prix = prixEurDuProfil(t.profils, profil);
    if (prix !== null && t.partiel_pourcent && reponses[PRESENCE_PARTIELLE.cle] === PRESENCE_PARTIELLE.valeur) prix = prix * t.partiel_pourcent / 100;
  }
  if (prix === null) return { montant: null, devise: 'EUR' };
  return { montant: Math.round(prix * personnes * 100) / 100, devise: 'EUR' };
}

/** Montant à payer (DA) ; null quand il dépend d'un profil pas encore choisi ; 0 = gratuit */
export function montantInscription(
  evenement: EvenementTarife,
  reponses: Record<string, unknown> = {},
  nombrePersonnes = 1
): number | null {
  const t = tarificationDe(evenement);
  const personnes = nombrePersonnes > 1 ? nombrePersonnes : 1;
  if (t.mode === 'gratuit') return 0;
  if (t.mode === 'payant') return Math.round(Number(evenement.tarif) * personnes * 100) / 100;
  const profil = (t.profils || []).find(p => p.valeur === reponses.profil);
  let prix = prixDuProfil(t.profils, profil);
  if (prix === null) return null;
  if (t.partiel_pourcent && reponses[PRESENCE_PARTIELLE.cle] === PRESENCE_PARTIELLE.valeur) prix = prix * t.partiel_pourcent / 100;
  return Math.round(prix * personnes * 100) / 100;
}
