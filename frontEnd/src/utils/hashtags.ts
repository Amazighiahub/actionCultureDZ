/**
 * Hashtags du texte d'une publication Instagram / Facebook (demande de la responsable, 2026-12-15) :
 * tirés du contenu partagé (type, catégories, auteur, lieu, wilaya, langue), en plus de #TalaDZ.
 *
 * Un hashtag ne garde que les lettres (accents et arabe compris) et les chiffres : « Aït Smaïl » →
 * #AïtSmaïl, « Chantier-école » → #ChantierÉcole, « l'Ahellil » → #lAhellil n'arrive pas (apostrophe
 * coupée : #Ahellil). Les doublons (même mot, majuscules ou non) sont retirés.
 */

/** Toujours présents, en premier */
export const HASHTAGS_DE_BASE = ['TalaDZ', 'CultureAlgérienne'];
/** Au-delà, la publication ressemble à une liste de mots-clés (Instagram en accepte 30) */
export const HASHTAGS_MAX = 10;

const LONGUEUR_MAX = 30;
// Articles français courts collés au mot suivant par une apostrophe (« l'Ahellil », « d'Aït ») : retirés
const ELISION = /^(?:l|d|j|m|n|s|t|c|qu)['’]/i;

/** Un texte → un hashtag (sans « # »), ou null s'il est vide, trop court ou trop long */
export function hashtag(texte?: string | null): string | null {
  if (!texte) return null;
  const mots = String(texte)
    .replace(/^#+/, '')
    .split(/[\s\-_/.,;:!?()«»"“”]+/u)
    .map((m) => m.replace(ELISION, '').replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  if (!mots.length) return null;
  // Chaque mot commence par une majuscule (lisible, et mieux lu par les lecteurs d'écran)
  const joint = mots.map((m, i) => (i === 0 && mots.length === 1 ? m : m.charAt(0).toLocaleUpperCase('fr') + m.slice(1))).join('');
  if (joint.length < 2 || joint.length > LONGUEUR_MAX || /^\p{N}+$/u.test(joint)) return null;
  return joint;
}

/** Ligne de hashtags : base + mots du contenu, sans doublon, au plus HASHTAGS_MAX */
export function ligneHashtags(mots: Array<string | null | undefined> = []): string {
  const vus = new Set<string>();
  const res: string[] = [];
  for (const mot of [...HASHTAGS_DE_BASE, ...mots]) {
    const h = hashtag(mot);
    if (!h) continue;
    const cle = h.toLocaleLowerCase('fr');
    if (vus.has(cle)) continue;
    vus.add(cle);
    res.push(`#${h}`);
    if (res.length >= HASHTAGS_MAX) break;
  }
  return res.join(' ');
}
