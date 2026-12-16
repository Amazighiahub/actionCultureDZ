/**
 * Formulaire d'inscription propre à un événement (evenement.config_inscription), créé par l'organisateur
 * (demande de la responsable, 2026-12-16 : « chaque événement a son propre formulaire »).
 *
 * - Sans formulaire propre, l'événement garde celui de son type (type_evenement.config_inscription),
 *   ou le formulaire de base (nombre de personnes + commentaire) : rien ne change pour les anciens.
 * - Le formulaire envoyé par l'organisateur est entièrement réécrit ici : seuls les types de questions
 *   connus, des textes de longueur bornée, des clés propres ; tout le reste est ignoré.
 * - Les questions qui servent au prix (« Vous êtes », « Présence ») ne se modifient pas : elles ne
 *   viennent que du formulaire du type, recopiées telles quelles. « Vous résidez », le nombre de
 *   personnes et le commentaire sont posés par le site lui-même.
 * - Une question retirée alors que des personnes y ont peut-être répondu est gardée dans `archive` :
 *   ses réponses restent dans le tableau des participants.
 */

const { listerChamps } = require('./formulaireInscription');

const TYPES = ['texte', 'texte_long', 'email', 'tel', 'nombre', 'choix', 'choix_multiple', 'accord'];
const TYPES_A_CHOIX = ['choix', 'choix_multiple'];
const LANGUES = ['fr', 'ar', 'en', 'tz-ltn', 'tz-tfng'];

/** Questions liées au prix : seulement celles du formulaire du type, inchangées */
const CLES_DU_TYPE = ['profil', 'presence'];
/** Posées par le site (prix pour l'étranger, formulaire de base) : jamais dans le formulaire propre */
const CLES_RESERVEES = ['residence', 'nombre_personnes', 'commentaire'];

const LIMITES = {
  sections: 10,
  champs: 40,
  options: 30,
  libelle: 300,
  titre: 150,
  aide: 200,
  valeur: 80,
  archive: 100,
  json: 100000,
  nombre: 1000000
};

const CLE_RE = /^[a-z][a-z0-9_]{0,39}$/;

// Caractères de contrôle retirés (sauf rien : les libellés tiennent sur une ligne)
const CONTROLE_RE = /[\u0000-\u001F\u007F]/g;
const propre = (v, max) => (typeof v === 'string' ? v.replace(CONTROLE_RE, ' ').trim().slice(0, max) : '');

/** Libellé multilingue { fr, ar, en… } ; une chaîne seule vaut pour le français. null si vide */
function lireLibelle(brut, max) {
  if (typeof brut === 'string') {
    const t = propre(brut, max);
    return t ? { fr: t } : null;
  }
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null;
  const libelle = {};
  for (const langue of LANGUES) {
    const t = propre(brut[langue], max);
    if (t) libelle[langue] = t;
  }
  return Object.keys(libelle).length ? libelle : null;
}

const premierTexte = (libelle) => (libelle ? (libelle.fr || libelle.ar || libelle.en || Object.values(libelle)[0] || '') : '');

const lireJson = (v) => {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return undefined; }
};

const estConfig = (config) => !!config && typeof config === 'object' && Array.isArray(config.sections)
  && config.sections.some(s => Array.isArray(s?.champs) && s.champs.length);

/**
 * Formulaire réellement posé pour un événement : le sien s'il en a un, sinon celui du type.
 * `configType` : formulaire du type déjà lu (sinon pris dans evenement.TypeEvenement).
 */
function configDeLEvenement(evenement, configType) {
  const propreConfig = lireJson(evenement?.config_inscription);
  if (estConfig(propreConfig)) {
    // L'archive ne fait pas partie du formulaire posé
    const { archive, ...config } = propreConfig;
    return config;
  }
  const type = configType !== undefined ? configType : evenement?.TypeEvenement?.config_inscription;
  return estConfig(type) ? type : null;
}

