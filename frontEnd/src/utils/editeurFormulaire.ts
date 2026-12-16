/**
 * Formulaire d'inscription propre à un événement, fait par l'organisateur (2026-12-16).
 * Le serveur (backend/services/evenement/formulaireEvenement.js) réécrit tout et reste seul juge ;
 * ici : création des questions, et les erreurs montrées avant l'envoi (une question sans intitulé
 * serait sinon retirée sans le dire).
 */
import type { ChampFormulaire, ConfigInscription, LibelleMultilingue, OptionChamp, TypeChamp } from '@/utils/formulaireInscription';

export type Libelle = Record<string, string>;
export interface ChampEdition extends Omit<ChampFormulaire, 'label' | 'options' | 'placeholder'> {
  label: Libelle;
  options?: { valeur: string; label: Libelle }[];
  placeholder?: Libelle;
}
export interface SectionEdition { titre?: Libelle; champs: ChampEdition[] }
export interface FormulaireEdition { version?: number; remplace_formulaire_base?: boolean; sections: SectionEdition[] }

/** Langues saisies dans l'éditeur (les autres langues du site retombent sur le français) */
export const LANGUES_FORMULAIRE = ['fr', 'ar', 'en'] as const;

/** Questions du prix : reprises du type d'événement, non modifiables (même liste que le serveur) */
export const CLES_DU_TARIF = ['profil', 'presence'];
/** Posées par le site lui-même : jamais dans le formulaire propre */
const CLES_DU_SITE = ['residence', 'nombre_personnes', 'commentaire'];

export const LIMITES_FORMULAIRE = { sections: 10, champs: 40, options: 30, libelle: 300, titre: 150 };

export const TYPES_QUESTION: TypeChamp[] = ['texte', 'texte_long', 'choix', 'choix_multiple', 'nombre', 'tel', 'email', 'accord'];
export const aChoix = (type: TypeChamp) => type === 'choix' || type === 'choix_multiple';

export const estVerrouille = (champ: { cle: string }) => CLES_DU_TARIF.includes(champ.cle);

let compteur = 0;
/** Clé d'une nouvelle question : stable (les réponses y sont rangées), au format accepté par le serveur */
export function nouvelleCle(existantes: string[] = []): string {
  let cle: string;
  do {
    compteur += 1;
    cle = `q_${Date.now().toString(36)}${compteur.toString(36)}`;
  } while (existantes.includes(cle));
  return cle;
}

const libelleVide = (): Libelle => ({ fr: '', ar: '', en: '' });

/** Libellé reçu (chaîne déjà traduite ou objet multilingue) → objet modifiable */
export function versLibelle(label: LibelleMultilingue | undefined | null): Libelle {
  if (!label) return libelleVide();
  if (typeof label === 'string') return { ...libelleVide(), fr: label };
  return { ...libelleVide(), ...label };
}

/** Premier texte renseigné (français, puis arabe, puis anglais) */
export const premierTexte = (label: Libelle | undefined): string =>
  (label ? (label.fr || label.ar || label.en || Object.values(label).find(Boolean) || '') : '').trim();

export function nouvelleQuestion(type: TypeChamp, existantes: string[] = []): ChampEdition {
  const champ: ChampEdition = { cle: nouvelleCle(existantes), type, label: libelleVide() };
  if (aChoix(type)) champ.options = [{ valeur: '', label: libelleVide() }, { valeur: '', label: libelleVide() }];
  return champ;
}

/** Formulaire de départ sans modèle : une question téléphone (le formulaire de base reste posé à côté) */
export function formulaireDeBase(): FormulaireEdition {
  return {
    version: 1,
    remplace_formulaire_base: false,
    sections: [{
      titre: { fr: 'Vos informations', ar: 'معلوماتكم', en: 'Your details' },
      champs: [{ cle: 'tel', type: 'tel', prerempli: 'telephone', label: { fr: 'Téléphone / WhatsApp', ar: 'الهاتف / واتساب', en: 'Phone / WhatsApp' } }],
    }],
  };
}

