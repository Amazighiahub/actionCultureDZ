/**
 * Fiche de lieu « vide » (décision de la responsable, 2026-12-01) : cachée à Google (noindex) et absente
 * du plan du site, tant qu'elle n'a ni texte, ni photo. Elle reste visible sur le site, et redevient
 * visible pour Google dès qu'on y ajoute un texte ou une photo.
 *
 * Texte : un des champs ci-dessous non vide (dans une langue au moins), ou un paragraphe d'article
 * visible (« Écrire un article »). Photo : une image (lieu_medias, type image).
 *
 * Une seule définition, en SQL, pour la page lue par les robots (ogRoutes) et le plan du site
 * (sitemapRoutes). Le site (PatrimoineDetail.tsx, ficheLieuRemplie) applique la même règle.
 */
// Sans « referencesHistoriques » : ce sont des sources, pas une présentation du lieu (les ~1 000 fiches
// importées n'y ont que « Position et nom : © contributeurs OpenStreetMap… »)
const CHAMPS_TEXTE = ['description', 'histoire', 'architecture', 'traditions',
  'gastronomie', 'artisanat_local', 'personnalites'];

/**
 * Condition SQL « la fiche a du contenu », pour un lieu désigné par `alias.id_lieu`.
 * JSON_SEARCH(…, '_%') : au moins une valeur texte d'un caractère ou plus (texte simple ou par langue).
 */
function sqlFicheRemplie(alias = 'l') {
  const champs = CHAMPS_TEXTE.map((c) => `JSON_SEARCH(d.\`${c}\`, 'one', '_%') IS NOT NULL`).join(' OR ');
  return `(EXISTS (SELECT 1 FROM lieu_medias m WHERE m.id_lieu = ${alias}.id_lieu AND m.type = 'image')
    OR EXISTS (SELECT 1 FROM detail_lieux d WHERE d.id_lieu = ${alias}.id_lieu AND (${champs}))
    OR EXISTS (SELECT 1 FROM article_block b WHERE b.article_type = 'patrimoine' AND b.id_article = ${alias}.id_lieu AND b.visible = 1))`;
}

/** true si la fiche du lieu a du contenu ; true aussi en cas d'erreur (dans le doute, on ne cache rien) */
async function ficheLieuRemplie(sequelize, idLieu) {
  try {
    const [ligne] = await sequelize.query(`SELECT ${sqlFicheRemplie('l')} AS remplie FROM lieu l WHERE l.id_lieu = :id`, {
      replacements: { id: Number(idLieu) }, type: sequelize.QueryTypes.SELECT,
    });
    return !ligne || Number(ligne.remplie) === 1;
  } catch {
    return true;
  }
}

module.exports = { CHAMPS_TEXTE, sqlFicheRemplie, ficheLieuRemplie };
