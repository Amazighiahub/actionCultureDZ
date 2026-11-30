/**
 * Pays de connexion d'un visiteur : en Algérie ou non, d'après la liste publique des adresses IP
 * attribuées à l'Algérie par AFRINIC (data/ip-algerie.json). Sans service extérieur : l'adresse ne
 * quitte pas le serveur, et seul le résultat (« algerie » / « etranger ») est gardé, jamais l'adresse.
 *
 * Sert à pré-remplir « Vous résidez » et à signaler à l'organisateur une personne qui dit résider en
 * Algérie en se connectant de l'étranger. Jamais à bloquer : l'IP se trompe (voyage, VPN, SIM étrangère).
 *
 * Mettre la liste à jour : télécharger
 * https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest et garder les lignes
 * « |DZ|ipv4| » et « |DZ|ipv6| » attribuées (allocated, assigned).
 */
const LISTE = require('../data/ip-algerie.json');

const ipv4EnNombre = (ip) => {
  const p = ip.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  return p.reduce((n, x) => n * 256 + Number(x), 0);
};

const PLAGES_V4 = LISTE.ipv4.map(([debut, nombre]) => {
  const d = ipv4EnNombre(debut);
  return [d, d + Number(nombre)];
});

/** IPv6 → 128 bits (BigInt), « :: » compris ; null si illisible */
function ipv6EnNombre(ip) {
  if (!/^[0-9a-f:]+$/i.test(ip)) return null;
  const [gauche, droite] = ip.split('::');
  if (ip.split('::').length > 2) return null;
  const g = gauche ? gauche.split(':') : [];
  const d = droite !== undefined && droite !== '' ? droite.split(':') : [];
  const manquants = 8 - g.length - d.length;
  if (droite === undefined ? g.length !== 8 : manquants < 0) return null;
  const groupes = [...g, ...Array(droite === undefined ? 0 : manquants).fill('0'), ...d];
  let n = 0n;
  for (const x of groupes) {
    if (!/^[0-9a-f]{1,4}$/i.test(x)) return null;
    n = (n << 16n) + BigInt(parseInt(x, 16));
  }
  return n;
}

const PREFIXES_V6 = LISTE.ipv6.map((p) => {
  const [adresse, longueur] = p.split('/');
  const l = BigInt(Number(longueur));
  return { debut: ipv6EnNombre(adresse) >> (128n - l), longueur: l };
});

/** Adresse privée ou locale (développement, réseau interne) : pays inconnu */
const estLocale = (ip) => /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|fe80)/i.test(ip);

/**
 * @param {string} ipBrute adresse vue par le serveur (req.ip), IPv4, IPv6 ou IPv4 dans IPv6
 * @returns {'algerie'|'etranger'|null} null : adresse locale ou illisible
 */
function paysConnexion(ipBrute) {
  if (!ipBrute || typeof ipBrute !== 'string') return null;
  const ip = ipBrute.trim().replace(/^::ffff:/i, '');
  if (estLocale(ip)) return null;
  if (ip.includes('.')) {
    const n = ipv4EnNombre(ip);
    if (n === null) return null;
    return PLAGES_V4.some(([a, b]) => n >= a && n < b) ? 'algerie' : 'etranger';
  }
  const n = ipv6EnNombre(ip);
  if (n === null) return null;
  return PREFIXES_V6.some(({ debut, longueur }) => (n >> (128n - longueur)) === debut) ? 'algerie' : 'etranger';
}

module.exports = { paysConnexion };
