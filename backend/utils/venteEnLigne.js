/**
 * Vente d'une œuvre (livre, œuvre d'art, artisanat) : prix pour l'étranger en euros, liens d'achat
 * vers d'autres sites (Amazon, site de l'éditeur, librairie…) et commande sur Tala DZ ou non.
 * Ces valeurs sont saisies par la personne qui a ajouté l'œuvre. Une erreur → AppError 400.
 */
const AppError = require('./appError');

const PRIX_EUR_MAX = 100000;
const LIENS_MAX = 5;

/** Prix en euros : null (vide) ou un nombre de 0,01 à 100 000 */
function lirePrixEur(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > PRIX_EUR_MAX) {
    throw AppError.badRequest(`Prix pour l’étranger : de 0,01 à ${PRIX_EUR_MAX} €`);
  }
  return Math.round(n * 100) / 100;
}

/**
 * Liens d'achat : null (aucun) ou [{ libelle, url }], 5 au plus. Adresse https vérifiée (pas
 * d'imitation de Tala DZ, pas de nom de domaine trompeur), nom court.
 */
function lireLiensAchat(v) {
  if (v === undefined || v === null || v === '') return null;
  let liste = v;
  if (typeof liste === 'string') {
    try { liste = JSON.parse(liste); } catch { throw AppError.badRequest('Liens d’achat invalides'); }
  }
  if (!Array.isArray(liste)) throw AppError.badRequest('Liens d’achat invalides');
  // Lignes laissées vides dans le formulaire : ignorées
  liste = liste.filter((l) => l && (String(l.url || '').trim() || String(l.libelle || '').trim()));
  if (liste.length > LIENS_MAX) throw AppError.badRequest(`${LIENS_MAX} liens d’achat au plus`);
  const { lienPaiement, imiteTala } = require('../services/paiementDirect');
  const vus = new Set();
  const liens = liste.map((l) => {
    const url = String(l.url || '').trim();
    const libelle = String(l.libelle || '').trim().slice(0, 60);
    if (!url) throw AppError.badRequest('Lien d’achat : indiquez l’adresse du site');
    // Tala DZ ne vend rien par ces liens : un nom qui l'imite tromperait les acheteurs
    if (libelle && imiteTala(libelle, { nomSeul: true })) {
      throw AppError.badRequest('Lien d’achat : le nom de Tala DZ ne peut pas y figurer.');
    }
    if (url.length > 500) throw AppError.badRequest('Lien d’achat : adresse trop longue');
    lienPaiement(url, 'Lien d’achat');
    if (vus.has(url)) throw AppError.badRequest('Lien d’achat en double');
    vus.add(url);
    return { libelle: libelle || null, url };
  });
  return liens.length ? liens : null;
}

/** Commande sur Tala DZ : vrai par défaut ; faux = seulement les liens d'achat */
const lireVenteSurSite = (v) => !(v === false || v === 'false' || v === 0 || v === '0');

/**
 * Lit les champs de vente présents dans `data` (les absents ne sont pas touchés).
 * @returns {object} champs à enregistrer sur l'œuvre
 */
function champsVente(data = {}) {
  const r = {};
  if (data.prix_eur !== undefined) r.prix_eur = lirePrixEur(data.prix_eur);
  if (data.liens_achat !== undefined) r.liens_achat = lireLiensAchat(data.liens_achat);
  if (data.vente_sur_site !== undefined) r.vente_sur_site = lireVenteSurSite(data.vente_sur_site);
  return r;
}

module.exports = { lirePrixEur, lireLiensAchat, lireVenteSurSite, champsVente, PRIX_EUR_MAX, LIENS_MAX };
