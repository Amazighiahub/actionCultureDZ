/**
 * Fiche de lieu « remplie » : un texte (dans une langue au moins), une photo ou un paragraphe d'article.
 * Une fiche vide est cachée à Google (noindex) tant qu'elle est vide (décision de la responsable,
 * 2026-12-01). Même règle que le serveur : backend/utils/ficheLieuVide.js.
 */
// Sans « referencesHistoriques » : des sources (« © contributeurs OpenStreetMap… »), pas une présentation
export const CHAMPS_TEXTE_LIEU = ['description', 'histoire', 'architecture', 'traditions',
  'gastronomie', 'artisanat_local', 'personnalites'] as const;

const aDuTexte = (v: unknown): boolean => {
  if (typeof v === 'string') return v.trim() !== '';
  if (v && typeof v === 'object') return Object.values(v as Record<string, unknown>).some(aDuTexte);
  return false;
};

export function ficheLieuRemplie(site: {
  DetailLieu?: Record<string, unknown> | null;
  medias?: Array<{ type?: string; url?: string }> | null;
} | null | undefined, nbParagraphesArticles = 0): boolean {
  if (!site) return true;
  if ((site.medias || []).some((m) => m.type === 'image' && m.url)) return true;
  if (nbParagraphesArticles > 0) return true;
  return CHAMPS_TEXTE_LIEU.some((c) => aDuTexte(site.DetailLieu?.[c]));
}
