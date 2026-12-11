/**
 * Sites et villages proches d'une position (application mobile, 2026-12-04).
 *
 * Avant (GET /patrimoine/mobile/nearby) : seulement parmi les 500 sites ajoutés le plus récemment,
 * dans le désordre, sans la distance. Ici : tous les sites publiés, cherchés par la base dans un carré
 * autour de la position (rapide), puis triés du plus proche au plus loin, avec la distance en km,
 * la commune, la wilaya et une photo.
 *
 * Villes et villages proches : les communes n'ont pas de coordonnées ; une commune est « proche » quand
 * elle a au moins un site dans le rayon, à la distance de son site le plus proche. Ce sont justement
 * les villages qui ont quelque chose à visiter.
 */
const { texteLisible } = require('../../helpers/i18n');
const AppError = require('../../utils/appError');
const { finSql } = require('../../helpers/finEvenement');
const { EVENEMENT_OUVERT } = require('../../constants/statuts');
// Audit V14 S5 : téléphone et WhatsApp d'un pro suspendu ou banni jamais donnés aux visiteurs
const { sqlProprietaireActif } = require('../../utils/servicesVisibles');

const RAYON_MAX_KM = 200;
const LIMITE_MAX = 50;
/** Sites lus au plus pour grouper les communes (les plus proches d'abord) */
const LECTURE_MAX = 300;
const KM_PAR_DEGRE = 111.32;