/** Copie modifiable d'un formulaire (modèle du type ou formulaire déjà enregistré) */
export function versEdition(config: ConfigInscription | null | undefined): FormulaireEdition | null {
  if (!config || !Array.isArray(config.sections)) return null;
  const sections = config.sections
    .map((s): SectionEdition => ({
      ...(s.titre ? { titre: versLibelle(s.titre) } : {}),
      champs: (s.champs || [])
        .filter(c => !CLES_DU_SITE.includes(c.cle))
        .map((c): ChampEdition => {
          const { options, placeholder, label, ...reste } = c;
          return {
            ...reste,
            label: versLibelle(label),
            ...(options ? { options: options.map((o: OptionChamp) => ({ valeur: o.valeur, label: versLibelle(o.label) })) } : {}),
            ...(placeholder ? { placeholder: versLibelle(placeholder) } : {}),
          };
        }),
    }))
    .filter(s => s.champs.length);
  if (!sections.length) return null;
  return { version: 1, remplace_formulaire_base: config.remplace_formulaire_base === true, sections };
}

const sansVide = (label: Libelle | undefined): Libelle | undefined => {
  if (!label) return undefined;
  const propre = Object.fromEntries(Object.entries(label).map(([k, v]) => [k, (v || '').trim()]).filter(([, v]) => v));
  return Object.keys(propre).length ? propre : undefined;
};

/**
 * Formulaire à envoyer : textes nettoyés, options sans intitulé retirées ; la valeur d'un choix est son
 * texte (comme les formulaires des types : le tableau des participants montre ce texte).
 * Les questions du prix partent telles quelles (le serveur les reprend du type).
 */
export function preparerEnvoi(formulaire: FormulaireEdition): ConfigInscription {
  return {
    version: 1,
    remplace_formulaire_base: formulaire.remplace_formulaire_base === true,
    sections: formulaire.sections.map(s => ({
      ...(sansVide(s.titre) ? { titre: sansVide(s.titre) } : {}),
      champs: s.champs.map((c): ChampFormulaire => {
        if (estVerrouille(c)) return c as unknown as ChampFormulaire;
        const champ: ChampFormulaire = { cle: c.cle, type: c.type, label: sansVide(c.label) || '' };
        if (c.requis) champ.requis = true;
        if (c.condition) champ.condition = c.condition;
        if (c.prerempli && c.type === 'tel') champ.prerempli = c.prerempli;
        const aide = sansVide(c.placeholder);
        if (aide) champ.placeholder = aide;
        if (c.type === 'nombre') {
          if (c.min !== undefined && c.min !== null && !Number.isNaN(c.min)) champ.min = c.min;
          if (c.max !== undefined && c.max !== null && !Number.isNaN(c.max)) champ.max = c.max;
        }
        if (aChoix(c.type)) {
          champ.options = (c.options || [])
            .map(o => ({ label: sansVide(o.label), valeur: premierTexte(o.label).slice(0, 80) }))
            .filter((o): o is OptionChamp & { label: Libelle } => !!o.label && !!o.valeur);
        }
        return champ;
      }),
    })),
  };
}

export type ErreurFormulaire =
  | { code: 'aucuneQuestion' }
  | { code: 'tropDeQuestions' }
  | { code: 'sansIntitule'; question: number }
  | { code: 'sansChoix'; question: number }
  | { code: 'minMax'; question: number };

/** Erreurs à corriger avant l'envoi (question numérotée à partir de 1, dans l'ordre du formulaire) */
export function erreursFormulaire(formulaire: FormulaireEdition | null): ErreurFormulaire[] {
  if (!formulaire) return [];
  const champs = formulaire.sections.flatMap(s => s.champs);
  const erreurs: ErreurFormulaire[] = [];
  if (!champs.length) erreurs.push({ code: 'aucuneQuestion' });
  if (champs.length > LIMITES_FORMULAIRE.champs) erreurs.push({ code: 'tropDeQuestions' });
  champs.forEach((c, i) => {
    if (estVerrouille(c)) return;
    const question = i + 1;
    if (!premierTexte(c.label)) erreurs.push({ code: 'sansIntitule', question });
    if (aChoix(c.type) && !(c.options || []).some(o => premierTexte(o.label))) erreurs.push({ code: 'sansChoix', question });
    if (c.type === 'nombre' && c.min !== undefined && c.max !== undefined && c.min > c.max) erreurs.push({ code: 'minMax', question });
  });
  return erreurs;
}

/** Déplace un élément d'une liste (sans la modifier) */
export function deplacer<T>(liste: T[], de: number, vers: number): T[] {
  if (vers < 0 || vers >= liste.length || de === vers) return liste;
  const copie = [...liste];
  const [element] = copie.splice(de, 1);
  copie.splice(vers, 0, element);
  return copie;
}
