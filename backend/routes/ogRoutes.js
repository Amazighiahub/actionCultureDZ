// routes/ogRoutes.js
// Pages lisibles sans JavaScript, pour les robots qui ne l'exécutent pas : réseaux sociaux
// (Facebook, WhatsApp, LinkedIn…) et moteurs de recherche ou assistants (Bing, ChatGPT, Perplexity…).
// Sans cette route, ils ne voyaient qu'une page vide au titre générique. nginx leur envoie les
// pages de détail ici (voir nginx/prod.conf) ; les visiteurs et Google reçoivent le site normal.
// Le contenu est le même que celui du site (aucun texte réservé aux robots) : titre, description,
// liste des œuvres et des événements, liens, et données structurées schema.org.

const express = require('express');
const { estPublic, EVENEMENT_NON_PUBLIC } = require('../constants/statuts');
const logger = require('../utils/logger');
const { texteLisible } = require('../helpers/i18n');
const { nomComplet } = require('../utils/texte');
const { escapeHtml } = require('../utils/sanitize');
const { ficheLieuRemplie, sqlFicheRemplie } = require('../utils/ficheLieuVide');
const { professionnelPath, evenementPath, organisationPath, oeuvrePath, artisanatPath, lieuPath, personnalitePath, servicePath, wilayaPath } = require('../utils/slug');
const { descriptionAutoLieu, TYPE_PHRASE_FR, de: descriptionDe } = require('../services/patrimoine/descriptionLieu');
const { PROFESSIONAL_TYPE_IDS } = require('../constants/publicAttributes');
const { auteursDesOeuvres } = require('../services/oeuvre/auteursOeuvres');

const SITE_URL = (process.env.FRONTEND_URL || 'https://taladz.com').replace(/\/$/, '');
const SITE_NAME = 'Tala DZ';
const DEFAULT_IMAGE = `${SITE_URL}/og-image.jpg`;
const DEFAULT_DESCRIPTION = "Explorez, préservez et partagez la richesse culturelle de l'Algérie : événements, patrimoine, œuvres, artisanat traditionnel.";
const MAX_LISTE = 50;


/** Texte d'un champ multilingue ({ fr, ar, ... }) : français, langue de référence du site */
function text(value) {
  return texteLisible(value);
}

/** Texte brut : balises retirées, espaces resserrés */
const plat = (value) => text(value).replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').trim();