/** Nombre lu dans la demande, borné ; `defaut` si vide ; erreur 400 (message `erreur`) si absent ou hors bornes */
function nombre(v, { min, max, defaut, erreur }) {
  if (v === undefined || v === null || v === '') {
    if (defaut === undefined) throw AppError.badRequest(erreur);
    return defaut;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw AppError.badRequest(erreur);
  return n;
}

/** Lit latitude, longitude, rayon (km, 20 par défaut) et limite (20 par défaut) de la demande */
// Position arrondie à 0,001° (≈ 110 m) : sans effet sur les distances données (au dixième de km), et les
// personnes au même endroit partagent la mémoire de 60 s (audit V14, vitesse 2)
const auMillieme = (n) => Math.round(n * 1000) / 1000;

function lireDemande(q = {}) {
  return {
    lat: auMillieme(nombre(q.latitude ?? q.lat, { min: -90, max: 90, erreur: 'Position invalide : latitude de -90 à 90 requise' })),
    lng: auMillieme(nombre(q.longitude ?? q.lng, { min: -180, max: 180, erreur: 'Position invalide : longitude de -180 à 180 requise' })),
    rayonKm: nombre(q.rayon ?? q.radius, { min: 0.1, max: RAYON_MAX_KM, defaut: 20, erreur: 'Rayon invalide : de 0,1 à 200 km' }),
    limite: Math.round(nombre(q.limite ?? q.limit, { min: 1, max: LIMITE_MAX, defaut: 20, erreur: 'Limite invalide : de 1 à 50' })),
  };
}

const arrondi = (n) => Math.round(Number(n) * 10) / 10;

/**
 * @returns {Promise<{ sites: object[], communes: object[] }>}
 */
async function lieuxProches(sequelize, { lat, lng, rayonKm, limite }, lang = 'fr') {
  // Carré autour de la position : la base écarte tout de suite les sites lointains
  const dLat = rayonKm / KM_PAR_DEGRE;
  const dLng = rayonKm / (KM_PAR_DEGRE * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  const lignes = await sequelize.query(`
    SELECT l.id_lieu, l.nom, l.typePatrimoine, l.latitude, l.longitude,
           c.id_commune, c.nom AS commune_ar, c.commune_name_ascii AS commune,
           w.id_wilaya, w.nom AS wilaya_ar, w.wilaya_name_ascii AS wilaya,
           (6371 * 2 * ASIN(SQRT(
              POW(SIN(RADIANS(l.latitude - :lat) / 2), 2)
              + COS(RADIANS(:lat)) * COS(RADIANS(l.latitude)) * POW(SIN(RADIANS(l.longitude - :lng) / 2), 2)
           ))) AS distance_km
    FROM lieu l
    LEFT JOIN communes c ON c.id_commune = l.communeId
    LEFT JOIN dairas d ON d.id_daira = c.dairaId
    LEFT JOIN wilayas w ON w.id_wilaya = d.wilayaId
    WHERE l.statut = 'publie' AND l.id_lieu_parent IS NULL
      AND l.latitude BETWEEN :latMin AND :latMax
      AND l.longitude BETWEEN :lngMin AND :lngMax
    HAVING distance_km <= :rayon
    ORDER BY distance_km ASC
    LIMIT ${LECTURE_MAX}`, {
    replacements: { lat, lng, rayon: rayonKm, latMin: lat - dLat, latMax: lat + dLat, lngMin: lng - dLng, lngMax: lng + dLng },
    type: sequelize.QueryTypes.SELECT,
  });

  const enArabe = String(lang).startsWith('ar');
  const nomCommune = (l) => (enArabe && l.commune_ar ? l.commune_ar : l.commune) || null;
  const nomWilaya = (l) => (enArabe && l.wilaya_ar ? l.wilaya_ar : l.wilaya) || null;

  // Photo cherchée seulement pour les sites rendus (audit V13, P4 : avant, pour les 300 sites lus)
  const gardes = lignes.slice(0, limite);
  const photos = new Map();
  if (gardes.length) {
    const ps = await sequelize.query(`SELECT m.id_lieu, m.url FROM lieu_medias m
      JOIN (SELECT id_lieu, MIN(id) AS id FROM lieu_medias WHERE type = 'image' AND id_lieu IN (:ids) GROUP BY id_lieu) p ON p.id = m.id`, {
      replacements: { ids: gardes.map((l) => l.id_lieu) }, type: sequelize.QueryTypes.SELECT,
    });
    for (const p of ps) photos.set(Number(p.id_lieu), p.url);
  }
  const sites = gardes.map((l) => ({
    id_lieu: Number(l.id_lieu),
    nom: texteLisible(l.nom, lang),
    type: l.typePatrimoine,
    latitude: Number(l.latitude),
    longitude: Number(l.longitude),
    distance_km: arrondi(l.distance_km),
    commune: nomCommune(l),
    wilaya: nomWilaya(l),
    photo: photos.get(Number(l.id_lieu)) || null,
  }));

  const parCommune = new Map();
  for (const l of lignes) {
    if (!l.id_commune) continue;
    const c = parCommune.get(l.id_commune);
    if (c) { c.nb_sites += 1; continue; }
    // Lignes triées par distance : la première vue est le site le plus proche de la commune
    parCommune.set(l.id_commune, {
      id_commune: Number(l.id_commune), nom: nomCommune(l), wilaya: nomWilaya(l),
      distance_km: arrondi(l.distance_km), nb_sites: 1,
    });
  }
  return { sites, communes: [...parCommune.values()].slice(0, limite) };
}

/** Distance en km (haversine) entre la position demandée et les colonnes `lat`, `lng` */
const distanceSql = (lat, lng) => `(6371 * 2 * ASIN(SQRT(
  POW(SIN(RADIANS(${lat} - :lat) / 2), 2)
  + COS(RADIANS(:lat)) * COS(RADIANS(${lat})) * POW(SIN(RADIANS(${lng} - :lng) / 2), 2))))`;

/** Carré autour de la position (la base écarte tout de suite ce qui est loin) */
function carre({ lat, lng, rayonKm }) {
  const dLat = rayonKm / KM_PAR_DEGRE;
  const dLng = rayonKm / (KM_PAR_DEGRE * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  return { lat, lng, rayon: rayonKm, latMin: lat - dLat, latMax: lat + dLat, lngMin: lng - dLng, lngMax: lng + dLng };
}

/**
 * Services des professionnels proches (restaurant, hôtel, guide…), 2026-12-07 : seulement les services
 * validés par l'équipe (comme l'annuaire public). Position : celle du service, sinon celle de son lieu.
 */
async function servicesProches(sequelize, { lat, lng, rayonKm, limite }, lang = 'fr') {
  const sLat = 'COALESCE(s.latitude, l.latitude)';
  const sLng = 'COALESCE(s.longitude, l.longitude)';
  const lignes = await sequelize.query(`
    SELECT s.id, s.nom, s.type_service, s.disponible, s.photo_url, s.telephone, s.whatsapp,
           ${sLat} AS latitude, ${sLng} AS longitude, ${distanceSql(sLat, sLng)} AS distance_km
    FROM services s
    LEFT JOIN lieu l ON l.id_lieu = s.id_lieu
    WHERE s.statut = 'valide'
      AND ${sqlProprietaireActif('s')}
      AND ${sLat} BETWEEN :latMin AND :latMax
      AND ${sLng} BETWEEN :lngMin AND :lngMax
    HAVING distance_km <= :rayon
    ORDER BY distance_km ASC
    LIMIT ${Number(limite)}`, {
    replacements: carre({ lat, lng, rayonKm }),
    type: sequelize.QueryTypes.SELECT,
  });
  return lignes.map((s) => ({
    id: Number(s.id),
    nom: texteLisible(s.nom, lang),
    type: s.type_service,
    disponible: s.disponible !== 0 && s.disponible !== false,
    latitude: Number(s.latitude),
    longitude: Number(s.longitude),
    distance_km: arrondi(s.distance_km),
    photo: s.photo_url || null,
    telephone: s.telephone || null,
    whatsapp: s.whatsapp || null,
  }));
}

/**
 * Événements proches pas encore terminés (2026-12-07) : publiés, à venir ou en cours, dans un lieu
 * (les événements seulement en ligne n'ont pas de position). Triés par distance ; la date est donnée.
 */
async function evenementsProches(sequelize, { lat, lng, rayonKm, limite }, lang = 'fr', maintenant = new Date()) {
  const lignes = await sequelize.query(`
    SELECT e.id_evenement, e.nom_evenement, e.date_debut, e.date_fin, e.image_url, e.statut,
           l.id_lieu, l.nom AS lieu_nom, l.latitude, l.longitude,
           ${distanceSql('l.latitude', 'l.longitude')} AS distance_km
    FROM evenement e
    JOIN lieu l ON l.id_lieu = e.id_lieu
    WHERE e.statut IN (:statuts)
      AND ${finSql('e')} > :maintenant
      AND l.latitude BETWEEN :latMin AND :latMax
      AND l.longitude BETWEEN :lngMin AND :lngMax
    HAVING distance_km <= :rayon
    ORDER BY distance_km ASC, e.date_debut ASC
    LIMIT ${Number(limite)}`, {
    replacements: { ...carre({ lat, lng, rayonKm }), statuts: [...EVENEMENT_OUVERT], maintenant },
    type: sequelize.QueryTypes.SELECT,
  });
  return lignes.map((e) => ({
    id_evenement: Number(e.id_evenement),
    nom: texteLisible(e.nom_evenement, lang),
    date_debut: e.date_debut || null,
    date_fin: e.date_fin || null,
    en_cours: e.statut === 'en_cours',
    id_lieu: Number(e.id_lieu),
    lieu: texteLisible(e.lieu_nom, lang),
    latitude: Number(e.latitude),
    longitude: Number(e.longitude),
    distance_km: arrondi(e.distance_km),
    image: e.image_url || null,
  }));
}

module.exports = { lireDemande, lieuxProches, servicesProches, evenementsProches, RAYON_MAX_KM, LIMITE_MAX };
