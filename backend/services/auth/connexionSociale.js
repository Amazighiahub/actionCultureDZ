/**
 * Connexion avec Google ou Facebook (2026-12-05, demande de la responsable).
 *
 * Le site reçoit du fournisseur une preuve d'identité et la transmet au serveur, qui la vérifie lui-même :
 * - Google : jeton d'identité (JWT RS256) vérifié avec les clés publiques de Google (signature, émetteur,
 *   destinataire = notre identifiant client, expiration). Aucune clé secrète nécessaire.
 * - Facebook : jeton d'accès vérifié par Facebook (debug_token, avec la clé secrète de l'application), puis
 *   lecture du profil (avec appsecret_proof). Le jeton doit avoir été émis pour NOTRE application.
 *
 * Réglages du serveur (.env) : GOOGLE_CLIENT_ID ; FACEBOOK_APP_ID et FACEBOOK_APP_SECRET. Sans réglage, le
 * fournisseur est simplement absent (boutons cachés, route refusée).
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const AppError = require('../../utils/appError');

const DELAI_MS = 8000;
const CERTS_GOOGLE = 'https://www.googleapis.com/oauth2/v3/certs';
const EMETTEURS_GOOGLE = ['accounts.google.com', 'https://accounts.google.com'];
const GRAPH = 'https://graph.facebook.com/v19.0';

const reglages = () => ({
  google: (process.env.GOOGLE_CLIENT_ID || '').trim() || null,
  facebookId: (process.env.FACEBOOK_APP_ID || '').trim() || null,
  facebookSecret: (process.env.FACEBOOK_APP_SECRET || '').trim() || null,
});

/** Identifiants publics des boutons (le secret Facebook n'en sort jamais) */
function configPublique() {
  const r = reglages();
  return { google: r.google, facebook: r.facebookId && r.facebookSecret ? r.facebookId : null };
}

const refus = () => AppError.unauthorized('Connexion refusée par le fournisseur, veuillez réessayer', 'JETON_SOCIAL_INVALIDE');
const indisponible = () => new AppError('Service de connexion momentanément indisponible, réessayez plus tard', 503, 'FOURNISSEUR_INDISPONIBLE');

async function lireJson(url, options = {}) {
  let rep;
  try {
    rep = await fetch(url, { ...options, signal: AbortSignal.timeout(DELAI_MS) });
  } catch {
    throw indisponible();
  }
  let corps = null;
  try { corps = await rep.json(); } catch { /* corps vide ou illisible */ }
  return { ok: rep.ok, status: rep.status, corps, cacheControl: rep.headers.get('cache-control') || '' };
}

// Clés publiques de Google, gardées le temps indiqué par Google (max-age), une heure au plus.
// Un faux jeton (« kid » inventé) ne déclenche plus un appel à Google à chaque fois (audit V14 S2) :
// un téléchargement par minute au plus, partagé par les demandes simultanées.
const PAUSE_TELECHARGEMENT_MS = 60 * 1000;
let cles = { parKid: new Map(), expire: 0 };
let dernierEssai = 0;
let enCours = null;

function telechargerCles() {
  if (!enCours) {
    dernierEssai = Date.now();
    enCours = (async () => {
      const { ok, corps, cacheControl } = await lireJson(CERTS_GOOGLE);
      if (!ok || !Array.isArray(corps?.keys)) throw indisponible();
      const parKid = new Map();
      for (const k of corps.keys) {
        try { parKid.set(k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })); } catch { /* clé illisible ignorée */ }
      }
      const age = Number(/max-age=(\d+)/.exec(cacheControl)?.[1]) || 3600;
      cles = { parKid, expire: Date.now() + Math.min(age, 3600) * 1000 };
    })().finally(() => { enCours = null; });
  }
  return enCours;
}

async function cleGoogle(kid) {
  const perime = Date.now() > cles.expire;
  if (perime || !cles.parKid.has(kid)) {
    if (enCours) await enCours;
    else if (Date.now() - dernierEssai >= PAUSE_TELECHARGEMENT_MS) await telechargerCles();
    // Essai récent : clés périmées = Google n'a pas répondu, on ne réessaie pas tout de suite
    else if (perime) throw indisponible();
  }
  return cles.parKid.get(kid) || null;
}

