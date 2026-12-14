/**
 * Patrimoine vivant (patrimoine culturel immatériel), 2026-12-04, demande de la responsable.
 * Fiche conforme au Système descriptif du Ministère de la Culture (fiches N1 et N2), reliée aux lieux, événements
 * et œuvres du site, affichée sur la page des lieux (« Patrimoine vivant ici »).
 *
 * Règles :
 * - une fiche n'est publique que publiée ET sans restriction (RESTR = « aucune ») : une pratique secrète ou sacrée
 *   reste réservée à la modération (art. 13 de la Convention de 2003) ;
 * - la publication exige les champs obligatoires de la fiche N1 et un consentement écrit ou oral (ou, pour un
 *   élément pratiqué dans tout le pays, « élément partagé », sans personne nommée) ;
 * - jamais publics : personnes ressources (coordonnées), observations, document de consentement, détenteurs,
 *   audios sans accord de la personne enregistrée ;
 * - chaque étape de validation est datée (rédacteur, pré-validation, validation finale, publication, mise à jour).
 */
const { Op } = require('sequelize');
const { SUPPORTED_LANGUAGES } = require('../constants/langues');
const { texteLisible } = require('../helpers/i18n');
const { texte } = require('../utils/texte');
const { erreurHttp } = require('../utils/erreurHttp');
const { sanitizeLike } = require('../utils/sanitize');
const { lieuPath, evenementPath, oeuvrePath, slugAdresse, plainText } = require('../utils/slug');
const { EVENEMENT_PUBLIC } = require('../constants/statuts');
const R = require('../constants/patrimoineVivant');

const MAX_PAGE = 48;
const codesDe = (liste) => new Set(R.codes(liste));
const ENS = {
  unite: codesDe(R.UNITES_ETUDE), domaine: codesDe(R.DOMAINES), unesco: codesDe(R.INSCRIPTIONS_UNESCO),
  langue: codesDe(R.LANGUES_PRATIQUE), etat: codesDe(R.ETATS), menp: codesDe(R.MENACES_PRATIQUE),
  menv: codesDe(R.MENACES_TRANSMISSION), importance: codesDe(R.IMPORTANCES), participation: codesDe(R.PARTICIPATIONS),
  consentement: codesDe(R.CONSENTEMENTS), restriction: codesDe(R.RESTRICTIONS), source: codesDe(R.TYPES_SOURCES),
};

/** Chemin public d'une fiche : /patrimoine-vivant/12-ahellil-du-gourara */
function elementPath(id, nom) {
  const slug = slugAdresse(plainText(nom));
  return `/patrimoine-vivant/${id}${slug ? `-${slug}` : ''}`;
}

// ---------------------------------------------------------------------------------------------------------
// Nettoyage de la saisie
// ---------------------------------------------------------------------------------------------------------
const objet = (v) => {
  if (v && typeof v === 'object') return v;
  if (typeof v !== 'string' || !v.trim()) return null;
  try { const o = JSON.parse(v); return o && typeof o === 'object' ? o : null; } catch { return null; }
};

/** Texte en plusieurs langues : { fr, ar, en, tz-ltn, tz-tfng } ; une chaîne seule est rangée en français */
function multi(v, max, champ) {
  if (v === undefined || v === null || v === '') return null;
  const source = typeof v === 'string' && !v.trim().startsWith('{') ? { fr: v } : objet(v);
  if (!source || Array.isArray(source)) throw erreurHttp(`${champ} invalide`);
  const res = {};
  for (const lang of SUPPORTED_LANGUAGES) {
    const t = texte(source[lang], max, champ);
    if (t) res[lang] = t;
  }
  return Object.keys(res).length ? res : null;
}

const tableau = (v) => {
  if (v === undefined || v === null || v === '') return [];
  if (Array.isArray(v)) return v;
  const o = objet(v);
  return Array.isArray(o) ? o : [];
};

/** Codes d'une liste fermée : inconnus ignorés, sans doublon */
const codesValides = (v, ensemble, max = 30) => [...new Set(tableau(v).filter((c) => typeof c === 'string' && ensemble.has(c)))].slice(0, max);

/** Courtes chaînes libres (autres noms, parties matérielles…) */
const chaines = (v, maxLen, maxNb, champ) => [...new Set(tableau(v).map((s) => texte(typeof s === 'string' ? s : '', maxLen, champ)).filter(Boolean))].slice(0, maxNb);

const entierPositif = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const annee = (v, champ) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1900 || n > 2100) throw erreurHttp(`${champ} : année invalide`);
  return n;
};
const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';