/** Résumé d'une description (balises retirées, ~200 caractères, coupé sur un mot) */
function summary(value, max = 200) {
  const plain = plat(value).replace(/\s+/g, ' ');
  if (plain.length <= max) return plain;
  return `${plain.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

/**
 * Image absolue au format attendu par les réseaux sociaux (1200x630, JPEG).
 * Photo : recadrée sur le sujet. Affiche (événement, souvent en hauteur) : entière, centrée, les côtés
 * remplis par l'affiche floutée ; recadrée, Facebook n'en montrait qu'une bande (titre, dates coupés).
 */
function socialImage(url, { affiche = false } = {}) {
  if (!url) return DEFAULT_IMAGE;
  const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/.exec(url);
  if (m) {
    if (/\.(pdf|svg)(\?|$)/i.test(m[2])) return DEFAULT_IMAGE;
    // Pas de transformation existante : recadrage 1200x630 centré sur le sujet
    if (/^[a-z]{1,3}_[^/]*\//.test(m[2])) return url;
    // Affiche : fond = l'affiche agrandie, floutée et assombrie ; dessus, l'affiche entière (calque de la
    // même image). L'option « b_blurred » de Cloudinary n'est pas disponible sur ce compte (erreur 400).
    const idPublic = m[2].replace(/^v\d+\//, '').replace(/\.[a-z0-9]+$/i, '');
    if (affiche && /^[\w\-/.]+$/.test(idPublic)) {
      return `${m[1]}c_fill,w_1200,h_630/e_blur:2000/e_brightness:-25/l_${idPublic.replace(/\//g, ':')},c_fit,w_1200,h_630/fl_layer_apply/f_jpg,q_auto/${m[2]}`;
    }
    return `${m[1]}c_fill,g_auto,w_1200,h_630,f_jpg,q_auto/${m[2]}`;
  }
  if (/^https?:\/\//.test(url)) return url;
  if (/\.svg(\?|$)/i.test(url)) return DEFAULT_IMAGE;
  return `${SITE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

/** Image d'origine en adresse absolue (données structurées) */
const imageAbsolue = (url) => {
  if (!url || /\.svg(\?|$)/i.test(url)) return undefined;
  return /^https?:\/\//.test(url) ? url : `${SITE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
};

/** Données structurées sans valeur vide ; « < » échappé pour ne jamais fermer la balise script */
const jsonLdTexte = (objet) => JSON.stringify(objet, (k, v) => (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) ? undefined : v))
  .replace(/</g, '\\u003c');

/** Paragraphes d'un texte long (biographie, description) */
const paragraphes = (value) => plat(value).split(/\n{2,}|\r?\n/).map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p>${escapeHtml(p)}</p>`).join('\n');

/** Section « titre + liste de liens » */
const sectionLiens = (titre, liens) => (liens.length
  ? `<section>\n<h2>${escapeHtml(titre)}</h2>\n<ul>\n${liens.map((l) => `<li><a href="${escapeHtml(l.url)}">${escapeHtml(l.texte)}</a>${l.detail ? ` — ${escapeHtml(l.detail)}` : ''}</li>`).join('\n')}\n</ul>\n</section>`
  : '');

/** Fiche « Informations » : liste de couples libellé / valeur */
const sectionFaits = (faits) => {
  const lignes = faits.filter(([, v]) => v);
  return lignes.length ? `<ul>\n${lignes.map(([k, v]) => `<li>${escapeHtml(k)} : ${escapeHtml(v)}</li>`).join('\n')}\n</ul>` : '';
};

/**
 * Langue d'un texte pour les robots : arabe s'il contient des lettres arabes, sinon français
 * (2026-11-27 : toutes les pages étaient déclarées en français, même « آفاق الواحة »)
 */
const langueDuTexte = (texte) => (/[؀-ۿ]/.test(String(texte || '')) ? 'ar' : 'fr');

/** Page HTML lue par les robots qui n'exécutent pas le JavaScript */
function buildOgHtml({ title, description, image, affiche = false, path, type = 'article', notFound = false, noindex = false, corps = '', jsonLd = null }) {
  const fullTitle = title ? `${title} | ${SITE_NAME}` : SITE_NAME;
  const langue = langueDuTexte(title);
  const desc = description || DEFAULT_DESCRIPTION;
  const url = `${SITE_URL}${path}`;
  const img = socialImage(image, { affiche });
  const e = escapeHtml;
  return `<!DOCTYPE html>
<html lang="${langue}"${langue === 'ar' ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<title>${e(fullTitle)}</title>
<meta name="description" content="${e(desc)}">
${notFound ? '<meta name="robots" content="noindex">' : noindex ? '<meta name="robots" content="noindex, follow">' : `<link rel="canonical" href="${e(url)}">`}
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:type" content="${e(type)}">
<meta property="og:title" content="${e(fullTitle)}">
<meta property="og:description" content="${e(desc)}">
<meta property="og:url" content="${e(url)}">
<meta property="og:image" content="${e(img)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="${langue}_DZ">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${e(fullTitle)}">
<meta name="twitter:description" content="${e(desc)}">
<meta name="twitter:image" content="${e(img)}">
${jsonLd && !notFound ? `<script type="application/ld+json">${jsonLdTexte(jsonLd)}</script>` : ''}
</head>
<body>
<header><a href="${SITE_URL}/">${SITE_NAME}</a> — la plateforme de la culture algérienne</header>
<main>
<h1>${e(title || SITE_NAME)}</h1>
${corps || `<p>${e(desc)}</p>`}
<p><a href="${e(url)}">Voir sur ${SITE_NAME}</a></p>
</main>
</body>
</html>
`;
}

// Image d'aperçu : celle marquée « principale » (pour un article, sa première image), sinon la première
// dans l'ordre choisi. Avant : la première trouvée en base, souvent une ancienne image remplacée depuis.
const firstImage = (medias = []) => {
  const images = medias.filter((m) => (m.type_media || m.type) === 'image' && m.url);
  const rang = (m) => (m.ordre == null ? Number.MAX_SAFE_INTEGER : Number(m.ordre));
  const choisie = images.find((m) => m.is_Principale === true || m.is_Principale === 1)
    || [...images].sort((a, b) => rang(a) - rang(b))[0];
  return choisie?.url;
};
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const iso = (d) => (d ? new Date(d).toISOString() : undefined);
const cheminOeuvre = (o) => oeuvrePath(o.id_oeuvre, o.titre, o.id_type_oeuvre);
// Une liste annexe en échec (modèle absent, erreur) ne doit jamais faire tomber la page
const sansEchec = async (fn, defaut = []) => { try { return (await fn()) ?? defaut; } catch { return defaut; } };

const initOgRoutes = (models) => {
  const router = express.Router();
  const { Op, literal } = require('sequelize');

  /** Auteur d'une œuvre, s'il a un portfolio public */
  const auteurPublic = async (idUser) => sansEchec(async () => {
    if (!idUser || !models.User?.findOne) return null;
    const u = await models.User.findOne({
      where: { id_user: idUser, statut: 'actif', id_type_user: PROFESSIONAL_TYPE_IDS },
      attributes: ['id_user', 'nom', 'prenom', 'profil_public'],
    });
    return u && u.profil_public !== false ? u : null;
  }, null);

  /**
   * Offres (schema.org) d'un événement : gratuit = prix 0 ; payant = prix en DA, et prix pour
   * l'étranger en € s'il existe ; selon le profil = le plus bas des prix (lowPrice).
   */
  const offresEvenement = (ev, url) => {
    const { tarificationDe } = require('../services/evenement/tarification');
    const t = tarificationDe(ev);
    const base = { '@type': 'Offer', url, availability: 'https://schema.org/InStock' };
    if (t.mode === 'gratuit') return [{ ...base, price: 0, priceCurrency: 'DZD' }];
    const offres = [];
    if (Number(ev.tarif) > 0) offres.push({ ...base, price: Number(ev.tarif), priceCurrency: 'DZD' });
    const eur = t.mode === 'payant'
      ? Number(t.prix_eur)
      : Math.min(...(t.profils || []).map(p => Number(p.prix_eur)).filter(n => n > 0));
    if (Number.isFinite(eur) && eur > 0) offres.push({ ...base, price: eur, priceCurrency: 'EUR' });
    return offres.length ? offres : undefined;
  };
  const STATUT_EVENEMENT = {
    annule: 'https://schema.org/EventCancelled',
    reporte: 'https://schema.org/EventPostponed',
  };

  // Chargement de chaque type de contenu (uniquement s'il est public)
  const loaders = {
    async evenements(id) {
      const ev = await models.Evenement.findByPk(id, {
        include: [{ model: models.Media, as: 'Medias', attributes: ['url', 'type_media', 'is_Principale', 'ordre'], required: false }],
      });
      if (!ev || !estPublic('evenement', ev.statut)) return null;
      const date = dateFr(ev.date_debut);
      const desc = summary(ev.description);
      const path = evenementPath(id, ev.nom_evenement);
      const lieu = ev.id_lieu && models.Lieu?.findByPk
        ? await sansEchec(() => models.Lieu.findByPk(ev.id_lieu, { attributes: ['nom', 'adresse', 'latitude', 'longitude'] }), null) : null;
      const orga = await auteurPublic(ev.id_user);
      // Image choisie pour le partage, sinon l'affiche
      const image = ev.image_partage_url || ev.image_url || firstImage(ev.Medias);
      const corps = [
        sectionFaits([['Date', [date, ev.date_fin && dateFr(ev.date_fin) !== date ? `au ${dateFr(ev.date_fin)}` : ''].filter(Boolean).join(' ')], ['Lieu', [text(lieu?.nom), text(lieu?.adresse)].filter(Boolean).join(', ')]]),
        paragraphes(ev.description),
        orga ? sectionLiens('Organisateur', [{ url: `${SITE_URL}${professionnelPath(orga.id_user, orga.prenom, orga.nom)}`, texte: nomComplet(orga) }]) : '',
      ].join('\n');
      return {
        title: text(ev.nom_evenement),
        description: [date, desc].filter(Boolean).join(' — ') || undefined,
        image,
        affiche: true,
        type: 'article',
        // Adresse canonique avec le nom (1-salon-de-la-poterie…)
        path,
        corps,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Event',
          name: text(ev.nom_evenement),
          description: summary(ev.description, 500),
          startDate: iso(ev.date_debut),
          endDate: iso(ev.date_fin),
          eventStatus: STATUT_EVENEMENT[ev.statut] || 'https://schema.org/EventScheduled',
          // En ligne (lien de réunion sans lieu), sur place, ou les deux
          eventAttendanceMode: ev.url_virtuel
            ? (lieu ? 'https://schema.org/MixedEventAttendanceMode' : 'https://schema.org/OnlineEventAttendanceMode')
            : 'https://schema.org/OfflineEventAttendanceMode',
          image: imageAbsolue(image),
          url: `${SITE_URL}${path}`,
          location: lieu ? {
            '@type': 'Place', name: text(lieu.nom),
            address: { '@type': 'PostalAddress', streetAddress: text(lieu.adresse), addressCountry: 'DZ' },
            geo: lieu.latitude && lieu.longitude ? { '@type': 'GeoCoordinates', latitude: Number(lieu.latitude), longitude: Number(lieu.longitude) } : undefined,
          } : ev.url_virtuel ? { '@type': 'VirtualLocation', url: `${SITE_URL}${path}` } : undefined,
          offers: offresEvenement(ev, `${SITE_URL}${path}`),
          organizer: orga ? { '@type': 'Person', name: nomComplet(orga), url: `${SITE_URL}${professionnelPath(orga.id_user, orga.prenom, orga.nom)}` } : undefined,
        },
      };
    },
    async oeuvres(id) {
      const o = await models.Oeuvre.findByPk(id, {
        include: [{ model: models.Media, attributes: ['url', 'type_media', 'is_Principale', 'ordre'], required: false }],
      });
      if (!o || o.statut !== 'publie') return null;
      // Objet d'artisanat : décrit à sa seule adresse /artisanat/… (avant : en double sous /oeuvres/…)
      if (o.id_type_oeuvre === 7 && models.Artisanat?.findOne) {
        const a = await sansEchec(() => models.Artisanat.findOne({ where: { id_oeuvre: o.id_oeuvre }, attributes: ['id_artisanat'] }), null);
        if (a) return loaders.artisanat(a.id_artisanat);
      }
      // Auteur crédité (contributeur principal), pas la personne qui a saisi la fiche (2026-11-27 :
      // Nedjma était attribué à la personne qui l'avait saisi, et non à Kateb Yacine)
      const credite = (await sansEchec(() => auteursDesOeuvres(models, [o.id_oeuvre]), new Map())).get(Number(o.id_oeuvre));
      const auteur = credite?.id_user ? await auteurPublic(credite.id_user) : credite ? null : await auteurPublic(o.saisi_par);
      const nomAuteur = auteur ? nomComplet(auteur) : credite ? nomComplet(credite) : '';
      const livre = o.id_type_oeuvre === 1 && models.Livre?.findOne
        ? await sansEchec(() => models.Livre.findOne({ where: { id_oeuvre: o.id_oeuvre }, attributes: ['isbn', 'nb_pages', 'extrait'] }), null) : null;
      const image = firstImage(o.Media);
      const urlAuteur = auteur ? `${SITE_URL}${professionnelPath(auteur.id_user, auteur.prenom, auteur.nom)}` : undefined;
      const langueOeuvre = langueDuTexte(text(o.titre));
      const corps = [
        sectionFaits([['Année', o.annee_creation ? String(o.annee_creation) : ''], ['ISBN', livre?.isbn], ['Pages', livre?.nb_pages ? String(livre.nb_pages) : '']]),
        paragraphes(o.description),
        livre?.extrait ? `<section>\n<h2>Extrait</h2>\n${paragraphes(summary(livre.extrait, 1500))}\n</section>` : '',
        nomAuteur ? (urlAuteur ? sectionLiens('Auteur', [{ url: urlAuteur, texte: nomAuteur }]) : `<section>
<h2>Auteur</h2>
<p>${escapeHtml(nomAuteur)}</p>
</section>`) : '',
      ].join('\n');
      const article = [4, 5].includes(o.id_type_oeuvre);
      return {
        title: text(o.titre),
        description: summary(o.description) || undefined,
        image,
        type: 'article',
        path: cheminOeuvre(o),
        corps,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': article ? 'Article' : o.id_type_oeuvre === 1 ? 'Book' : 'CreativeWork',
          [article ? 'headline' : 'name']: text(o.titre),
          description: summary(o.description, 500),
          image: imageAbsolue(image),
          url: `${SITE_URL}${cheminOeuvre(o)}`,
          dateCreated: o.annee_creation ? String(o.annee_creation) : undefined,
          isbn: livre?.isbn || undefined,
          numberOfPages: livre?.nb_pages || undefined,
          author: nomAuteur ? { '@type': 'Person', name: nomAuteur, url: urlAuteur } : undefined,
          inLanguage: langueOeuvre,
          offers: !article && Number(o.prix) > 0 ? [
            { '@type': 'Offer', price: Number(o.prix), priceCurrency: 'DZD', url: `${SITE_URL}${cheminOeuvre(o)}` },
            ...(Number(o.prix_eur) > 0 ? [{ '@type': 'Offer', price: Number(o.prix_eur), priceCurrency: 'EUR', url: `${SITE_URL}${cheminOeuvre(o)}` }] : []),
          ] : undefined,
        },
      };
    },
    async patrimoine(id) {
      const l = await models.Lieu.findByPk(id, {
        include: [
          { model: models.DetailLieu, attributes: ['description'], required: false },
          { model: models.LieuMedia, attributes: ['url', 'type'], required: false },
          ...(models.Commune ? [{
            model: models.Commune, attributes: ['commune_name_ascii'], required: false,
            include: [{ model: models.Daira, attributes: ['id_daira'], required: false,
              include: [{ model: models.Wilaya, attributes: ['id_wilaya', 'wilaya_name_ascii'], required: false }] }],
          }] : []),
        ],
      });
      if (!l || l.statut !== 'publie') return null;
      const description = l.DetailLieu && l.DetailLieu.description;
      const image = firstImage(l.LieuMedia || l.LieuMedias);
      // Commune, wilaya, site parent et points de visite : la fiche dit où se trouve le lieu et ce qu'on y voit,
      // et un lieu sans texte a sa propre description (avant : la même pour ~1 000 fiches importées)
      const commune = l.Commune?.commune_name_ascii || '';
      const wilaya = l.Commune?.Daira?.Wilaya;
      const parent = l.id_lieu_parent
        ? await sansEchec(() => models.Lieu.findOne({ where: { id_lieu: l.id_lieu_parent, statut: 'publie' }, attributes: ['id_lieu', 'nom'] }), null)
        : null;
      const points = await sansEchec(() => models.Lieu.findAll({
        where: { id_lieu_parent: id, statut: 'publie' }, attributes: ['id_lieu', 'nom'],
        order: [['ordre_visite', 'ASC'], ['id_lieu', 'ASC']], limit: MAX_LISTE,
      }));
      // Fiche sans texte ni photo : cachée à Google tant qu'elle est vide (utils/ficheLieuVide)
      const vide = models.sequelize ? !(await ficheLieuRemplie(models.sequelize, id)) : false;
      const auto = descriptionAutoLieu({ type: l.typePatrimoine, commune, wilaya: wilaya?.wilaya_name_ascii, nbPoints: points.length, parent: parent && text(parent.nom) });
      const path = lieuPath(id, l.nom);
      return {
        title: [text(l.nom), commune && !text(l.nom).includes(commune) ? commune : ''].filter(Boolean).join(', '),
        description: summary(description) || auto,
        image,
        type: 'place',
        path,
        noindex: vide,
        corps: [
          sectionFaits([
            ['Type', TYPE_PHRASE_FR[l.typePatrimoine]], ['Commune', commune], ['Wilaya', wilaya?.wilaya_name_ascii], ['Adresse', text(l.adresse)],
          ]),
          parent ? sectionLiens('Fait partie de', [{ url: `${SITE_URL}${lieuPath(parent.id_lieu, parent.nom)}`, texte: text(parent.nom) }]) : '',
          paragraphes(description) || `<p>${escapeHtml(auto)}</p>`,
          sectionLiens('Points de visite', points.map((p) => ({ url: `${SITE_URL}${lieuPath(p.id_lieu, p.nom)}`, texte: text(p.nom) }))),
          wilaya ? sectionLiens('Dans la même wilaya', [{ url: `${SITE_URL}${wilayaPath(wilaya.id_wilaya, wilaya.wilaya_name_ascii)}`, texte: `Wilaya ${descriptionDe(wilaya.wilaya_name_ascii)}` }]) : '',
        ].filter(Boolean).join('\n'),
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': ['TouristAttraction', 'LandmarksOrHistoricalBuildings'],
          name: text(l.nom),
          description: summary(description, 500) || auto,
          image: imageAbsolue(image),
          url: `${SITE_URL}${path}`,
          address: { '@type': 'PostalAddress', streetAddress: text(l.adresse), addressLocality: commune, addressRegion: wilaya?.wilaya_name_ascii, addressCountry: 'DZ' },
          geo: l.latitude && l.longitude ? { '@type': 'GeoCoordinates', latitude: Number(l.latitude), longitude: Number(l.longitude) } : undefined,
          containedInPlace: parent ? { '@type': 'TouristAttraction', name: text(parent.nom), url: `${SITE_URL}${lieuPath(parent.id_lieu, parent.nom)}` } : undefined,
          containsPlace: points.map((p) => ({ '@type': 'TouristAttraction', name: text(p.nom), url: `${SITE_URL}${lieuPath(p.id_lieu, p.nom)}` })),
        },
      };
    },
    /** Page d'une wilaya (/wilayas/16-alger) : ses sites de patrimoine, avec un lien vers chacun */
    async wilayas(id) {
      if (!models.Wilaya) return null;
      const w = await models.Wilaya.findByPk(id, { attributes: ['id_wilaya', 'wilaya_name_ascii', 'codeW'] });
      if (!w) return null;
      const sites = await sansEchec(() => models.sequelize.query(`SELECT l.id_lieu, l.nom, l.typePatrimoine, c.commune_name_ascii AS commune
          FROM lieu l JOIN communes c ON c.id_commune = l.communeId JOIN dairas d ON d.id_daira = c.dairaId
          WHERE d.wilayaId = :id AND l.statut = 'publie' AND l.id_lieu_parent IS NULL
          ORDER BY (SELECT COUNT(*) FROM lieu e WHERE e.id_lieu_parent = l.id_lieu AND e.statut = 'publie') DESC, l.id_lieu ASC
          LIMIT 200`, { replacements: { id }, type: models.sequelize.QueryTypes.SELECT }));
      const nom = w.wilaya_name_ascii;
      const description = sites.length
        ? `Patrimoine de la wilaya ${descriptionDe(nom)} (${String(w.codeW).padStart(2, '0')}) : ${sites.length} site${sites.length > 1 ? 's' : ''} historiques, monuments et lieux naturels sur la carte, avec écrivains, artisans, œuvres et événements de la wilaya, sur Tala DZ.`
        : `Écrivains, artisans, œuvres, événements et lieux de la wilaya ${descriptionDe(nom)}, sur Tala DZ.`;
      const path = wilayaPath(w.id_wilaya, nom);
      return {
        title: `Wilaya ${descriptionDe(nom)} : patrimoine et culture`,
        description,
        type: 'website',
        path,
        corps: [`<p>${escapeHtml(description)}</p>`,
          sectionLiens('Sites de patrimoine', sites.map((s) => ({
            url: `${SITE_URL}${lieuPath(s.id_lieu, s.nom)}`, texte: text(s.nom),
            detail: [TYPE_PHRASE_FR[s.typePatrimoine], s.commune].filter(Boolean).join(', '),
          }))),
          `<p><a href="${SITE_URL}/patrimoine?wilaya=${w.id_wilaya}">Voir la carte du patrimoine de la wilaya</a></p>`].join('\n'),
        jsonLd: {
          '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Wilaya ${descriptionDe(nom)}`, description, url: `${SITE_URL}${path}`,
          about: { '@type': 'AdministrativeArea', name: nom, containedInPlace: { '@type': 'Country', name: 'Algérie' } },
        },
      };
    },
    async artisanat(id) {
      const a = await models.Artisanat.findByPk(id, {
        include: [{
          model: models.Oeuvre,
          include: [{ model: models.Media, attributes: ['url', 'type_media', 'is_Principale', 'ordre'], required: false }],
        }],
      });
      if (!a || !a.Oeuvre || a.Oeuvre.statut !== 'publie') return null;
      const artisan = await auteurPublic(a.Oeuvre.saisi_par);
      const image = firstImage(a.Oeuvre.Media);
      const urlArtisan = artisan ? `${SITE_URL}${professionnelPath(artisan.id_user, artisan.prenom, artisan.nom)}` : undefined;
      return {
        title: text(a.Oeuvre.titre),
        description: summary(a.Oeuvre.description) || undefined,
        image,
        type: 'product',
        path: artisanatPath(id, a.Oeuvre.titre),
        corps: [
          sectionFaits([['Prix', a.prix ? `${Number(a.prix)} DA` : ''], ['Dimensions', a.dimensions]]),
          paragraphes(a.Oeuvre.description),
          artisan ? sectionLiens('Artisan', [{ url: urlArtisan, texte: nomComplet(artisan) }]) : '',
        ].join('\n'),
        jsonLd: {
          '@context': 'https://schema.org',
          // Sans prix, une fiche « Product » est une erreur pour Google : simple création
          '@type': Number(a.prix) > 0 ? 'Product' : 'CreativeWork',
          name: text(a.Oeuvre.titre),
          description: summary(a.Oeuvre.description, 500),
          image: imageAbsolue(image),
          url: `${SITE_URL}${artisanatPath(id, a.Oeuvre.titre)}`,
          ...(Number(a.prix) > 0 ? {
            brand: artisan ? { '@type': 'Brand', name: nomComplet(artisan) } : undefined,
            offers: [
              { '@type': 'Offer', price: Number(a.prix), priceCurrency: 'DZD', url: `${SITE_URL}${artisanatPath(id, a.Oeuvre.titre)}`, availability: Number(a.en_stock) === 0 && !a.sur_commande ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock' },
              ...(Number(a.Oeuvre.prix_eur) > 0 ? [{ '@type': 'Offer', price: Number(a.Oeuvre.prix_eur), priceCurrency: 'EUR', url: `${SITE_URL}${artisanatPath(id, a.Oeuvre.titre)}` }] : []),
            ],
          } : { creator: artisan ? { '@type': 'Person', name: nomComplet(artisan), url: urlArtisan } : undefined }),
        },
      };
    },
    // Portfolio d'un professionnel validé (compte actif, profil public)
    async professionnels(id) {
      const u = await models.User.findOne({
        // Comme l'annuaire du site : seulement les comptes qui ont accepté les conditions
        where: { id_user: id, statut: 'actif', accepte_conditions: true, id_type_user: PROFESSIONAL_TYPE_IDS },
        attributes: ['id_user', 'nom', 'prenom', 'biographie', 'photo_url', 'profil_public', 'id_type_user', 'wilaya_residence', 'specialites'],
      });
      // Profil rendu privé par la personne : rien pour les moteurs de recherche
      if (!u || u.profil_public === false) return null;
      const nom = nomComplet(u);
      const path = professionnelPath(u.id_user, u.prenom, u.nom);
      const metier = await sansEchec(async () => (models.TypeUser?.findByPk ? text((await models.TypeUser.findByPk(u.id_type_user, { attributes: ['nom_type'] }))?.nom_type) : ''), '');
      const wilaya = await sansEchec(async () => (u.wilaya_residence && models.Wilaya?.findByPk ? text((await models.Wilaya.findByPk(u.wilaya_residence, { attributes: ['nom'] }))?.nom) : ''), '');
      const oeuvres = await sansEchec(() => (models.Oeuvre?.findAll ? models.Oeuvre.findAll({
        where: { saisi_par: u.id_user, statut: 'publie' }, attributes: ['id_oeuvre', 'titre', 'id_type_oeuvre', 'annee_creation'],
        order: [['date_creation', 'DESC']], limit: MAX_LISTE,
      }) : []));
      const evenements = await sansEchec(() => (models.Evenement?.findAll ? models.Evenement.findAll({
        where: { id_user: u.id_user, statut: { [Op.notIn]: EVENEMENT_NON_PUBLIC } }, attributes: ['id_evenement', 'nom_evenement', 'date_debut'],
        order: [['date_debut', 'DESC']], limit: MAX_LISTE,
      }) : []));
      const liens = await sansEchec(() => (models.LienExterne?.findAll ? models.LienExterne.findAll({
        where: { id_user: u.id_user }, attributes: ['url', 'titre', 'source', 'type_lien'], limit: MAX_LISTE,
      }) : []));
      // Métiers saisis par la personne (« Artiste peintre », « Poétesse »…), sinon son type de compte
      const specialites = (() => { const s = typeof u.specialites === 'string' ? (() => { try { return JSON.parse(u.specialites); } catch { return []; } })() : u.specialites; return Array.isArray(s) ? s.filter((x) => typeof x === 'string' && x.trim()) : []; })();
      const metiers = specialites.length ? specialites.join(', ') : metier;
      const description = summary(u.biographie) || [nom, metiers, wilaya].filter(Boolean).join(', ');
      const corps = [
        sectionFaits([['Métier', metiers], ['Wilaya', wilaya]]),
        paragraphes(u.biographie),
        sectionLiens('Œuvres', oeuvres.map((o) => ({ url: `${SITE_URL}${cheminOeuvre(o)}`, texte: text(o.titre), detail: o.annee_creation ? String(o.annee_creation) : '' }))),
        sectionLiens('Événements', evenements.map((e) => ({ url: `${SITE_URL}${evenementPath(e.id_evenement, e.nom_evenement)}`, texte: text(e.nom_evenement), detail: dateFr(e.date_debut) }))),
        sectionLiens('Dans la presse et en ligne', liens.map((l) => ({ url: l.url, texte: text(l.titre) || l.url, detail: text(l.source) }))),
      ].join('\n');
      return {
        // « Radia Gouga — Artiste peintre, Poétesse » : le titre dit qui est la personne
        title: metiers ? `${nom} — ${metiers}` : nom,
        description: description || undefined,
        image: u.photo_url,
        type: 'profile',
        // Adresse canonique avec le nom (17-amina-benali)
        path,
        corps,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'ProfilePage',
          url: `${SITE_URL}${path}`,
          mainEntity: {
            '@type': 'Person',
            name: nom,
            description: summary(u.biographie, 500),
            image: imageAbsolue(u.photo_url),
            jobTitle: metiers || undefined,
            knowsAbout: specialites,
            homeLocation: wilaya ? { '@type': 'Place', name: `${wilaya}, Algérie` } : undefined,
            nationality: 'DZ',
            url: `${SITE_URL}${path}`,
            // Ses réseaux et sa presse : Google relie ainsi la fiche à la même personne ailleurs
            sameAs: liens.filter((l) => l.type_lien !== 'presse').map((l) => l.url),
            subjectOf: liens.filter((l) => l.type_lien === 'presse').map((l) => ({ '@type': 'CreativeWork', name: text(l.titre) || undefined, url: l.url })),
            workExample: oeuvres.slice(0, 20).map((o) => ({ '@type': [4, 5].includes(o.id_type_oeuvre) ? 'Article' : o.id_type_oeuvre === 1 ? 'Book' : 'CreativeWork', name: text(o.titre), url: `${SITE_URL}${cheminOeuvre(o)}` })),
          },
        },
      };
    },
    // Page d'une organisation publiée (maison d'édition, association…) : avant, aperçu générique
    async organisations(id) {
      const o = await models.Organisation.findByPk(id, { attributes: ['id_organisation', 'nom', 'description', 'logo_url', 'statut'] });
      if (!o || o.statut !== 'valide') return null;
      const path = organisationPath(o.id_organisation, o.nom);
      return {
        title: text(o.nom), description: summary(o.description) || undefined, image: o.logo_url, type: 'profile',
        path,
        corps: paragraphes(o.description),
        jsonLd: { '@context': 'https://schema.org', '@type': 'Organization', name: text(o.nom), description: summary(o.description, 500), logo: imageAbsolue(o.logo_url), url: `${SITE_URL}${path}` },
      };
    },
    // Service validé (ou ancien service sans professionnel), comme sur le site
    async services(id) {
      const s = await models.Service.findByPk(id, { attributes: ['id', 'nom', 'description', 'photo_url', 'statut', 'id_user'] });
      if (!s || (s.statut !== 'valide' && s.id_user !== null)) return null;
      // Audit V14 S5 : professionnel suspendu ou banni → pas d'aperçu non plus
      if (s.id_user !== null && !(await require('../utils/servicesVisibles').proprietaireVisible(models, s.id_user))) return null;
      return {
        title: text(s.nom), description: summary(s.description) || undefined, image: s.photo_url, type: 'place',
        path: servicePath(s.id, s.nom),
        corps: paragraphes(s.description),
        jsonLd: { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: text(s.nom), description: summary(s.description, 500), image: imageAbsolue(s.photo_url), url: `${SITE_URL}${servicePath(s.id, s.nom)}` },
      };
    },
    // Personnalité (fiche active)
    async personnalites(id) {
      const p = await models.Intervenant.findByPk(id, { attributes: ['id_intervenant', 'nom', 'prenom', 'biographie', 'photo_url', 'actif'] });
      if (!p || p.actif === false) return null;
      const nom = nomComplet(p);
      return {
        title: nom, description: summary(p.biographie) || undefined, image: p.photo_url, type: 'profile',
        path: personnalitePath(p.id_intervenant, p.prenom, p.nom),
        corps: paragraphes(p.biographie),
        jsonLd: { '@context': 'https://schema.org', '@type': 'Person', name: nom, description: summary(p.biographie, 500), image: imageAbsolue(p.photo_url), url: `${SITE_URL}${personnalitePath(p.id_intervenant, p.prenom, p.nom)}` },
      };
    },
  };
  loaders.articles = loaders.oeuvres;
  /*
   * Patrimoine vivant (audit V13) : fiche publiée et sans restriction (mêmes règles que le site, champs
   * privés jamais lus). Avant : aperçu générique sur WhatsApp / Facebook, rien pour Bing.
   */
  loaders['patrimoine-vivant'] = async (id) => {
    if (!models.PatrimoineVivant) return null;
    const pv = require('../services/patrimoineVivant');
    const f = await pv.fiche(models, id).catch((e) => { if (e.statusCode === 404 || e.status === 404) return null; throw e; });
    if (!f) return null;
    const nom = text(f.nom);
    const lieux = [...(f.wilayas_detail || []).map((w) => w.nom_latin), ...(f.communes_detail || []).map((c) => c.nom_latin)].filter(Boolean);
    const image = f.photos?.[0]?.url;
    return {
      title: nom, description: summary(f.description) || undefined, image, path: f.url,
      corps: [paragraphes(f.description), paragraphes(f.histoire), sectionFaits([['Où la pratique vit', lieux.join(', ')]])].filter(Boolean).join('\n'),
      jsonLd: {
        '@context': 'https://schema.org', '@type': 'CreativeWork', genre: 'Patrimoine culturel immatériel', name: nom,
        description: summary(f.description, 500), image: imageAbsolue(image), url: `${SITE_URL}${f.url}`,
        spatialCoverage: lieux.map((n) => ({ '@type': 'Place', name: n })),
      },
    };
  };

  /*
   * Pages de liste (rubriques) pour les robots qui ne lisent pas le JavaScript (Bing, assistants) :
   * titre, description et les dernières fiches publiques en liens (analyse V12, R4). Avant, ces
   * adresses leur arrivaient vides, toutes avec le même titre.
   */
  const LISTE_MAX = 50;
  const { EVENEMENT_PUBLIC } = require('../constants/statuts');
  const rubriques = {
    evenements: {
      titre: 'Événements culturels en Algérie',
      description: 'Festivals, expositions, concerts, rencontres et ateliers en Algérie : dates, lieux et inscription.',
      liste: async () => (await models.Evenement.findAll({
        where: { statut: EVENEMENT_PUBLIC }, attributes: ['id_evenement', 'nom_evenement', 'date_debut'],
        order: [['date_debut', 'DESC']], limit: LISTE_MAX,
      })).map((e) => ({ url: `${SITE_URL}${evenementPath(e.id_evenement, e.nom_evenement)}`, texte: text(e.nom_evenement), detail: dateFr(e.date_debut) })),
    },
    oeuvres: {
      titre: 'Œuvres : livres, films, musique et arts d’Algérie',
      description: 'Livres, films, albums, articles et œuvres d’art d’auteurs et d’artistes algériens.',
      liste: async () => (await models.Oeuvre.findAll({
        where: { statut: 'publie', id_type_oeuvre: { [Op.ne]: 7 } }, attributes: ['id_oeuvre', 'titre', 'id_type_oeuvre'],
        order: [['date_creation', 'DESC']], limit: LISTE_MAX,
      })).map((o) => ({ url: `${SITE_URL}${cheminOeuvre(o)}`, texte: text(o.titre) })),
    },
    artisanat: {
      titre: 'Artisanat algérien',
      description: 'Tapis, poterie, bijoux, vannerie et autres créations d’artisans algériens.',
      liste: async () => (await models.Artisanat.findAll({
        attributes: ['id_artisanat'],
        include: [{ model: models.Oeuvre, attributes: ['titre'], where: { statut: 'publie' }, required: true }],
        order: [['id_artisanat', 'DESC']], limit: LISTE_MAX,
      })).map((a) => ({ url: `${SITE_URL}${artisanatPath(a.id_artisanat, a.Oeuvre?.titre)}`, texte: text(a.Oeuvre?.titre) })),
    },
    patrimoine: {
      titre: 'Patrimoine de l’Algérie',
      description: 'Sites historiques, monuments, ksour, musées et lieux de mémoire de l’Algérie.',
      // Seulement les fiches remplies (les vides sont cachées à Google : utils/ficheLieuVide)
      liste: async () => {
        const lire = (where) => models.Lieu.findAll({ where, attributes: ['id_lieu', 'nom'], order: [['id_lieu', 'DESC']], limit: LISTE_MAX });
        // Filtre impossible (base différente) : toutes les fiches publiées, comme avant
        const lieux = await lire({ statut: 'publie', [Op.and]: [literal(sqlFicheRemplie('`Lieu`'))] }).catch(() => lire({ statut: 'publie' }));
        return lieux.map((l) => ({ url: `${SITE_URL}${lieuPath(l.id_lieu, l.nom)}`, texte: text(l.nom) }));
      },
    },
    professionnels: {
      titre: 'Professionnels de la culture en Algérie',
      description: 'Écrivains, artistes, artisans, guides et acteurs culturels algériens.',
      liste: async () => (await models.User.findAll({
        where: { statut: 'actif', accepte_conditions: true, id_type_user: PROFESSIONAL_TYPE_IDS, profil_public: true },
        attributes: ['id_user', 'nom', 'prenom'], order: [['id_user', 'DESC']], limit: LISTE_MAX,
      })).map((u) => ({ url: `${SITE_URL}${professionnelPath(u.id_user, u.prenom, u.nom)}`, texte: nomComplet(u) })),
    },
    organisations: {
      titre: 'Organisations culturelles algériennes',
      description: 'Associations, maisons d’édition, galeries et institutions culturelles en Algérie.',
      liste: async () => (await models.Organisation.findAll({
        where: { statut: 'valide' }, attributes: ['id_organisation', 'nom'], order: [['id_organisation', 'DESC']], limit: LISTE_MAX,
      })).map((o) => ({ url: `${SITE_URL}${organisationPath(o.id_organisation, o.nom)}`, texte: text(o.nom) })),
    },
    wilayas: {
      titre: 'La culture des wilayas d’Algérie',
      description: 'Écrivains, artisans, œuvres, événements et lieux de chaque wilaya d’Algérie.',
      liste: async () => (await models.Wilaya.findAll({ attributes: ['id_wilaya', 'nom', 'wilaya_name_ascii'], order: [['id_wilaya', 'ASC']] }))
        .map((w) => ({ url: `${SITE_URL}${wilayaPath(w.id_wilaya, w.wilaya_name_ascii || w.nom)}`, texte: w.wilaya_name_ascii || text(w.nom) })),
    },
    'patrimoine-vivant': {
      titre: 'Patrimoine vivant de l’Algérie',
      description: 'Pratiques, savoir-faire, fêtes, musiques et traditions orales vivantes de l’Algérie.',
      liste: async () => {
        if (!models.PatrimoineVivant) return [];
        const { PUBLIC_PV, elementPath } = require('../services/patrimoineVivant');
        return (await models.PatrimoineVivant.findAll({ where: PUBLIC_PV, attributes: ['id_element', 'nom'], order: [['id_element', 'DESC']], limit: LISTE_MAX }))
          .map((e) => ({ url: `${SITE_URL}${elementPath(e.id_element, e.nom)}`, texte: text(e.nom) }));
      },
    },
    tamazight: {
      titre: 'Tamazight : textes et voix',
      description: 'Textes en tamazight écrits par des personnes, leurs traductions et des enregistrements de voix.',
      liste: async () => (await models.Oeuvre.findAll({
        where: { statut: 'publie', id_langue: [1, 2] }, attributes: ['id_oeuvre', 'titre', 'id_type_oeuvre'],
        order: [['date_creation', 'DESC']], limit: LISTE_MAX,
      })).map((o) => ({ url: `${SITE_URL}${cheminOeuvre(o)}`, texte: text(o.titre) })),
    },
  };

  const cacheListes = new Map();
  router.get('/liste/:rubrique', async (req, res) => {
    // Seulement les rubriques déclarées (pas « constructor », « toString »… hérités de l'objet)
    const r = Object.hasOwn(rubriques, req.params.rubrique) ? rubriques[req.params.rubrique] : null;
    res.set('Content-Type', 'text/html; charset=utf-8');
    if (!r) return res.status(404).send(buildOgHtml({ path: '/', notFound: true }));
    const path = `/${req.params.rubrique}`;
    // Liste gardée 10 min en mémoire (audit V13, P10 : la liste « patrimoine » filtre les fiches remplies
    // à chaque visite de robot) ; une liste vide (erreur passagère) n'est pas gardée
    const enCache = cacheListes.get(req.params.rubrique);
    let liens = enCache && Date.now() - enCache.le < 10 * 60 * 1000 ? enCache.liens : null;
    if (!liens) {
      liens = (await sansEchec(r.liste, [])).filter((l) => l.texte);
      if (liens.length) cacheListes.set(req.params.rubrique, { liens, le: Date.now() });
    }
    res.set('Cache-Control', 'public, max-age=600');
    return res.send(buildOgHtml({
      title: r.titre, description: r.description, path, type: 'website',
      // Rubrique encore vide (patrimoine vivant sans fiche publiée) : pas indexée (audit V14 G2)
      noindex: liens.length === 0,
      corps: `<p>${escapeHtml(r.description)}</p>\n${sectionLiens(r.titre, liens)}`,
      jsonLd: {
        '@context': 'https://schema.org', '@type': 'CollectionPage', name: r.titre, description: r.description,
        url: `${SITE_URL}${path}`,
        mainEntity: { '@type': 'ItemList', numberOfItems: liens.length, itemListElement: liens.map((l, i) => ({ '@type': 'ListItem', position: i + 1, url: l.url, name: l.texte })) },
      },
    }));
  });

  router.get('/:type/:id(\\d+)', async (req, res) => {
    const { type, id } = req.params;
    const path = `/${type}/${id}`;
    res.set('Content-Type', 'text/html; charset=utf-8');
    const load = Object.hasOwn(loaders, type) ? loaders[type] : null;
    if (!load) return res.status(404).send(buildOgHtml({ path: '/', notFound: true }));
    try {
      const data = await load(Number(id));
      if (!data) {
        return res.status(404).send(buildOgHtml({ title: 'Page introuvable', path, notFound: true }));
      }
      // Les aperçus sont mis en cache par les réseaux sociaux eux-mêmes ; 10 min ici
      res.set('Cache-Control', 'public, max-age=600');
      return res.send(buildOgHtml({ path, ...data }));
    } catch (err) {
      logger.warn(`Aperçu ${path} : ${err.message}`);
      // Erreur passagère : « revenez plus tard », non indexée (avant : page générique en 200, indexable)
      res.set('Retry-After', '600');
      return res.status(503).send(buildOgHtml({ path, notFound: true }));
    }
  });

  return router;
};

module.exports = initOgRoutes;
module.exports._internal = { buildOgHtml, socialImage, summary, text, jsonLdTexte, firstImage };