const texte = (v, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Google ne fait autorité que sur ses propres adresses (audit V14 S1) : « email_verified » dit seulement que
 * l'adresse a été vérifiée un jour, à la création du compte Google. Une adresse d'entreprise ou d'un autre
 * fournisseur a pu changer de propriétaire depuis (ancien salarié, domaine racheté). Certifiée seulement si :
 * - @gmail.com ou @googlemail.com ;
 * - ou domaine géré par Google Workspace : le jeton porte alors « hd », égal au domaine de l'adresse.
 */
function adresseCertifieeParGoogle(email, p) {
  if (!email || !(p.email_verified === true || p.email_verified === 'true')) return false;
  const domaine = email.slice(email.lastIndexOf('@') + 1);
  if (domaine === 'gmail.com' || domaine === 'googlemail.com') return true;
  return typeof p.hd === 'string' && p.hd.toLowerCase() === domaine;
}

/** Google : jeton d'identité → profil vérifié */
async function verifierGoogle(jeton) {
  const { google } = reglages();
  if (!google) throw AppError.badRequest('Connexion avec Google non disponible', 'FOURNISSEUR_INACTIF');
  const entete = jwt.decode(jeton, { complete: true })?.header;
  if (!entete?.kid || entete.alg !== 'RS256') throw refus();
  const cle = await cleGoogle(entete.kid);
  if (!cle) throw refus();
  let p;
  try {
    p = jwt.verify(jeton, cle, { algorithms: ['RS256'], audience: google, issuer: EMETTEURS_GOOGLE });
  } catch {
    throw refus();
  }
  if (!p?.sub) throw refus();
  const email = texte(p.email, 255).toLowerCase() || null;
  return {
    fournisseur: 'google',
    id: String(p.sub).slice(0, 64),
    email,
    // Seule une adresse certifiée par Google peut relier un compte existant ou être considérée vérifiée
    emailVerifie: adresseCertifieeParGoogle(email, p),
    prenom: texte(p.given_name) || texte(p.name),
    nom: texte(p.family_name),
  };
}

/** Facebook : jeton d'accès → profil (adresse non garantie vérifiée par Facebook) */
async function verifierFacebook(jeton) {
  const { facebookId, facebookSecret } = reglages();
  if (!facebookId || !facebookSecret) throw AppError.badRequest('Connexion avec Facebook non disponible', 'FOURNISSEUR_INACTIF');
  // Forme impossible pour un jeton Facebook : refus sans appeler Facebook (audit V14 S2)
  if (!/^[A-Za-z0-9_.|-]+$/.test(jeton)) throw refus();
  const cleApp = `${facebookId}|${facebookSecret}`;
  const controle = await lireJson(`${GRAPH}/debug_token?${new URLSearchParams({ input_token: jeton, access_token: cleApp })}`);
  if (controle.status >= 500) throw indisponible();
  const d = controle.corps?.data;
  // Le jeton doit être valide ET émis pour notre application (sinon un jeton d'une autre application suffirait)
  if (!controle.ok || !d?.is_valid || String(d.app_id) !== facebookId || !d.user_id) throw refus();
  const preuve = crypto.createHmac('sha256', facebookSecret).update(jeton).digest('hex');
  const moi = await lireJson(`${GRAPH}/me?${new URLSearchParams({ fields: 'id,first_name,last_name,email', access_token: jeton, appsecret_proof: preuve })}`);
  if (moi.status >= 500) throw indisponible();
  if (!moi.ok || !moi.corps?.id || String(moi.corps.id) !== String(d.user_id)) throw refus();
  return {
    fournisseur: 'facebook',
    id: String(moi.corps.id).slice(0, 64),
    email: texte(moi.corps.email, 255).toLowerCase() || null,
    emailVerifie: false,
    prenom: texte(moi.corps.first_name),
    nom: texte(moi.corps.last_name),
  };
}

async function verifierJeton(fournisseur, jeton) {
  if (typeof jeton !== 'string' || jeton.length < 20 || jeton.length > 4096) throw refus();
  if (fournisseur === 'google') return verifierGoogle(jeton);
  if (fournisseur === 'facebook') return verifierFacebook(jeton);
  throw AppError.badRequest('Fournisseur de connexion inconnu', 'FOURNISSEUR_INCONNU');
}

/** Pour les tests : oublier les clés gardées */
function _viderCles() { cles = { parKid: new Map(), expire: 0 }; dernierEssai = 0; enCours = null; }

module.exports = { verifierJeton, configPublique, COLONNES: { google: 'google_id', facebook: 'facebook_id' }, _viderCles };