/** Adresse d'un fichier : https, ou fichier du site (/uploads/…) */
function url(v, champ) {
  const t = texte(typeof v === 'string' ? v : '', 500, champ);
  if (!t) return null;
  if (/^https:\/\/[^\s<>"']+$/i.test(t) || /^\/uploads\/[^\s<>"']+$/.test(t)) return t;
  throw erreurHttp(`${champ} : adresse invalide (https:// attendu)`);
}

const date = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function photos(v) {
  return tableau(v).slice(0, 13).map((p) => ({
    url: url(p?.url, 'Photo'), legende: texte(p?.legende ?? '', 250, 'Légende de la photo'),
    auteur: texte(p?.auteur ?? '', 120, 'Auteur de la photo'), date: date(p?.date), licence: texte(p?.licence ?? '', 60, 'Licence'),
  })).filter((p) => p.url);
}

function audiovisuels(v) {
  return tableau(v).slice(0, 13).map((a) => ({
    type: ['audio', 'video', 'lien'].includes(a?.type) ? a.type : 'audio',
    url: url(a?.url, 'Document audiovisuel'), titre: texte(a?.titre ?? '', 300, 'Titre du document'),
    // Langue ou variante parlée : chaque variante du tamazight à part (demande de la responsable)
    langue: ENS.langue.has(a?.langue) ? a.langue : null, precision: texte(a?.precision ?? '', 100, 'Parler précis'),
    auteur: texte(a?.auteur ?? '', 120, 'Auteur'), annee: a?.annee ? annee(a.annee, 'Année du document') : null,
    accord: bool(a?.accord),
  })).filter((a) => a.url);
}

function sources(v) {
  return tableau(v).slice(0, 60).map((s) => ({
    type: ENS.source.has(s?.type) ? s.type : 'livre', texte: texte(s?.texte ?? '', 1000, 'Source'),
    url: s?.url ? url(s.url, 'Lien de la source') : null,
  })).filter((s) => s.texte);
}

function documentsFigures(v) {
  return tableau(v).slice(0, 10).map((d) => ({
    url: url(d?.url, 'Document figuré'), legende: texte(d?.legende ?? '', 500, 'Légende du document'),
    source: texte(d?.source ?? '', 300, 'Lieu de conservation'),
  })).filter((d) => d.url);
}

function coordonnee(v, min, max, champ) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw erreurHttp(`${champ} invalide`);
  return Math.round(n * 1e7) / 1e7;
}

/**
 * Valeurs à enregistrer, à partir de la saisie. Seuls les champs envoyés sont rendus (mise à jour partielle).
 * Le statut et la validation ne passent jamais par ici (changerStatut).
 */
function nettoyer(data = {}) {
  const d = data || {};
  const v = {};
  const si = (cle, fn) => { if (d[cle] !== undefined) v[cle] = fn(d[cle]); };

  si('numero_gestionnaire', (x) => texte(x, 50, 'Numéro de l’institution'));
  si('nom', (x) => multi(x, 200, 'Désignation'));
  si('autres_noms', (x) => chaines(x, 100, 30, 'Autre appellation'));
  si('unite_etude', (x) => (ENS.unite.has(x) ? x : 'simple'));
  si('id_parent', entierPositif);
  if (d.typologie !== undefined) {
    v.typologie = [...new Set(tableau(d.typologie).filter(R.estCodeTypologie))].slice(0, 20);
    v.rapport_principal = v.typologie.length ? R.INDEX_THESAURUS.get(v.typologie[0]).rapport : null;
  }
  // Parties : terme du thésaurus ou mot libre (le thésaurus du ministère est « en cours » : il manque des mots)
  si('parties_immaterielles', (x) => chaines(x, 150, 40, 'Partie immatérielle'));
  si('parties_materielles', (x) => chaines(x, 150, 40, 'Partie matérielle'));
  si('domaines', (x) => codesValides(x, ENS.domaine, 6));
  si('domaine_autre', (x) => texte(x, 200, 'Autre domaine'));
  si('wilayas', (x) => [...new Set(tableau(x).map(entierPositif).filter(Boolean))].slice(0, 69));
  si('communes', (x) => [...new Set(tableau(x).map(entierPositif).filter(Boolean))].slice(0, 200));
  si('village', (x) => texte(x, 200, 'Village, quartier'));
  si('adresse', (x) => texte(x, 300, 'Adresse'));
  si('latitude', (x) => coordonnee(x, 18, 38, 'Latitude'));
  si('longitude', (x) => coordonnee(x, -9, 12.5, 'Longitude'));
  si('zones', (x) => multi(x, 800, 'Autres lieux ou zones'));
  si('inscription_nationale', bool);
  si('annee_nationale', (x) => annee(x, 'Année d’inscription nationale'));
  si('unesco', (x) => (ENS.unesco.has(x) ? x : 'non'));
  si('annee_unesco', (x) => annee(x, 'Année d’inscription UNESCO'));
  si('detenteurs', (x) => texte(x, 500, 'Détenteurs'));
  si('description', (x) => multi(x, 3000, 'Description'));
  si('histoire', (x) => multi(x, 800, 'Historique documenté'));
  si('recits', (x) => multi(x, 1500, 'Récits et légendes'));
  si('periode', (x) => multi(x, 300, 'Période de la pratique'));
  si('langues', (x) => codesValides(x, ENS.langue, 15));
  si('transmission', (x) => multi(x, 800, 'Transmission'));
  si('acces_coutumier', (x) => multi(x, 600, 'Pratiques coutumières d’accès'));
  si('communautes', (x) => multi(x, 800, 'Communauté, groupe ou individu'));
  si('praticiens', (x) => texte(x, 800, 'Interprètes et praticiens'));
  si('associations', (x) => texte(x, 800, 'Associations'));
  si('etat', (x) => (ENS.etat.has(x) ? x : null));
  si('changements', (x) => multi(x, 500, 'Processus de changement'));
  si('menaces_pratique', (x) => codesValides(x, ENS.menp, 10));
  si('menaces_transmission', (x) => codesValides(x, ENS.menv, 11));
  si('menaces_precisions', (x) => multi(x, 800, 'Précisions sur les menaces'));
  si('sauvegarde', (x) => multi(x, 2000, 'Mesures de sauvegarde'));
  si('importances', (x) => codesValides(x, ENS.importance, 16));
  si('importance_precisions', (x) => multi(x, 800, 'Précisions sur l’importance'));
  si('sources', sources);
  si('documents_figures', documentsFigures);
  si('participation', (x) => codesValides(x, ENS.participation, 4));
  si('consentement', (x) => (ENS.consentement.has(x) ? x : null));
  si('consentement_de', (x) => texte(x, 200, 'Consentement donné par'));
  si('consentement_document_url', (x) => url(x, 'Attestation de consentement'));
  si('restriction', (x) => (ENS.restriction.has(x) ? x : 'autorisation'));
  si('personnes_ressources', (x) => texte(x, 500, 'Personnes ressources'));
  si('photos', photos);
  si('audiovisuels', audiovisuels);
  si('observations', (x) => texte(x, 500, 'Observations'));

  // Une « partie d'élément composé » doit nommer l'élément dont elle fait partie (ECOMP), et seulement elle
  if (v.unite_etude && v.unite_etude !== 'partie') v.id_parent = null;
  if (v.unesco === 'non') v.annee_unesco = null;
  if (v.inscription_nationale === false) v.annee_nationale = null;
  return v;
}

/** Liens envoyés : [{ type, id, role }] */
function nettoyerLiens(v) {
  const vus = new Set();
  return tableau(v).slice(0, 100).map((l, i) => ({
    type_lien: R.TYPES_LIENS.includes(l?.type) ? l.type : null, id_cible: entierPositif(l?.id),
    role: texte(typeof l?.role === 'string' ? l.role : '', 150, 'Rôle du lien'), ordre: i,
  })).filter((l) => {
    const cle = `${l.type_lien}:${l.id_cible}`;
    if (!l.type_lien || !l.id_cible || vus.has(cle)) return false;
    vus.add(cle);
    return true;
  });
}

// ---------------------------------------------------------------------------------------------------------
// Complétude (fiches N1 et N2 du ministère)
// ---------------------------------------------------------------------------------------------------------
const rempli = (x) => (Array.isArray(x) ? x.length > 0 : x && typeof x === 'object' ? Object.values(x).some(Boolean) : !!x);

/** Champs obligatoires du ministère encore vides, pour N1 (recensement) et N2 (inventaire) */
function completude(f, liens = []) {
  const aLieu = liens.some((l) => l.type_lien === 'lieu');
  const localise = rempli(f.wilayas) || aLieu;
  const n1 = [
    ['DESI', rempli(f.nom)], ['ETUD', !!f.unite_etude], ['TYPO', rempli(f.typologie)], ['WIL', localise],
    ['COOR', (f.latitude != null && f.longitude != null) || aLieu], ['DESC', rempli(f.description)], ['HIST', rempli(f.histoire)],
    ['GROUP', rempli(f.communautes)], ['ETAT', !!f.etat], ['BIBLIO', rempli(f.sources)], ['PARCO', rempli(f.participation)],
    ['PHOT', rempli(f.photos)],
  ].filter(([, ok]) => !ok).map(([code]) => code);
  const n2 = [
    ...n1, ...[
      ['DOM', rempli(f.domaines)], ['LANG', rempli(f.langues)], ['TRANS', rempli(f.transmission)],
      ['MENP', rempli(f.menaces_pratique)], ['MENV', rempli(f.menaces_transmission)], ['SAUV', rempli(f.sauvegarde)],
      ['JIMP', rempli(f.importances)], ['CONCO', !!f.consentement && f.consentement !== 'non_obtenu'],
    ].filter(([, ok]) => !ok).map(([code]) => code),
  ];
  return { n1, n2, n1_complete: n1.length === 0, n2_complete: n2.length === 0 };
}

/**
 * Publication : les champs indispensables de la fiche N1 (les photos et la bibliographie sont conseillées, pas
 * exigées : beaucoup de pratiques n'ont encore ni photo libre de droits ni écrit), consentement et restriction.
 */
function refusPublication(f, liens) {
  const manque = completude(f, liens).n1.filter((c) => !['PHOT', 'BIBLIO', 'PARCO', 'COOR'].includes(c));
  if (manque.length) return `Champs obligatoires à remplir avant la publication : ${manque.join(', ')}`;
  if (!R.CONSENTEMENTS_PUBLIABLES.includes(f.consentement)) return 'Publication impossible sans le consentement (écrit ou oral) de la communauté';
  // « Élément partagé » : pas de communauté précise, mais des personnes nommées gardent leur propre droit
  if (f.consentement === 'partage' && texteLisible(f.praticiens).trim()) {
    return 'Élément partagé : des praticiens sont nommés (PRAT), il faut leur consentement écrit ou oral';
  }
  if (f.restriction !== R.RESTRICTION_PUBLIABLE) return 'Publication impossible : la fiche a une restriction d’utilisation (champ RESTR)';
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------------------------------------
const PUBLIC = { statut: 'publie', restriction: R.RESTRICTION_PUBLIABLE };
const plain = (x) => (x && typeof x.get === 'function' ? x.get({ plain: true }) : x);

/** Contenus liés, avec leur nom et leur adresse ; publics seulement si `publics` */
async function resoudreLiens(models, liens, { publics }) {
  const ids = (type) => [...new Set(liens.filter((l) => l.type_lien === type).map((l) => l.id_cible))];
  const res = { lieu: new Map(), evenement: new Map(), oeuvre: new Map(), element: new Map() };
  const { Lieu, Evenement, Oeuvre, PatrimoineVivant } = models;
  if (ids('lieu').length && Lieu) {
    const ls = await Lieu.findAll({ where: { id_lieu: ids('lieu'), ...(publics ? { statut: 'publie' } : {}) }, attributes: ['id_lieu', 'nom', 'typePatrimoine', 'latitude', 'longitude', 'communeId', 'statut'] });
    for (const l of ls) res.lieu.set(l.id_lieu, { id: l.id_lieu, nom: l.nom, type_patrimoine: l.typePatrimoine, latitude: l.latitude, longitude: l.longitude, communeId: l.communeId, statut: l.statut, url: lieuPath(l.id_lieu, l.nom) });
  }
  if (ids('evenement').length && Evenement) {
    const es = await Evenement.findAll({ where: { id_evenement: ids('evenement'), ...(publics ? { statut: EVENEMENT_PUBLIC } : {}) }, attributes: ['id_evenement', 'nom_evenement', 'date_debut', 'date_fin', 'statut'] });
    for (const e of es) res.evenement.set(e.id_evenement, { id: e.id_evenement, nom: e.nom_evenement, date_debut: e.date_debut, date_fin: e.date_fin, statut: e.statut, url: evenementPath(e.id_evenement, e.nom_evenement) });
  }
  if (ids('oeuvre').length && Oeuvre) {
    const os = await Oeuvre.findAll({ where: { id_oeuvre: ids('oeuvre'), ...(publics ? { statut: 'publie' } : {}) }, attributes: ['id_oeuvre', 'titre', 'id_type_oeuvre', 'statut'] });
    for (const o of os) res.oeuvre.set(o.id_oeuvre, { id: o.id_oeuvre, nom: o.titre, statut: o.statut, url: oeuvrePath(o.id_oeuvre, o.titre, o.id_type_oeuvre) });
  }
  if (ids('element').length && PatrimoineVivant) {
    const ps = await PatrimoineVivant.findAll({ where: { id_element: ids('element'), ...(publics ? PUBLIC : {}) }, attributes: ['id_element', 'nom', 'etat', 'statut'] });
    for (const p of ps) res.element.set(p.id_element, { id: p.id_element, nom: p.nom, etat: p.etat, statut: p.statut, url: elementPath(p.id_element, p.nom) });
  }
  return liens.map((l) => {
    const cible = res[l.type_lien]?.get(l.id_cible);
    return cible ? { ...cible, type: l.type_lien, role: l.role } : null;
  }).filter(Boolean);
}

async function lireLiens(models, idElement) {
  if (!models.PatrimoineVivantLien) return [];
  return (await models.PatrimoineVivantLien.findAll({ where: { id_element: idElement }, order: [['ordre', 'ASC'], ['id', 'ASC']] })).map(plain);
}

/** Wilayas (code ONS et nom) d'une liste d'identifiants */
async function wilayasDe(models, ids) {
  if (!ids?.length || !models.Wilaya) return [];
  const ws = await models.Wilaya.findAll({ where: { id_wilaya: ids }, attributes: ['id_wilaya', 'codeW', 'nom', 'wilaya_name_ascii'], order: [['codeW', 'ASC']] });
  return ws.map((w) => ({ id: w.id_wilaya, code: w.codeW, nom: w.nom, nom_latin: w.wilaya_name_ascii }));
}

async function communesDe(models, ids) {
  if (!ids?.length || !models.Commune) return [];
  const { Commune, Daira, Wilaya } = models;
  const cs = await Commune.findAll({
    where: { id_commune: ids }, attributes: ['id_commune', 'nom', 'commune_name_ascii'],
    include: Daira ? [{ model: Daira, attributes: ['id_daira', 'nom', 'daira_name_ascii', 'wilayaId'], include: Wilaya ? [{ model: Wilaya, attributes: ['id_wilaya', 'codeW', 'nom', 'wilaya_name_ascii'] }] : [] }] : [],
  });
  return cs.map((cm) => {
    const c = plain(cm);
    return { id: c.id_commune, nom: c.nom, nom_latin: c.commune_name_ascii, daira: c.Daira ? { id: c.Daira.id_daira, nom: c.Daira.nom, nom_latin: c.Daira.daira_name_ascii } : null,
      wilaya: c.Daira?.Wilaya ? { id: c.Daira.Wilaya.id_wilaya, code: c.Daira.Wilaya.codeW, nom: c.Daira.Wilaya.nom, nom_latin: c.Daira.Wilaya.wilaya_name_ascii } : null };
  });
}

/** Champs jamais montrés au public */
const PRIVES = ['personnes_ressources', 'observations', 'consentement_document_url', 'consentement_de', 'detenteurs',
  'id_redacteur', 'pre_valide_par', 'valide_par', 'id_dernier_editeur', 'numero_gestionnaire'];

/**
 * Carte d'une fiche dans une liste : seulement ces colonnes sont lues (audit V13, P1 : avant, les ~60
 * colonnes de chaque fiche, textes longs compris) et la description est coupée (la carte n'en montre
 * que quelques lignes).
 */
const COLONNES_CARTE = ['id_element', 'nom', 'typologie', 'rapport_principal', 'etat', 'domaines', 'unesco',
  'inscription_nationale', 'description', 'photos', 'wilayas', 'publie_le'];
const RESUME_MAX = 400;
const resume = (v) => {
  if (typeof v === 'string') return v.length > RESUME_MAX ? `${v.slice(0, RESUME_MAX).replace(/\s+\S*$/, '')}…` : v;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([l, t]) => [l, resume(t)]));
  return v;
};
function carte(f) {
  return {
    id_element: f.id_element, nom: f.nom, typologie: f.typologie || [], rapport: f.rapport_principal, etat: f.etat,
    domaines: f.domaines || [], unesco: f.unesco, inscription_nationale: !!f.inscription_nationale,
    description: resume(f.description), photo: (f.photos || [])[0] || null, wilayas: f.wilayas || [], url: elementPath(f.id_element, f.nom),
  };
}