/** Questions retirées du formulaire, gardées pour le tableau des participants */
function archiveDe(evenement) {
  const config = lireJson(evenement?.config_inscription);
  return Array.isArray(config?.archive) ? config.archive : [];
}

/**
 * Formulaire posé + questions retirées (dans une dernière partie), pour relire les réponses déjà reçues
 * (tableau des participants, fiche d'un participant). Jamais pour vérifier une inscription.
 */
function configPourLecture(config, evenement) {
  const poses = new Set(listerChamps(config).map(c => c.cle));
  const retirees = archiveDe(evenement).filter(c => !poses.has(c.cle));
  if (!retirees.length) return config;
  const section = {
    titre: { fr: 'Questions retirées du formulaire', ar: 'أسئلة حُذفت من الاستمارة', en: 'Questions removed from the form' },
    champs: retirees
  };
  return { ...(config || { version: 1, remplace_formulaire_base: false }), sections: [...(config?.sections || []), section] };
}

function lireOptions(brutes) {
  if (!Array.isArray(brutes)) return null;
  const options = [];
  for (const o of brutes.slice(0, LIMITES.options)) {
    const label = lireLibelle(o?.label ?? o?.valeur, LIMITES.libelle);
    const valeur = propre(typeof o?.valeur === 'string' ? o.valeur : premierTexte(label), LIMITES.valeur);
    if (!valeur || options.some(x => x.valeur === valeur)) continue;
    options.push({ valeur, label: label || { fr: valeur } });
  }
  return options.length ? options : null;
}

