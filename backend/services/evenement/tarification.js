/**
 * Tarif d'un événement : gratuit, payant (un prix par personne) ou selon le profil du participant
 * (un prix par profil, pour tout l'événement, avec une réduction possible pour une présence partielle).
 *
 * evenement.tarification = {
 *   mode: 'gratuit' | 'payant' | 'profil',
 *   prix_eur?: 30,                                                              // mode 'payant', facultatif
 *   profils?: [{ valeur: 'Étudiant', label: { fr, ar, en }, prix: 2000, prix_eur?: 30 }],   // mode 'profil'
 *   partiel_pourcent?: 70                                                       // mode 'profil', facultatif
 * }
 * prix_eur : prix pour une personne qui réside à l'étranger, fixé par l'organisateur (pas une
 * conversion). Dès qu'il y en a un, le formulaire demande « Vous résidez : en Algérie / à l'étranger ». 
 * evenement.tarif reste le prix affiché dans les listes : 0 (gratuit), le prix (payant) ou le plus
 * petit prix des profils. Les anciens événements (tarification vide) se lisent depuis tarif.
 *
 * Le montant d'une inscription est toujours calculé ici, à partir des réponses enregistrées :
 * le participant ne choisit pas son prix.
 */

const { texteLisible } = require('../../helpers/i18n');

const MODES = ['gratuit', 'payant', 'profil'];
const PRIX_MAX = 10000000;
const PRIX_EUR_MAX = 100000;

/** Question « Vous résidez » : posée quand un prix en euros existe */
const RESIDENCE = { cle: 'residence', algerie: 'algerie', etranger: 'etranger' };
const PROFILS_MAX = 20;

/** Profils proposés quand le formulaire du type d'événement ne demande pas le profil */
const PROFILS_DEFAUT = [
  { valeur: 'Étudiant', label: { fr: 'Étudiant', ar: 'طالب', en: 'Student' } },
  { valeur: 'Professionnel', label: { fr: 'Professionnel', ar: 'مهني', en: 'Professional' } },
  { valeur: 'Retraité', label: { fr: 'Retraité', ar: 'متقاعد', en: 'Retired' } },
  { valeur: 'Bénévole', label: { fr: 'Bénévole', ar: 'متطوع', en: 'Volunteer' } }
];

/** Question « présence » d'un formulaire (chantier-école) : une présence « Partielle » paie une part du prix */
const PRESENCE = { cle: 'presence', valeur: 'Partielle' };

/**
 * Profil « Autre » : il paie au moins le prix professionnel (« Artisan ou professionnel » du
 * chantier-école, « Professionnel » sinon). Vide, ou plus bas, c'est ce prix ; sans profil
 * professionnel, un prix vide reste à convenir avec l'organisateur.
 */
const PROFIL_AUTRE = 'Autre';
const PROFILS_PROFESSIONNELS = ['Artisan ou professionnel', 'Professionnel'];

const lireJson = (v) => {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return undefined; }
};