/**
 * Fiches publiques, filtrées. q : recherche dans le nom (toutes les langues) et les autres appellations.
 * @param {{ q?, rapport?, domaine?, wilaya?, etat?, langue?, unesco?, page?, limit? }} options
 */
async function liste(models, { q, rapport, domaine, wilaya, etat, langue, unesco, page = 1, limit = 24 } = {}, { admin = false, statut } = {}) {
  const { PatrimoineVivant, sequelize } = models;
  const lim = Math.min(Math.max(Number(limit) || 24, 1), MAX_PAGE);
  const pg = Math.max(Number(page) || 1, 1);
  const where = admin ? (R.STATUTS.includes(statut) ? { statut } : {}) : { ...PUBLIC };
  const et = [];
  // Grand rapport : n'importe quel type de la fiche (pas seulement le premier)
  if (R.RAPPORTS.some((r) => r.code === rapport)) et.push(sequelize.literal(`CAST(\`PatrimoineVivant\`.\`typologie\` AS CHAR) LIKE ${sequelize.escape(`%"${rapport}.%`)}`));
  if (ENS.etat.has(etat)) where.etat = etat;
  if (unesco === 'oui') where.unesco = { [Op.ne]: 'non' };
  const contient = (col, valeur) => sequelize.where(sequelize.fn('JSON_CONTAINS', sequelize.col(col), sequelize.literal(sequelize.escape(JSON.stringify(valeur)))), 1);
  if (ENS.domaine.has(domaine)) et.push(contient('domaines', domaine));
  if (ENS.langue.has(langue)) et.push(contient('langues', langue));
  if (entierPositif(wilaya)) et.push(contient('wilayas', entierPositif(wilaya)));
  const terme = sanitizeLike(typeof q === 'string' ? q : '', 100);
  if (terme) {
    const motif = sequelize.escape(`%${terme}%`);
    et.push(sequelize.literal(`(CAST(\`PatrimoineVivant\`.\`nom\` AS CHAR) LIKE ${motif} OR CAST(\`PatrimoineVivant\`.\`autres_noms\` AS CHAR) LIKE ${motif})`));
  }
  if (et.length) where[Op.and] = et;
  const { rows, count } = await PatrimoineVivant.findAndCountAll({
    where, order: admin ? [['updatedAt', 'DESC']] : [['publie_le', 'DESC'], ['id_element', 'DESC']], limit: lim, offset: (pg - 1) * lim,
    // Modération : fiche entière (calcul de la complétude) ; public : colonnes de la carte
    ...(admin ? {} : { attributes: COLONNES_CARTE }),
  });
  // Modération : un lieu relié compte pour la localisation (WIL, COOR) dans la complétude
  const avecLieu = new Set();
  if (admin && rows.length && models.PatrimoineVivantLien) {
    const ls = await models.PatrimoineVivantLien.findAll({ where: { id_element: rows.map((r) => r.id_element), type_lien: 'lieu' }, attributes: ['id_element'] });
    for (const l of ls) avecLieu.add(l.id_element);
  }
  return {
    elements: rows.map((r) => {
      const f = plain(r);
      const liens = avecLieu.has(f.id_element) ? [{ type_lien: 'lieu' }] : [];
      return admin ? { ...carte(f), statut: f.statut, restriction: f.restriction, updatedAt: f.updatedAt, completude: completude(f, liens) } : carte(f);
    }),
    pagination: { page: pg, limit: lim, total: count, pages: Math.ceil(count / lim) },
  };
}

/**
 * Désignations de toutes les fiches (modération) : repérer les doublons à l'import en une seule lecture
 * légère (audit V13 : avant, jusqu'à 20 pages de fiches complètes, et rien au-delà de 960 fiches).
 */
async function noms(models) {
  const rows = await models.PatrimoineVivant.findAll({ attributes: ['id_element', 'nom'], order: [['id_element', 'ASC']], limit: 20000, raw: true });
  return rows.map((r) => ({ id_element: r.id_element, nom: typeof r.nom === 'string' ? (() => { try { return JSON.parse(r.nom); } catch { return r.nom; } })() : r.nom }));
}

/** Fiche complète : publique (sans les champs privés) ou pour la modération (tout) */
async function fiche(models, id, { admin = false } = {}) {
  const n = entierPositif(id);
  if (!n) throw erreurHttp('Fiche introuvable', 404);
  const ligne = await models.PatrimoineVivant.findOne({ where: { id_element: n, ...(admin ? {} : PUBLIC) } });
  if (!ligne) throw erreurHttp('Fiche introuvable', 404);
  const f = plain(ligne);
  const liens = await lireLiens(models, n);
  const [contenus, wilayas, communes, parent, parties] = await Promise.all([
    resoudreLiens(models, liens, { publics: !admin }),
    wilayasDe(models, f.wilayas),
    communesDe(models, f.communes),
    f.id_parent ? models.PatrimoineVivant.findOne({ where: { id_element: f.id_parent, ...(admin ? {} : PUBLIC) }, attributes: ['id_element', 'nom'] }) : null,
    models.PatrimoineVivant.findAll({ where: { id_parent: n, ...(admin ? {} : PUBLIC) }, attributes: ['id_element', 'nom', 'etat'] }),
  ]);
  const res = {
    ...f,
    url: elementPath(f.id_element, f.nom),
    wilayas_detail: wilayas, communes_detail: communes,
    parent: parent ? { id: parent.id_element, nom: parent.nom, url: elementPath(parent.id_element, parent.nom) } : null,
    parties: parties.map((p) => ({ id: p.id_element, nom: p.nom, etat: p.etat, url: elementPath(p.id_element, p.nom) })),
    liens: contenus,
    completude: completude(f, liens),
  };
  if (!admin) {
    for (const c of PRIVES) delete res[c];
    // Voix : seulement avec l'accord de la personne enregistrée
    res.audiovisuels = (f.audiovisuels || []).filter((a) => a.type !== 'audio' || a.accord);
    delete res.completude;
  }
  return res;
}

/**
 * Aperçu pour les robots (WhatsApp, Facebook, Bing), audit V14 vitesse : seulement ce que l'aperçu montre,
 * en 3 lectures au plus. Avant : la fiche complète (~60 colonnes, liens, fiche parente, parties), 6 à 10 lectures.
 * Mêmes règles que la fiche publique : publiée et sans restriction, aucun champ privé lu.
 */
const COLONNES_APERCU = ['id_element', 'nom', 'description', 'histoire', 'photos', 'wilayas', 'communes'];
async function apercu(models, id) {
  const n = entierPositif(id);
  if (!n) return null;
  const ligne = await models.PatrimoineVivant.findOne({ where: { id_element: n, ...PUBLIC }, attributes: COLONNES_APERCU });
  if (!ligne) return null;
  const f = plain(ligne);
  const [wilayas, communes] = await Promise.all([
    f.wilayas?.length && models.Wilaya ? models.Wilaya.findAll({ where: { id_wilaya: f.wilayas }, attributes: ['wilaya_name_ascii'], order: [['codeW', 'ASC']], raw: true }) : [],
    f.communes?.length && models.Commune ? models.Commune.findAll({ where: { id_commune: f.communes }, attributes: ['commune_name_ascii'], raw: true }) : [],
  ]);
  return {
    nom: f.nom, description: f.description, histoire: f.histoire, photos: f.photos || [],
    url: elementPath(f.id_element, f.nom),
    lieux: [...wilayas.map((w) => w.wilaya_name_ascii), ...communes.map((c) => c.commune_name_ascii)].filter(Boolean),
  };
}

/** « Patrimoine vivant ici » : fiches publiques liées à un lieu (et à ses sous-lieux), un événement, une œuvre */
async function parCible(models, type, id) {
  const n = entierPositif(id);
  if (!n || !['lieu', 'evenement', 'oeuvre'].includes(type) || !models.PatrimoineVivantLien) return [];
  let cibles = [n];
  if (type === 'lieu' && models.Lieu) {
    const enfants = await models.Lieu.findAll({ where: { id_lieu_parent: n }, attributes: ['id_lieu'] });
    cibles = [n, ...enfants.map((e) => e.id_lieu)];
  }
  const liens = await models.PatrimoineVivantLien.findAll({ where: { type_lien: type, id_cible: cibles }, attributes: ['id_element', 'role'] });
  if (!liens.length) return [];
  const roles = new Map(liens.map((l) => [l.id_element, l.role]));
  const fiches = await models.PatrimoineVivant.findAll({ where: { id_element: [...roles.keys()], ...PUBLIC }, attributes: COLONNES_CARTE, order: [['id_element', 'ASC']], limit: 30 });
  return fiches.map((r) => ({ ...carte(plain(r)), role: roles.get(r.id_element) || null }));
}

// ---------------------------------------------------------------------------------------------------------
// Écriture (modération)
// ---------------------------------------------------------------------------------------------------------
async function verifierParent(models, idParent, idSoi) {
  if (!idParent) return;
  if (idParent === idSoi) throw erreurHttp('Une fiche ne peut pas faire partie d’elle-même');
  const p = await models.PatrimoineVivant.findByPk(idParent, { attributes: ['id_element', 'id_parent'] });
  if (!p) throw erreurHttp('Élément composé introuvable (ECOMP)');
  if (p.id_parent && p.id_parent === idSoi) throw erreurHttp('Boucle entre deux fiches (ECOMP)');
}

async function enregistrerLiens(models, idElement, liens, transaction) {
  await models.PatrimoineVivantLien.destroy({ where: { id_element: idElement }, transaction });
  const propres = liens.filter((l) => !(l.type_lien === 'element' && l.id_cible === idElement));
  if (propres.length) await models.PatrimoineVivantLien.bulkCreate(propres.map((l) => ({ ...l, id_element: idElement })), { transaction });
}

async function journal(models, idUser, action, idElement, details, transaction) {
  if (!models.AuditLog?.create) return;
  await models.AuditLog.create({ id_admin: idUser, action, entity_type: 'patrimoine_vivant', entity_id: idElement, details }, { transaction }).catch(() => {});
}

async function creer(models, data, idUser) {
  const v = nettoyer(data);
  if (!v.nom) throw erreurHttp('La désignation (DESI) est obligatoire');
  const liens = data?.liens !== undefined ? nettoyerLiens(data.liens) : [];
  return models.sequelize.transaction(async (transaction) => {
    const f = await models.PatrimoineVivant.create({ ...v, statut: 'brouillon', id_redacteur: idUser, id_dernier_editeur: idUser }, { transaction });
    await verifierParent(models, v.id_parent, f.id_element);
    await enregistrerLiens(models, f.id_element, liens, transaction);
    await journal(models, idUser, 'patrimoine_vivant_creation', f.id_element, {}, transaction);
    return { id_element: f.id_element };
  });
}

async function modifier(models, id, data, idUser) {
  const n = entierPositif(id);
  const f = n && await models.PatrimoineVivant.findByPk(n);
  if (!f) throw erreurHttp('Fiche introuvable', 404);
  const v = nettoyer(data);
  if (v.nom === null) throw erreurHttp('La désignation (DESI) est obligatoire');
  if (v.id_parent !== undefined) await verifierParent(models, v.id_parent, n);
  const liens = data?.liens !== undefined ? nettoyerLiens(data.liens) : null;
  return models.sequelize.transaction(async (transaction) => {
    // Une fiche publiée qui perd ses conditions de publication redevient « à valider »
    const apres = { ...plain(f), ...v };
    const liensApres = liens ?? await lireLiens(models, n);
    if (f.statut === 'publie' && refusPublication(apres, liensApres)) v.statut = 'a_valider';
    await f.update({ ...v, id_dernier_editeur: idUser }, { transaction });
    if (liens) await enregistrerLiens(models, n, liens, transaction);
    await journal(models, idUser, 'patrimoine_vivant_modification', n, { champs: Object.keys(v) }, transaction);
    return { id_element: n, statut: v.statut || f.statut };
  });
}

/**
 * Étapes : brouillon › a_valider › pre_valide (direction de la culture) › publie ; archive à tout moment.
 * La publication vérifie les champs obligatoires, le consentement et l'absence de restriction.
 */
async function changerStatut(models, id, statut, idUser, { institution } = {}) {
  const n = entierPositif(id);
  const f = n && await models.PatrimoineVivant.findByPk(n);
  if (!f) throw erreurHttp('Fiche introuvable', 404);
  if (!R.STATUTS.includes(statut)) throw erreurHttp('Statut invalide');
  const avant = f.statut;
  const v = { statut, id_dernier_editeur: idUser };
  const maintenant = new Date();
  if (statut === 'pre_valide') {
    Object.assign(v, { pre_valide_par: idUser, pre_valide_le: maintenant, pre_validation_institution: texte(institution ?? '', 200, 'Institution') });
  }
  if (statut === 'publie') {
    const refus = refusPublication(plain(f), await lireLiens(models, n));
    if (refus) throw erreurHttp(refus, 422, 'PUBLICATION_REFUSEE');
    Object.assign(v, { valide_par: idUser, valide_le: maintenant });
    if (!f.publie_le) v.publie_le = maintenant;
  }
  await f.update(v);
  await journal(models, idUser, 'patrimoine_vivant_statut', n, { avant, statut });
  return { id_element: n, statut };
}

async function supprimer(models, id, idUser) {
  const n = entierPositif(id);
  const f = n && await models.PatrimoineVivant.findByPk(n);
  if (!f) throw erreurHttp('Fiche introuvable', 404);
  await models.sequelize.transaction(async (transaction) => {
    await models.PatrimoineVivantLien.destroy({ where: { [Op.or]: [{ id_element: n }, { type_lien: 'element', id_cible: n }] }, transaction });
    await models.PatrimoineVivant.update({ id_parent: null }, { where: { id_parent: n }, transaction });
    await f.destroy({ transaction });
    await journal(models, idUser, 'patrimoine_vivant_suppression', n, { nom: texteLisible(f.nom) }, transaction);
  });
  return { id_element: n };
}

/** Recherche d'un contenu à relier (lieu, événement, œuvre, autre fiche) par son nom */
async function chercherCibles(models, type, q) {
  const terme = sanitizeLike(typeof q === 'string' ? q : '', 80);
  if (terme.length < 2) return [];
  const { sequelize } = models;
  const motif = sequelize.escape(`%${terme}%`);
  const comme = (table, col) => sequelize.literal(`CAST(\`${table}\`.\`${col}\` AS CHAR) LIKE ${motif}`);
  if (type === 'lieu' && models.Lieu) {
    const ls = await models.Lieu.findAll({ where: comme('Lieu', 'nom'), attributes: ['id_lieu', 'nom', 'statut', 'typePatrimoine'], limit: 15 });
    return ls.map((l) => ({ type, id: l.id_lieu, nom: l.nom, statut: l.statut, detail: l.typePatrimoine }));
  }
  if (type === 'evenement' && models.Evenement) {
    const es = await models.Evenement.findAll({ where: comme('Evenement', 'nom_evenement'), attributes: ['id_evenement', 'nom_evenement', 'statut', 'date_debut'], limit: 15 });
    return es.map((e) => ({ type, id: e.id_evenement, nom: e.nom_evenement, statut: e.statut, detail: e.date_debut }));
  }
  if (type === 'oeuvre' && models.Oeuvre) {
    const os = await models.Oeuvre.findAll({ where: comme('Oeuvre', 'titre'), attributes: ['id_oeuvre', 'titre', 'statut'], limit: 15 });
    return os.map((o) => ({ type, id: o.id_oeuvre, nom: o.titre, statut: o.statut }));
  }
  if (type === 'element') {
    const ps = await models.PatrimoineVivant.findAll({ where: comme('PatrimoineVivant', 'nom'), attributes: ['id_element', 'nom', 'statut'], limit: 15 });
    return ps.map((p) => ({ type, id: p.id_element, nom: p.nom, statut: p.statut }));
  }
  return [];
}

// ---------------------------------------------------------------------------------------------------------
// Fiche au format du ministère (codes des champs, libellés des listes, translittération conservée)
// ---------------------------------------------------------------------------------------------------------
const libelle = (liste, code) => liste.find((x) => x.code === code)?.fr || code;
const libelles = (liste, codesF) => (codesF || []).map((c) => libelle(liste, c)).join(' ; ');
const fr = (v) => texteLisible(v, 'fr', 'ar') || '';
const terme = (c) => R.INDEX_THESAURUS.get(c)?.fr || c;
const nomUser = async (models, id) => {
  if (!id || !models.User) return '';
  const u = await models.User.findByPk(id, { attributes: ['nom', 'prenom'] });
  return u ? `${String(texteLisible(u.nom) || '').toUpperCase()} ${texteLisible(u.prenom) || ''}`.trim() : '';
};
const jjmmaaaa = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers' }) : '');

/**
 * Fiche N1 ou N2, dans l'ordre et avec les codes du Système descriptif (pour l'impression ou la transmission
 * à la direction de la culture). Réservée à la modération : elle contient les champs privés.
 */
async function ficheMinistere(models, id, niveau = 2) {
  const f = await fiche(models, id, { admin: true });
  const lien = (type) => f.liens.filter((l) => l.type === type);
  const autres = (f.liens || []).filter((l) => l.type === 'element');
  const communes = f.communes_detail || [];
  const lieuxCoord = lien('lieu').filter((l) => l.latitude && l.longitude).map((l) => `${l.latitude}, ${l.longitude}`);
  const coord = f.latitude != null && f.longitude != null ? [`${f.latitude}, ${f.longitude}`, ...lieuxCoord] : lieuxCoord;
  const sourcesTxt = (f.sources || []).map((s) => (s.url ? `${s.texte} (${s.url})` : s.texte)).join('\n');
  const photoTxt = (p, i) => [p.legende, p.auteur, p.date ? jjmmaaaa(p.date) : '', `PH${String(i + 1).padStart(2, '0')}`].filter(Boolean).join(', ');
  const champs = [
    // 1. Numéros d'inventaire
    ['NCICA', 1, ''], ['NGEST', 1, f.numero_gestionnaire || `TALADZ-PCI-${String(f.id_element).padStart(7, '0')}`],
    ['NBCI', 2, lien('lieu').map((l) => `${fr(l.nom)} (taladz.com${l.url})`).join(' ; ')],
    ['NBCM', 2, lien('oeuvre').map((o) => `${fr(o.nom)} (taladz.com${o.url})`).join(' ; ')],
    ['NPCI', 2, autres.map((e) => `${fr(e.nom)} (TALADZ-PCI-${String(e.id).padStart(7, '0')})`).join(' ; ')],
    ['NENV', 2, ''],
    // 2. Désignation et classification
    ['DESI', 1, fr(f.nom)], ['APPL', 2, (f.autres_noms || []).join(' ; ')],
    ['ETUD', 1, libelle(R.UNITES_ETUDE, f.unite_etude)], ['ECOMP', 2, f.parent ? fr(f.parent.nom) : ''],
    ['TYPO', 1, (f.typologie || []).map(terme).join(' ; ')],
    ['PARTI', 1, (f.parties_immaterielles || []).map(terme).join(' ; ')], ['PARTM', 1, (f.parties_materielles || []).join(' ; ')],
    ['DOM', 2, [libelles(R.DOMAINES, f.domaines), f.domaine_autre].filter(Boolean).join(' ; ')],
    // 3. Localisation
    ['WIL', 1, [...new Map([...(f.wilayas_detail || []).map((w) => [w.id, `${String(w.code).padStart(2, '0')} ${w.nom_latin}`]),
      ...communes.filter((c) => c.wilaya).map((c) => [c.wilaya.id, `${String(c.wilaya.code).padStart(2, '0')} ${c.wilaya.nom_latin}`])]).values()].join(' ; ')],
    ['DAIRA', 1, [...new Set(communes.map((c) => c.daira?.nom_latin).filter(Boolean))].join(' ; ')],
    ['COM', 1, communes.map((c) => c.nom_latin).join(' ; ')], ['VILL', 1, f.village || ''], ['ADRS', 1, f.adresse || ''],
    ['COOR', 1, coord.join(' ; ')], ['ZONE', 2, fr(f.zones)],
    // 4. Mesures juridiques
    ['BDDN', 1, f.inscription_nationale ? `inscrit dans la banque de données nationale${f.annee_nationale ? ` (${f.annee_nationale})` : ''}` : 'non inscrit dans la banque de données nationale'],
    ['UNES', 2, f.unesco === 'non' ? 'non inscrit sur une liste du PCI de l’UNESCO' : `inscrit : ${libelle(R.INSCRIPTIONS_UNESCO, f.unesco)}${f.annee_unesco ? ` (${f.annee_unesco})` : ''}`],
    ['DETEN', 2, f.detenteurs || ''],
    // 5. Identification
    ['DESC', 1, fr(f.description)], ['HIST', 1, [fr(f.histoire), fr(f.recits) ? `Récit mythique : ${fr(f.recits)}` : ''].filter(Boolean).join('\n')],
    ['LANG', 2, libelles(R.LANGUES_PRATIQUE, f.langues)], ['TRANS', 2, fr(f.transmission)], ['RITE', 2, fr(f.acces_coutumier)],
    // 6. Personnes et organisations
    ['GROUP', 1, fr(f.communautes)], ['PRAT', 2, f.praticiens || ''], ['ASSO', 2, f.associations || ''],
    // 7. Viabilité et sauvegarde
    ['ETAT', 1, libelle(R.ETATS, f.etat) || ''], ['CHANG', 2, fr(f.changements)],
    ['MENP', 2, libelles(R.MENACES_PRATIQUE, f.menaces_pratique)], ['MENV', 2, libelles(R.MENACES_TRANSMISSION, f.menaces_transmission)],
    ['SAUV', 2, fr(f.sauvegarde)],
    // 8. Importance
    ['JIMP', 2, [libelles(R.IMPORTANCES, f.importances), fr(f.importance_precisions)].filter(Boolean).join(' — ')],
    // 9. Documentation
    ['BIBLIO', 1, sourcesTxt], ['DOC', 2, (f.documents_figures || []).map((d, i) => `DF${String(i + 1).padStart(2, '0')} ${d.legende || ''} ${d.source ? `© ${d.source}` : ''}`.trim()).join('\n')],
    ['PARCO', 1, libelles(R.PARTICIPATIONS, f.participation)],
    ['CONCO', 2, f.consentement ? `${libelle(R.CONSENTEMENTS, f.consentement)}${f.consentement_de ? ` (${f.consentement_de})` : ''}` : ''],
    ['RESTR', 2, libelle(R.RESTRICTIONS, f.restriction)], ['PERES', 2, f.personnes_ressources || ''],
    // 10. Photographies et audiovisuel
    ['PHOT', 1, (f.photos || []).slice(0, 3).map(photoTxt).join(' ; ')],
    ['APHOT', 1, (f.photos || []).slice(3).map((p, i) => photoTxt(p, i + 3)).join(' ; ')],
    ['PLAN', 2, coord.length ? 'Carte interactive Tala DZ (coordonnées ci-dessus)' : ''],
    ['AUDIO', 2, (f.audiovisuels || []).map((a) => [a.auteur?.toUpperCase(), a.titre, a.type.toUpperCase(), a.annee, a.langue ? libelle(R.LANGUES_PRATIQUE, a.langue) : '', a.precision].filter(Boolean).join(', ')).join('\n')],
    // 11. Gestion
    ['OBS', 1, f.observations || ''], ['RFICH', 1, await nomUser(models, f.id_redacteur)], ['DFICH', 1, jjmmaaaa(f.createdAt)],
    ['INST', 1, 'Tala DZ (taladz.com)'],
    ['PVALI', 1, f.pre_valide_le ? `${f.pre_validation_institution || await nomUser(models, f.pre_valide_par)} (${jjmmaaaa(f.pre_valide_le)})` : ''],
    ['VALI', 1, f.valide_le ? `${await nomUser(models, f.valide_par)} (${jjmmaaaa(f.valide_le)})` : ''],
    ['WEB', 1, jjmmaaaa(f.publie_le)], ['DMAJ', 1, `${await nomUser(models, f.id_dernier_editeur)}, ${jjmmaaaa(f.updatedAt)}`],
  ];
  const niv = Number(niveau) === 1 ? 1 : 2;
  return {
    niveau: niv, id_element: f.id_element, completude: f.completude,
    champs: champs.filter(([, n]) => n <= niv).map(([code, , valeur]) => ({ code, valeur: valeur || '' })),
  };
}

/** Référentiel pour le site : thésaurus et listes fermées */
function referentiel() {
  return {
    rapports: R.RAPPORTS, unites_etude: R.UNITES_ETUDE, domaines: R.DOMAINES, inscriptions_unesco: R.INSCRIPTIONS_UNESCO,
    langues: R.LANGUES_PRATIQUE, variantes_tamazight: R.VARIANTES_TAMAZIGHT, etats: R.ETATS, menaces_pratique: R.MENACES_PRATIQUE,
    menaces_transmission: R.MENACES_TRANSMISSION, importances: R.IMPORTANCES, participations: R.PARTICIPATIONS,
    consentements: R.CONSENTEMENTS, restrictions: R.RESTRICTIONS, types_sources: R.TYPES_SOURCES, statuts: R.STATUTS,
  };
}

module.exports = {
  referentiel, liste, noms, fiche, apercu, parCible, creer, modifier, changerStatut, supprimer, chercherCibles, ficheMinistere,
  nettoyer, nettoyerLiens, completude, refusPublication, elementPath, PUBLIC_PV: PUBLIC,
};
