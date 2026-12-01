/**
 * Cache Redis de la session utilisateur (lu par authMiddleware, TTL 15 min).
 * À invalider après tout changement de statut, de rôle ou de mot de passe,
 * sinon l'ancien état reste appliqué jusqu'à expiration du cache.
 */
const { getClient: getRedisClient } = require('./redisClient');
const logger = require('./logger');

const USER_SESSION_PREFIX = 'user:session:';

async function invalidateUserSession(userIds) {
  const ids = (Array.isArray(userIds) ? userIds : [userIds]).filter(id => id != null);
  const redis = getRedisClient();
  if (!redis || ids.length === 0) return;
  try {
    await redis.del(ids.map(id => `${USER_SESSION_PREFIX}${id}`));
  } catch (e) {
    logger.debug('Session cache invalidate skip:', e.message);
  }
}

/**
 * Connexions coupées (déconnexion d'un appareil, jeton volé détecté, limite d'appareils, mot de passe
 * changé…) : le jeton d'accès déjà remis reste signé et valable jusqu'à son expiration. Le numéro de
 * la connexion (`sid` du jeton) est donc noté ici le temps de vie d'un jeton d'accès, et refusé par
 * authMiddleware (avant : l'accès restait ouvert jusqu'à 1 h après la coupure).
 */
const SESSION_COUPEE_PREFIX = 'session:coupee:';

/** Durée de vie d'un jeton d'accès, en secondes (« 1h », « 15m », « 3600 »…) ; 1 h si illisible, 7 j au plus */
function dureeJetonAcces(valeur = process.env.JWT_EXPIRATION || process.env.JWT_EXPIRES_IN || '1h') {
  const m = /^\s*(\d+)\s*([smhd]?)\s*$/i.exec(String(valeur));
  if (!m) return 3600;
  const unite = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2].toLowerCase()];
  const secondes = Number(m[1]) * unite;
  return secondes > 0 ? Math.min(secondes, 7 * 86400) : 3600;
}

const cleSessionCoupee = (idSession) => `${SESSION_COUPEE_PREFIX}${Number(idSession)}`;

/** Note les connexions coupées ; false si Redis est absent (l'accès refusé dépend alors du mode prod) */
async function noterSessionsCoupees(ids) {
  const liste = (Array.isArray(ids) ? ids : [ids]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!liste.length) return true;
  const redis = getRedisClient();
  if (!redis) {
    logger.warn(`Connexions coupées non notées (Redis absent) : ${liste.join(', ')}`);
    return false;
  }
  try {
    const duree = dureeJetonAcces();
    await Promise.all(liste.map((id) => redis.setEx(cleSessionCoupee(id), duree, '1')));
    return true;
  } catch (e) {
    logger.warn('Connexions coupées non notées :', e.message);
    return false;
  }
}

module.exports = { USER_SESSION_PREFIX, invalidateUserSession, SESSION_COUPEE_PREFIX, cleSessionCoupee, dureeJetonAcces, noterSessionsCoupees };