const entier = (v) => {
  if (v === '' || v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isInteger(n) && Math.abs(n) <= LIMITES.nombre ? n : undefined;
};

/** Une question envoyée par l'organisateur, réécrite ; null si elle est inutilisable */
function lireChamp(brut, cle) {
  if (!brut || typeof brut !== 'object' || !TYPES.includes(brut.type)) return null;
  const label = lireLibelle(brut.label, LIMITES.libelle);
  if (!label) return null;
  const champ = { cle, type: brut.type, label };
  if (brut.requis === true) champ.requis = true;

  if (TYPES_A_CHOIX.includes(brut.type)) {
    const options = lireOptions(brut.options);
    if (!options) return null;
    champ.options = options;
  }
  if (brut.type === 'nombre') {
    const min = entier(brut.min);
    const max = entier(brut.max);
    if (min !== undefined) champ.min = min;
    if (max !== undefined && (min === undefined || max >= min)) champ.max = max;
  }
  if (['texte', 'texte_long', 'email', 'tel', 'nombre'].includes(brut.type)) {
    const aide = lireLibelle(brut.placeholder, LIMITES.aide);
    if (aide) champ.placeholder = aide;
  }
  if (brut.type === 'tel' && brut.prerempli === 'telephone') champ.prerempli = 'telephone';
  return champ;
}

/** Une condition ne tient que si elle porte sur une question à choix déjà posée, et l'un de ses choix */
function lireCondition(brute, precedents) {
  if (!brute || typeof brute !== 'object') return null;
  const source = precedents.find(c => c.cle === brute.cle && TYPES_A_CHOIX.includes(c.type));
  if (!source || !(source.options || []).some(o => o.valeur === brute.valeur)) return null;
  return { cle: source.cle, valeur: brute.valeur };
}

/**
 * Questions retirées : gardées (sans doublon, les plus récentes d'abord) pour le tableau des participants.
 * `poses` : questions du formulaire désormais posé.
 */
function calculerArchive(poses, anciennementPose, ancienneConfig) {
  const clesPosees = new Set((poses || []).map(c => c.cle));
  const archive = [];
  const ajouter = (c) => {
    if (!c?.cle || clesPosees.has(c.cle) || archive.some(a => a.cle === c.cle)) return;
    archive.push({ cle: c.cle, type: c.type, label: c.label });
  };
  listerChamps(anciennementPose).forEach(ajouter);
  (Array.isArray(ancienneConfig?.archive) ? ancienneConfig.archive : []).forEach(ajouter);
  return archive.slice(0, LIMITES.archive);
}

/**
 * Lit le formulaire envoyé par l'organisateur.
 * @param {*} brut config_inscription reçue (objet ou JSON) ; null / 'null' / '' : revenir au formulaire du type
 * @param {object|null} configType formulaire du type d'événement (questions liées au prix)
 * @param {object|null} ancienneConfig formulaire propre enregistré avant (pour l'archive)
 * @param {object|null} anciennementPose formulaire posé avant la modification (propre ou du type)
 * @returns {undefined | { config: object|null } | { erreur: string }} undefined = rien envoyé
 */
function lireFormulaireEvenement(brut, { configType = null, ancienneConfig = null, anciennementPose = null } = {}) {
  if (brut === undefined) return undefined;
  ancienneConfig = lireJson(ancienneConfig) ?? null;
  if (brut === null || brut === '' || brut === 'null') {
    // Retour au formulaire du type : les questions propres retirées restent lisibles dans le tableau
    const archive = calculerArchive(listerChamps(configType), anciennementPose, ancienneConfig);
    return { config: archive.length ? { version: 1, sections: [], archive } : null };
  }
  if (typeof brut === 'string' && brut.length > LIMITES.json) {
    return { erreur: 'Le formulaire d’inscription est trop long' };
  }
  const config = lireJson(brut);
  if (!config || typeof config !== 'object' || !Array.isArray(config.sections)) {
    return { erreur: 'Formulaire d’inscription illisible' };
  }
  if (config.sections.length > LIMITES.sections) {
    return { erreur: `Le formulaire d’inscription a ${LIMITES.sections} parties au plus` };
  }

  const duType = new Map(listerChamps(configType).filter(c => CLES_DU_TYPE.includes(c.cle)).map(c => [c.cle, c]));
  const poses = [];
  const sections = [];
  let compteur = 0;
  const cleLibre = () => {
    let cle;
    do { compteur += 1; cle = `q${compteur}`; } while (poses.some(c => c.cle === cle));
    return cle;
  };

  for (const s of config.sections) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.champs)) continue;
    const champs = [];
    for (const brutChamp of s.champs) {
      if (poses.length >= LIMITES.champs) {
        return { erreur: `Le formulaire d’inscription a ${LIMITES.champs} questions au plus` };
      }
      const cleDemandee = typeof brutChamp?.cle === 'string' ? brutChamp.cle : '';
      if (CLES_RESERVEES.includes(cleDemandee)) continue;
      let champ;
      if (CLES_DU_TYPE.includes(cleDemandee)) {
        // Recopiée du type telle quelle (le prix en dépend) ; absente du type : ignorée
        const original = duType.get(cleDemandee);
        if (!original || poses.some(c => c.cle === cleDemandee)) continue;
        champ = JSON.parse(JSON.stringify(original));
      } else {
        const cle = CLE_RE.test(cleDemandee) && !poses.some(c => c.cle === cleDemandee) ? cleDemandee : cleLibre();
        champ = lireChamp(brutChamp, cle);
        if (!champ) continue;
      }
      const condition = lireCondition(champ.condition ?? brutChamp?.condition, poses);
      if (condition) champ.condition = condition;
      else delete champ.condition;
      champs.push(champ);
      poses.push(champ);
    }
    if (!champs.length) continue;
    const section = { champs };
    const titre = lireLibelle(s.titre, LIMITES.titre);
    if (titre) section.titre = titre;
    sections.push(section);
  }

  if (!sections.length) return { erreur: 'Ajoutez au moins une question au formulaire d’inscription' };

  const resultat = { version: 1, remplace_formulaire_base: config.remplace_formulaire_base === true, sections };

  const archive = calculerArchive(poses, anciennementPose, ancienneConfig);
  if (archive.length) resultat.archive = archive;

  return { config: resultat };
}

module.exports = {
  TYPES,
  LIMITES,
  CLES_DU_TYPE,
  CLES_RESERVEES,
  configDeLEvenement,
  archiveDe,
  configPourLecture,
  lireFormulaireEvenement
};
