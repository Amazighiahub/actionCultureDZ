/**
 * getLocalizedText - Utilitaire pour extraire le texte localisé d'un objet multilingue
 * Remplace les duplications dans les 6 onglets admin
 */
/**
 * Ordre de lecture d'un texte multilingue : la langue demandée, l'autre écriture du tamazight
 * (latin ↔ tifinagh), puis le français, l'arabe, l'anglais et le tamazight. Un texte écrit dans
 * une seule langue, même en tamazight, s'affiche donc toujours.
 */
export const ordreLangues = (lang: string): string[] => {
  const autreTamazight = lang === 'tz-ltn' ? 'tz-tfng' : lang === 'tz-tfng' ? 'tz-ltn' : null;
  return [lang, ...(autreTamazight ? [autreTamazight] : []), 'fr', 'ar', 'en', 'tz-ltn', 'tz-tfng'];
};

/**
 * Texte dans la langue demandée (ou de repli) ET la langue réellement trouvée : un titre arabe
 * affiché sur une page française doit être annoncé en arabe (lang="ar") aux lecteurs d'écran
 * (WCAG 3.1.2). `langue` : null pour un texte simple ou une clé inconnue (langue non sûre).
 */
export const texteLocaliseAvecLangue = (
  value: unknown, lang: string = 'fr', fallback: string = ''
): { texte: string; langue: string | null } => {
  if (!value) return { texte: fallback, langue: null };
  if (typeof value === 'string') return { texte: value, langue: null };
  if (typeof value === 'object' && value !== null) {
    const obj = value as Record<string, unknown>;
    for (const l of ordreLangues(lang)) {
      if (typeof obj[l] === 'string' && (obj[l] as string).trim()) return { texte: obj[l] as string, langue: l };
    }
    const autre = Object.entries(obj).find(([, v]) => typeof v === 'string' && v.trim());
    return autre ? { texte: String(autre[1]), langue: null } : { texte: fallback, langue: null };
  }
  return { texte: String(value), langue: null };
};

export const getLocalizedText = (value: unknown, lang: string = 'fr', fallback: string = ''): string =>
  texteLocaliseAvecLangue(value, lang, fallback).texte;

/** Le texte est-il rempli dans au moins une langue (le tamazight compte comme les autres) ? */
export const aDuTexte = (value: unknown): boolean => {
  if (!value) return false;
  if (typeof value === 'string') return !!value.trim();
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).some(v => typeof v === 'string' && !!v.trim());
  return false;
};

/**
 * Initiales d'un avatar (« AB ») depuis un prénom et un nom, texte simple ou multilingue (2026-11-16 :
 * `prenom?.[0]` sur un nom { fr, ar } ne donnait rien). Array.from : une lettre arabe ou un emoji entier.
 */
export const initiales = (prenom: unknown, nom: unknown, lang: string = 'fr'): string =>
  [prenom, nom].map((v) => Array.from(getLocalizedText(v, lang).trim())[0] || '').join('').toUpperCase();

/**
 * Texte d'une recherche : toutes les langues d'un texte multilingue, en minuscules (2026-11-16 : un nom
 * { fr, ar } devenait « [object Object] » et la recherche ne le trouvait jamais).
 */
export const texteRecherchable = (...valeurs: unknown[]): string =>
  valeurs.map((v) => (v && typeof v === 'object' ? Object.values(v as Record<string, unknown>).filter((x) => typeof x === 'string').join(' ') : String(v ?? '')))
    .join(' ').toLowerCase();

export default getLocalizedText;