const nombre = (v) => {
  if (v === '' || v === null || v === undefined) return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

const texteLabel = (label) => {
  if (!label) return '';
  return texteLisible(label).trim();
};

const sansPrix = (prix) => prix === '' || prix === null || prix === undefined;

/** Prix réellement payé pour un profil (null : à convenir) */
function prixDuProfil(profils, profil) {
  if (!profil) return null;
  const prix = sansPrix(profil.prix) ? null : Number(profil.prix);
  if (profil.valeur !== PROFIL_AUTRE) return prix;
  const reference = (profils || []).find(p => PROFILS_PROFESSIONNELS.includes(p.valeur) && !sansPrix(p.prix));
  if (!reference) return prix;
  return Math.max(prix ?? 0, Number(reference.prix));
}

/** Prix en euros saisi : null s'il est vide ; NaN s'il est invalide */
const prixEur = (v) => {
  if (sansPrix(v)) return null;
  const n = nombre(v);
  return n > 0 && n <= PRIX_EUR_MAX ? Math.round(n * 100) / 100 : NaN;
};

/** Prix en euros réellement payé pour un profil (« Autre » : au moins celui du profil professionnel) */
function prixEurDuProfil(profils, profil) {
  if (!profil) return null;
  const prix = sansPrix(profil.prix_eur) ? null : Number(profil.prix_eur);
  if (profil.valeur !== PROFIL_AUTRE) return prix;
  const reference = (profils || []).find(p => PROFILS_PROFESSIONNELS.includes(p.valeur) && !sansPrix(p.prix_eur));
  if (!reference) return prix;
  return Math.max(prix ?? 0, Number(reference.prix_eur));
}

/** L'organisateur a-t-il fixé au moins un prix pour l'étranger ? */
function aPrixEtranger(tarification) {
  if (tarification?.mode === 'payant') return !sansPrix(tarification.prix_eur);
  if (tarification?.mode === 'profil') return (tarification.profils || []).some(p => !sansPrix(p.prix_eur));
  return false;
}

/**
 * Lit la tarification envoyée par le formulaire de l'événement.
 * @returns {{ tarification: object, tarif: number } | { erreur: string } | null} null = rien envoyé
 */
function lireTarification(brut, tarifBrut) {
  const t = lireJson(brut);
  if (t === undefined || t === null || t === '') return null;
  if (typeof t !== 'object' || !MODES.includes(t.mode)) return { erreur: 'Choisissez le tarif : gratuit, payant ou selon le profil' };

  if (t.mode === 'gratuit') return { tarification: { mode: 'gratuit' }, tarif: 0 };

  if (t.mode === 'payant') {
    const prix = nombre(t.prix ?? tarifBrut);
    if (!(prix > 0) || prix > PRIX_MAX) return { erreur: 'Indiquez le prix de l\'événement' };
    const eur = prixEur(t.prix_eur);
    if (Number.isNaN(eur)) return { erreur: `Prix pour l’étranger : de 0,01 à ${PRIX_EUR_MAX} €` };
    return { tarification: { mode: 'payant', ...(eur !== null ? { prix_eur: eur } : {}) }, tarif: prix };
  }

  // Selon le profil
  if (!Array.isArray(t.profils) || t.profils.length === 0 || t.profils.length > PROFILS_MAX) {
    return { erreur: 'Indiquez au moins un profil et son prix' };
  }
  const profils = [];
  for (const p of t.profils) {
    const valeur = String(p?.valeur ?? texteLabel(p?.label)).trim().slice(0, 80);
    const vide = p?.prix === '' || p?.prix === null || p?.prix === undefined;
    const prix = vide && valeur === PROFIL_AUTRE ? null : nombre(p?.prix);
    if (!valeur) return { erreur: 'Chaque profil doit avoir un nom' };
    if (prix !== null && (!(prix >= 0) || prix > PRIX_MAX)) return { erreur: `Indiquez le prix du profil « ${valeur} »` };
    if (profils.some(x => x.valeur === valeur)) return { erreur: `Le profil « ${valeur} » est en double` };
    const label = p?.label && typeof p.label === 'object' ? p.label : { fr: valeur };
    const eur = prixEur(p?.prix_eur);
    if (Number.isNaN(eur)) return { erreur: `Prix pour l’étranger du profil « ${valeur} » : de 0,01 à ${PRIX_EUR_MAX} €` };
    profils.push({ valeur, label, prix, ...(eur !== null ? { prix_eur: eur } : {}) });
  }
  let partiel = null;
  if (t.partiel_pourcent !== undefined && t.partiel_pourcent !== null && t.partiel_pourcent !== '') {
    partiel = nombre(t.partiel_pourcent);
    if (!Number.isInteger(partiel) || partiel < 1 || partiel > 100) return { erreur: 'La part payée pour une présence partielle va de 1 à 100 %' };
  }
  // Prix affiché dans les listes : le plus bas des prix payés (un « Autre » à convenir n'en a pas)
  const connus = profils.map(p => prixDuProfil(profils, p)).filter(x => x !== null);
  return {
    tarification: { mode: 'profil', profils, ...(partiel ? { partiel_pourcent: partiel } : {}) },
    tarif: connus.length ? Math.min(...connus) : 0
  };
}

/** Tarification d'un événement, y compris des anciens (sans tarification : lue depuis tarif) */
function tarificationDe(evenement) {
  const t = lireJson(evenement?.tarification);
  if (t && MODES.includes(t.mode)) return t;
  return Number(evenement?.tarif) > 0 ? { mode: 'payant' } : { mode: 'gratuit' };
}

const aQuestionProfil = (config) =>
  !!config?.sections?.some(s => (s.champs || []).some(c => c.cle === 'profil'));

const aQuestion = (config, cle) =>
  !!config?.sections?.some(s => (s.champs || []).some(c => c.cle === cle));

/** Question « Vous résidez » (prix en dinars ou en euros) */
const CHAMP_RESIDENCE = {
  cle: RESIDENCE.cle, type: 'choix', requis: true,
  label: { fr: 'Où résidez-vous ?', ar: 'أين تقيمون؟', en: 'Where do you live?' },
  options: [
    { valeur: RESIDENCE.algerie, label: { fr: 'En Algérie (prix en dinars)', ar: 'في الجزائر (السعر بالدينار)', en: 'In Algeria (price in dinars)' } },
    { valeur: RESIDENCE.etranger, label: { fr: 'À l’étranger (prix en euros)', ar: 'خارج الجزائر (السعر باليورو)', en: 'Abroad (price in euros)' } }
  ]
};

/**
 * Formulaire d'inscription réellement posé : celui du type d'événement, plus la question
 * « Vous êtes » quand le tarif dépend du profil et que le formulaire ne la pose pas, et
 * « Vous résidez » quand un prix pour l'étranger existe.
 */
function configAvecProfil(config, tarification) {
  const champs = [];
  if (tarification?.mode === 'profil' && !aQuestionProfil(config)) {
    champs.push({
      cle: 'profil', type: 'choix', requis: true,
      label: { fr: 'Vous êtes', ar: 'صفتكم', en: 'You are' },
      options: (tarification.profils || []).map(p => ({ valeur: p.valeur, label: p.label || { fr: p.valeur } }))
    });
  }
  if (aPrixEtranger(tarification) && !aQuestion(config, RESIDENCE.cle)) champs.push(CHAMP_RESIDENCE);
  if (!champs.length) return config || null;
  // Seule la résidence est demandée (prix unique) : titre à part, « Votre profil » serait trompeur
  const titre = champs.some(c => c.cle === 'profil')
    ? { fr: 'Votre profil', ar: 'صفتكم', en: 'Your profile' }
    : { fr: 'Votre lieu de résidence', ar: 'مكان الإقامة', en: 'Where you live' };
  const section = { titre, champs };
  if (!config || !Array.isArray(config.sections) || !config.sections.length) {
    // Le formulaire de base (nombre de personnes, commentaire) reste posé à côté
    return { version: 1, remplace_formulaire_base: false, sections: [section] };
  }
  return { ...config, sections: [section, ...config.sections] };
}

/**
 * Montant dû pour une inscription (DA), d'après la tarification et les réponses enregistrées.
 * null : montant inconnu (profil sans prix) ; 0 : gratuit.
 */
function montantInscription(evenement, reponses = {}) {
  const t = tarificationDe(evenement);
  const personnes = Number.isInteger(reponses?.nombre_personnes) && reponses.nombre_personnes > 1 ? reponses.nombre_personnes : 1;
  if (t.mode === 'gratuit') return 0;
  if (t.mode === 'payant') return Math.round(Number(evenement.tarif) * personnes * 100) / 100;

  const profil = (t.profils || []).find(p => p.valeur === reponses?.profil);
  // Profil inconnu, ou « Autre » sans prix ni prix étudiant : à convenir avec l'organisateur
  let prix = prixDuProfil(t.profils, profil);
  if (prix === null) return null;
  if (t.partiel_pourcent && reponses?.[PRESENCE.cle] === PRESENCE.valeur) prix = prix * t.partiel_pourcent / 100;
  return Math.round(prix * personnes * 100) / 100;
}

/**
 * Montant dû et sa devise : en euros quand la personne réside à l'étranger et que l'organisateur a
 * fixé un prix pour l'étranger (pour son profil) ; sinon en dinars, comme avant.
 * @returns {{ montant: number|null, devise: 'DZD'|'EUR' }}
 */
function montantEtDevise(evenement, reponses = {}) {
  const t = tarificationDe(evenement);
  const dzd = { montant: montantInscription(evenement, reponses), devise: 'DZD' };
  if (reponses?.[RESIDENCE.cle] !== RESIDENCE.etranger || !aPrixEtranger(t)) return dzd;
  const personnes = Number.isInteger(reponses?.nombre_personnes) && reponses.nombre_personnes > 1 ? reponses.nombre_personnes : 1;
  let prix = null;
  if (t.mode === 'payant') prix = sansPrix(t.prix_eur) ? null : Number(t.prix_eur);
  if (t.mode === 'profil') {
    const profil = (t.profils || []).find(p => p.valeur === reponses?.profil);
    if (!profil) return dzd;
    // Profil gratuit (0 DA) : gratuit pour tout le monde, pas « à convenir en euros »
    if (prixDuProfil(t.profils, profil) === 0) return { montant: 0, devise: 'DZD' };
    prix = prixEurDuProfil(t.profils, profil);
    if (prix !== null && t.partiel_pourcent && reponses?.[PRESENCE.cle] === PRESENCE.valeur) prix = prix * t.partiel_pourcent / 100;
  }
  // Pas de prix pour l'étranger sur ce profil : à convenir avec l'organisateur, en euros
  if (prix === null) return { montant: null, devise: 'EUR' };
  return { montant: Math.round(prix * personnes * 100) / 100, devise: 'EUR' };
}

module.exports = { MODES, PROFILS_DEFAUT, PRESENCE, RESIDENCE, PROFIL_AUTRE, PROFILS_PROFESSIONNELS, prixDuProfil, prixEurDuProfil, aPrixEtranger, lireTarification, tarificationDe, configAvecProfil, montantInscription, montantEtDevise };
