/**
 * Application mobile Tala DZ (client « natif », 2026-12-04).
 *
 * Un navigateur envoie toujours l'en-tête Origin avec une demande qui écrit (POST, PUT, DELETE), et ses
 * cookies de connexion avec. Les protections CORS et CSRF du site visent ce cas : un autre site qui
 * ferait agir le navigateur d'une personne connectée.
 *
 * Une application mobile n'a ni Origin ni cookies : elle s'identifie par l'en-tête
 * « Authorization: Bearer <jeton> », qu'aucun autre site ne peut ajouter à la place de la personne.
 * Une demande est donc reconnue comme venant de l'application seulement si :
 *   - elle n'a PAS d'en-tête Origin (donc pas un navigateur qui écrit) ;
 *   - elle n'a AUCUN cookie de connexion (rien qu'un site piégé pourrait utiliser) ;
 *   - elle se présente comme « X-Client: taladz-mobile ».
 * Pour elle seulement : écriture permise sans Origin, pas de jeton CSRF, et les clés de connexion sont
 * remises dans la réponse (l'application les garde dans le coffre du téléphone) au lieu de cookies.
 */
const ENTETE_CLIENT = 'x-client';
const VALEUR_CLIENT = 'taladz-mobile';
// Lu dans l'en-tête brut : la vérification CORS passe avant la lecture des cookies (cookieParser)
const COOKIE_CONNEXION = /(?:^|;\s*)(?:access_token|refresh_token)=/;

function estClientNatif(req) {
  const h = req?.headers || {};
  if (h.origin) return false;
  if (String(h[ENTETE_CLIENT] || '').trim().toLowerCase() !== VALEUR_CLIENT) return false;
  return !COOKIE_CONNEXION.test(String(h.cookie || ''));
}

module.exports = { estClientNatif, ENTETE_CLIENT, VALEUR_CLIENT };
