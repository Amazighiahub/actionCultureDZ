/**
 * Liens envoyés par e-mail (vérification, mot de passe oublié, invitation, changement d'adresse).
 *
 * La base ne garde que l'EMPREINTE du jeton (sha256), comme pour les mots de passe : une copie de la
 * table (sauvegarde, accès à la base) ne permet plus d'utiliser un lien encore valable.
 *
 * Seule exception : l'invitation d'un participant importé (valable 8 jours), et le lien « mot de passe
 * oublié » d'un compte jamais activé, peuvent être renvoyés tels quels, pour que le premier e-mail
 * continue de marcher. Pour eux, une copie CHIFFRÉE du jeton est
 * gardée (AES-256-GCM, clé tirée de JWT_SECRET, qui n'est pas dans la base) : sans le secret du
 * serveur, cette copie est illisible. Si le secret change, la copie ne se lit plus et un nouveau lien
 * est créé à la place : rien ne casse.
 */
const crypto = require('crypto');

const empreinteJeton = (jeton) => crypto.createHash('sha256').update(String(jeton)).digest('hex');

function cle() {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'tala-dz', 'jeton-lien-email', 32));
}

/** Copie chiffrée du jeton (texte), ou null sans secret configuré */
function chiffrerJeton(jeton) {
  const k = cle();
  if (!k) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const corps = Buffer.concat([c.update(String(jeton), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), corps.toString('base64')].join(':');
}

/** Jeton d'origine, ou null (copie absente, abîmée, ou secret changé) */
function dechiffrerJeton(copie) {
  const k = cle();
  if (!k || typeof copie !== 'string') return null;
  const [version, iv, tag, corps] = copie.split(':');
  if (version !== 'v1' || !iv || !tag || !corps) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(corps, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

module.exports = { empreinteJeton, chiffrerJeton, dechiffrerJeton };
