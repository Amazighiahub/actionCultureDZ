/**
 * Routes pour le patrimoine
 * Utilise le pattern Controller → Service → Repository
 */

const express = require('express');
const { publicHttpCache, conditionalCache, invalidateCache } = require('../middlewares/cacheMiddleware');

/**
 * Écritures qui changent la carte d'exploration (nom, position, type, site parent, photo d'un lieu) : création,
 * modification, suppression, publication, imports, propositions acceptées, photos, version restaurée. La carte en
 * cache est effacée avant la réponse. Les écritures fréquentes sans effet sur la carte (scan d'un QR code, note,
 * favori, textes de la fiche) ne l'effacent pas.
 */
const ECRITURES_CARTE = /^\/(propositions\/|import-|admin\/brouillons|$)|^\/\d+(\/medias|\/historique\/|\/?$)/;
const viderCarte = invalidateCache(['/patrimoine/carte-exploration']);
const CARTE_A_JOUR = (req, res, next) => (req.method !== 'GET' && req.method !== 'HEAD' && ECRITURES_CARTE.test(req.path)
  ? viderCarte(req, res, next) : next());
const { secureDiskUpload, avantEnvoi } = require('../middlewares/uploadSecurity');
const { uploadClasseurXlsx } = require('../middlewares/uploadClasseur');
const { MEDIA_MIMES, MAX_MEDIA_SIZE, VOIX_MIMES, MAX_VOIX_SIZE } = require('../constants/uploadMimes');
const { typeVoixFichier } = require('../utils/pisteAudio');
const {
  TYPES_PATRIMOINE, MONUMENT_TYPES, VESTIGE_TYPES, LANGUES_AUDIO, PROTECTIONS_NATIONALES, STATUTS_UNESCO_LIEU, PARCS_CULTURELS,
} = require('../constants/patrimoineTypes');
const { body } = require('express-validator');
const { aUnTexte } = require('../helpers/i18n');
const patrimoineController = require('../controllers/patrimoineController');
const { handleValidationErrors, validateId, validateStringLengths, validateGPS } = require('../middlewares/validationMiddleware');
const { createContentLimiter, mediasLimiter, viewLimiter } = require('../middlewares/rateLimitMiddleware');
const { msg } = require('../utils/messageValidation');
const limiteEnvois = [mediasLimiter];

const initPatrimoineRoutes = (models, authMiddleware) => {
  const router = express.Router();
  // Toute écriture réussie (création, modification, publication, import, suppression) vide la carte d'exploration
  router.use(CARTE_A_JOUR);
  const { authenticate, optionalAuth, requireRole, requireValidatedProfessional, requireVerifiedEmail, requireModerationOuPro } = authMiddleware;
  // Actions destructives sur un site (partagé) : réservées à la modération
  const requireModeration = requireRole('Administrateur', 'Moderateur');
  // Modification d'un site : modération, ou professionnel validé (le contrôleur vérifie qu'il en est le créateur) :
  // requireModerationOuPro (middlewares/authMiddleware.js)

  // Photos d'un site : équipe et professionnels validés ; un membre, seulement pour le lieu qu'il vient
  // d'ajouter et qui attend la relecture de l'équipe
  const proOuAuteurDuLieuEnAttente = async (req, res, next) => {
    if (req.user?.isAdmin || req.user?.isModerateur) return next();
    try {
      const site = models.Lieu ? await models.Lieu.findByPk(parseInt(req.params.id, 10), { attributes: ['id_createur', 'statut'] }) : null;
      if (site && site.statut === 'brouillon' && Number(site.id_createur) === Number(req.user?.id_user)) return next();
    } catch { /* contrôle suivant */ }
    if (req.user?.isProfessionnel) return requireValidatedProfessional(req, res, next);
    return res.status(403).json({ success: false, error: 'Seuls les professionnels peuvent ajouter des photos à un lieu.', code: 'ENRICHIR_PRO' });
  };

  // Relevé Excel de points de visite (modèle Taladz) : lu en mémoire, jamais stocké
  const releveUpload = [
    ...uploadClasseurXlsx,
    [body('parentId').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage(msg('validation.lieuInvalide'))],
    handleValidationErrors
  ];
  // Propositions de modification des sites (hors équipe et créateur du site) : relecture par l'équipe
  router.get('/admin/propositions', authenticate, requireModeration, patrimoineController.wrap('propositionsEnAttente'));
  router.patch('/propositions/:idProposition', authenticate, requireModeration, validateId('idProposition'),
    [body('decision').isIn(['acceptee', 'refusee']), body('motif').optional().isString().isLength({ max: 1000 })],
    handleValidationErrors,
    patrimoineController.wrap('deciderProposition'));
  router.post('/import-releve/apercu', authenticate, requireModeration, ...releveUpload, patrimoineController.wrap('apercuReleve'));
  router.post('/import-releve', authenticate, requireModeration, ...releveUpload, patrimoineController.wrap('importerReleve'));
  // Lieux GeoAlgeria (OpenStreetMap, Wikidata) : wilayas, aperçu, import en brouillon ; puis relecture des brouillons
  router.get('/import-geoalgeria/wilayas', authenticate, requireModeration, patrimoineController.wrap('geoAlgeriaWilayas'));
  router.get('/import-geoalgeria', authenticate, requireModeration, patrimoineController.wrap('geoAlgeriaApercu'));
  router.post('/import-geoalgeria', authenticate, requireModeration, patrimoineController.wrap('geoAlgeriaImporter'));
  router.get('/admin/brouillons', authenticate, requireModeration, patrimoineController.wrap('brouillonsARelire'));
  router.post('/admin/brouillons', authenticate, requireModeration, patrimoineController.wrap('deciderBrouillons'));

  // ============================================================================
  // ROUTES PUBLIQUES
  // ============================================================================

  // Routes mobile (AVANT /:id pour éviter que "mobile" soit pris comme id)
  router.get('/mobile/nearby', patrimoineController.wrap('getMobileNearby'));
  router.post('/mobile/qr-scan', optionalAuth, patrimoineController.wrap('scanQRCode'));
  // Scans du QR imprimé : comptés sans IP ; chiffres pour le créateur du site et l'équipe (audit V11 OUT-12)
  router.post('/:id/scan-qr', viewLimiter, validateId(), patrimoineController.wrap('enregistrerScanQr'));
  router.get('/:id/scans-qr', authenticate, validateId(), patrimoineController.wrap('statistiquesScansQr'));
  router.get('/mobile/offline/:wilayaId', patrimoineController.wrap('getMobileOffline'));

  // Cache HTTP des listes publiques (les sites changent rarement)
  const cachePublic = publicHttpCache(300);

  router.get('/', cachePublic, patrimoineController.wrap('list'));
  // Sites et points créés par le compte connecté (tableau de bord professionnel), tous statuts
  router.get('/mes-sites', authenticate, requireModerationOuPro, patrimoineController.wrap('mesSites'));
  // Accueil : gardés 5 min sur le serveur, par langue et par adresse (analyse V12 P1)
  router.get('/popular', cachePublic, conditionalCache(300), patrimoineController.wrap('popular'));
  router.get('/search', cachePublic, patrimoineController.wrap('search'));
  // Vérifier les doublons avant création (nom + commune)
  router.get('/check-duplicate', patrimoineController.wrap('checkDuplicate'));
  router.get('/types', cachePublic, patrimoineController.wrap('getTypes'));
  // Plats de la page Gastronomie (articles des sections Gastronomie des lieux)
  router.get('/gastronomie', cachePublic, conditionalCache(300), patrimoineController.wrap('plats'));
  // « À lire » de la page d'accueil : derniers articles publiés
  router.get('/a-lire', cachePublic, conditionalCache(300), patrimoineController.wrap('aLire'));
  router.get('/map', cachePublic, patrimoineController.wrap('getMap'));
  // Carte d'exploration : ~1 000 lieux, une requête lourde ; gardée 5 min sur le serveur (Redis), effacée à chaque
  // modification d'un lieu (CARTE_A_JOUR, en tête du routeur)
  router.get('/carte-exploration', cachePublic, conditionalCache(300, { sansParametres: true }), patrimoineController.wrap('getCarteExploration'));
  router.get('/monuments/:type', patrimoineController.wrap('getByType'));
  router.get('/vestiges/:type', patrimoineController.wrap('getByType'));
  // optionalAuth : le créateur d'un site non publié peut voir sa propre fiche
  router.get('/:id/galerie', optionalAuth, validateId(), patrimoineController.wrap('getGalerie'));
  router.get('/:id/carte-visite', optionalAuth, validateId(), patrimoineController.wrap('getCarteVisite'));
  router.get('/:id/qrcode', validateId(), patrimoineController.wrap('getQRCode'));

  router.get('/:id/intervenants', validateId(), patrimoineController.wrap('personnalites'));

  router.get('/:id', optionalAuth, validateId(), patrimoineController.wrap('getById'));

  // ============================================================================
  // ROUTES AUTHENTIFIÉES
  // ============================================================================

  router.post('/:id/noter', authenticate, requireVerifiedEmail, validateId(),
    [body('note').isInt({ min: 1, max: 5 }).withMessage(msg('validation.note1a5'))],
    handleValidationErrors,
    patrimoineController.wrap('noter'));
  router.post('/:id/favoris', authenticate, validateId(), patrimoineController.wrap('ajouterFavoris'));
  router.delete('/:id/favoris', authenticate, validateId(), patrimoineController.wrap('retirerFavoris'));
  // Site inexistant : refusé avant de recevoir le fichier (avant, le fichier partait sur Cloudinary)
  const siteExiste = avantEnvoi(async (req) => {
    const site = models.Lieu ? await models.Lieu.findByPk(parseInt(req.params.id, 10), { attributes: ['id_lieu'] }) : null;
    if (!site) { const e = new Error('Site introuvable'); e.statusCode = 404; e.code = 'NOT_FOUND'; throw e; }
  });
  // Voix enregistrée depuis le téléphone : un seul fichier, une seule piste audio, accord de la personne
  router.post('/:id/medias/voix', authenticate, proOuAuteurDuLieuEnAttente, validateId(), ...limiteEnvois, siteExiste,
    ...secureDiskUpload({
      field: 'medias', mimes: VOIX_MIMES, maxFileSize: MAX_VOIX_SIZE, maxFiles: 1,
      controle: async (file, req) => {
        // Accord vérifié avant l'envoi vers Cloudinary (champ placé avant le fichier dans le formulaire)
        const accord = req.body?.accord;
        if (accord !== 'true' && accord !== '1') return req.t ? req.t('validation.accordVoix') : 'Accord de la personne enregistrée requis';
        const type = await typeVoixFichier(file.path, file.mimetype);
        if (!type) return 'Seul un enregistrement audio est accepté ici.';
        file.mimetype = type; // rangé et enregistré comme audio
        return null;
      }
    }),
    [
      body('langue').optional({ values: 'falsy' }).isIn(LANGUES_AUDIO).withMessage(msg('validation.langueInvalide')),
      body('parler').optional().isString().isLength({ max: 100 }).withMessage(msg('validation.parlerTropLong')),
      body('credit').optional().isString().isLength({ max: 150 }).withMessage(msg('validation.nomVoixTropLong')),
      body('accord').custom(v => v === 'true' || v === '1' || v === true).withMessage(msg('validation.accordVoix')),
      body('partage_ouvert').optional().isIn(['true', 'false', '1', '0'])
    ],
    handleValidationErrors,
    (req, res, next) => { req.voixEnregistree = true; next(); },
    patrimoineController.wrap('uploadMedias'));
  router.post('/:id/medias', authenticate, proOuAuteurDuLieuEnAttente, validateId(), ...limiteEnvois, siteExiste,
    ...secureDiskUpload({ field: 'medias', mimes: MEDIA_MIMES, maxFileSize: MAX_MEDIA_SIZE, maxFiles: 10 }),
    [body('langue').optional({ values: 'falsy' }).isIn(LANGUES_AUDIO).withMessage(msg('validation.langueInvalide'))],
    handleValidationErrors,
    patrimoineController.wrap('uploadMedias'));
  // Ordre de visite des points d'un site (créateur du site ou modération, vérifié par le service)
  router.put('/:id/points/ordre', authenticate, validateId(),
    [body('ordre').isArray({ min: 1, max: 200 }).withMessage(msg('validation.ordrePoints'))],
    handleValidationErrors,
    patrimoineController.wrap('reordonnerPoints'));
  router.delete('/:id/medias/:mediaId', authenticate, requireModerationOuPro, validateId(), validateId('mediaId'), patrimoineController.wrap('deleteMedia'));
  // Crédit (photographe ou source) et licence d'une photo
  router.patch('/:id/medias/:mediaId', authenticate, requireVerifiedEmail, requireModerationOuPro, validateId(), validateId('mediaId'),
    patrimoineController.wrap('updateMediaCredit'));
  router.put('/:id/horaires', authenticate, validateId(), patrimoineController.wrap('updateHoraires'));

  // Historique des textes du lieu, et retour à une version précédente (administration)
  router.get('/:id/historique', authenticate, requireModeration, validateId(), patrimoineController.wrap('historique'));
  router.post('/:id/historique/:idHistorique/restaurer', authenticate, requireModeration, validateId(), validateId('idHistorique'),
    patrimoineController.wrap('restaurerVersion'));

  // Enrichir les détails culturels d'un site (contribution collaborative)
  router.patch('/:id/detail', authenticate, validateId(),
    validateStringLengths,
    handleValidationErrors,
    patrimoineController.wrap('enrichDetail'));

  // Intervenants / personnalités d'un site patrimoine
  router.post('/:id/intervenants', authenticate, validateId(),
    [
      body('id_intervenant').isInt({ min: 1 }).withMessage(msg('validation.personneRequise')),
      body('role_sur_site').optional().isLength({ max: 80 }).withMessage(msg('validation.roleTropLong')),
      body('periode').optional().isLength({ max: 100 }).withMessage(msg('validation.periodeTropLongue')),
      body('contexte').optional().isLength({ max: 5000 }).withMessage(msg('validation.contexteTropLong')),
      body('ordre').optional().isInt({ min: 0 }).withMessage(msg('validation.ordreInvalide')),
    ],
    handleValidationErrors,
    patrimoineController.wrap('rattacherPersonnalite'));

  // Retirer une personnalité : modération, contributeur qui l'a rattachée ou créateur du site
  router.delete('/:id/intervenants/:lieuIntervenantId', authenticate, validateId(), validateId('lieuIntervenantId'),
    patrimoineController.wrap('retirerPersonnalite'));

  // Nouvelle personnalité (fiche + rattachement) : professionnels validés et modération
  router.post('/:id/personnalites', authenticate, requireModerationOuPro, validateId(),
    [
      body('nom').custom(v => aUnTexte(v)).withMessage(msg('validation.nomRequis')),
      body('titre_professionnel').optional({ values: 'falsy' }).isString().isLength({ max: 255 }),
      body('date_naissance').optional({ values: 'falsy' }).isISO8601(),
      body('date_deces').optional({ values: 'falsy' }).isISO8601(),
      body('lieu_naissance').optional({ values: 'falsy' }).isString().isLength({ max: 255 }),
      body('lieu_deces').optional({ values: 'falsy' }).isString().isLength({ max: 255 }),
      body('photo_url').optional({ values: 'falsy' }).isURL(),
      body('wikipedia_url').optional({ values: 'falsy' }).isURL(),
      body('role_sur_site').optional({ values: 'falsy' }).isLength({ max: 80 }),
      body('periode').optional({ values: 'falsy' }).isLength({ max: 100 }),
      body('contexte').optional({ values: 'falsy' }).isLength({ max: 5000 })
    ],
    handleValidationErrors,
    patrimoineController.wrap('creerPersonnalite'));

  // Pages détaillées : articles de l'éditeur avancé reliés à une section du site
  const SECTIONS_PAGES = ['histoire', 'architecture', 'traditions', 'gastronomie', 'artisanat_local', 'personnalites', 'infos_pratiques', 'referencesHistoriques'];
  router.get('/:id/pages', optionalAuth, validateId(), patrimoineController.wrap('pagesDetaillees'));
  // Fil d'un article : lieux (et sections) et personnalités auxquels il est relié
  router.get('/article-contexte/:idOeuvre', validateId('idOeuvre'), patrimoineController.wrap('contexteArticle'));
  router.post('/:id/pages', authenticate, requireModerationOuPro, validateId(),
    [
      body('id_oeuvre').isInt({ min: 1 }).withMessage(msg('validation.articleInvalide')),
      body('section_patrimoine').isIn(SECTIONS_PAGES).withMessage(msg('validation.sectionInvalide'))
    ],
    handleValidationErrors,
    patrimoineController.wrap('lierPage'));
  router.delete('/:id/pages/:lieuOeuvreId', authenticate, validateId(), patrimoineController.wrap('retirerPage'));

  // Œuvres reliées à un lieu par leur propriétaire (retrait : DELETE /:id/pages/:lieuOeuvreId)
  router.get('/oeuvre-lieux/:idOeuvre', optionalAuth, validateId('idOeuvre'), patrimoineController.wrap('lieuxDeOeuvre'));
  router.get('/:id/oeuvres-liees', optionalAuth, validateId(), patrimoineController.wrap('oeuvresLiees'));
  router.post('/:id/oeuvres-liees', authenticate, createContentLimiter, validateId(),
    [body('id_oeuvre').isInt({ min: 1 }).withMessage(msg('validation.oeuvreInvalide'))],
    handleValidationErrors,
    patrimoineController.wrap('lierOeuvre'));

  // ============================================================================
  // MONUMENTS ET VESTIGES — ajout / modification depuis la fiche enrichissement,
  // suppression par la modération
  // ============================================================================

  const champsElement = (types, creation) => [
    creation
      ? body('nom').isObject().custom(v => aUnTexte(v)).withMessage(msg('validation.nomUneLangue'))
      : body('nom').optional().isObject(),
    creation ? body('type').isIn(types).withMessage(msg('validation.invalidType')) : body('type').optional().isIn(types),
    body('description').optional().isObject(),
  ];
  for (const [chemin, genre, types] of [['monuments', 'monument', MONUMENT_TYPES], ['vestiges', 'vestige', VESTIGE_TYPES]]) {
    const avecGenre = (req, res, next) => { req.genreElement = genre; next(); };
    router.post(`/:id/${chemin}`, authenticate, validateId(), champsElement(types, true), handleValidationErrors,
      avecGenre, patrimoineController.wrap('ajouterElement'));
    router.patch(`/:id/${chemin}/:idElement`, authenticate, validateId(), validateId('idElement'), champsElement(types, false),
      handleValidationErrors, avecGenre, patrimoineController.wrap('modifierElement'));
    router.delete(`/:id/${chemin}/:idElement`, authenticate, requireModeration, validateId(), validateId('idElement'),
      avecGenre, patrimoineController.wrap('supprimerElement'));
  }

  // Articles patrimoine (blocs éditeur riche liés à un lieu + section)
  router.get('/:id/articles', optionalAuth, validateId(), patrimoineController.wrap('blocs'));

  // Articles : modération et professionnels validés (comme la modification du site)
  router.post('/:id/articles', authenticate, requireModerationOuPro, validateId(),
    [
      body('type_block').isIn(['text', 'heading', 'image', 'video', 'citation', 'code', 'list', 'table', 'separator', 'embed']).withMessage(msg('validation.typeBlocInvalide')),
      body('section_patrimoine').isIn(['histoire', 'architecture', 'traditions', 'gastronomie', 'artisanat_local', 'personnalites', 'infos_pratiques', 'referencesHistoriques']).withMessage(msg('validation.sectionInvalide')),
      body('contenu').optional().isLength({ max: 10000 }).withMessage(msg('validation.contenuTropLong')),
    ],
    handleValidationErrors,
    patrimoineController.wrap('ajouterBloc'));

  router.delete('/:id/articles/:blockId', authenticate, requireModeration, validateId(), validateId('blockId'),
    patrimoineController.wrap('supprimerBloc'));

  // ============================================================================
  // ROUTES ADMIN
  // ============================================================================

  router.get('/admin/stats', authenticate, requireRole(['Admin']), patrimoineController.wrap('getStats'));
  // Création de site : tout membre à l'e-mail vérifié. Équipe et professionnels validés : publié tout de
  // suite ; les autres : en attente, l'équipe relit (écran des propositions)
  router.post('/', authenticate, requireVerifiedEmail,
    createContentLimiter,
    validateStringLengths,
    validateGPS,
    [
      body('nom').notEmpty().withMessage(msg('validation.nomRequis')),
      body('typePatrimoine').optional().isIn(TYPES_PATRIMOINE).withMessage(msg('validation.typePatrimoineInvalide')),
      body('communeId').optional().isInt({ min: 1 }).withMessage(msg('validation.communeInvalide')),
      body('latitude').optional().isFloat({ min: -90, max: 90 }).withMessage(msg('validation.invalidLatitude')),
      body('longitude').optional().isFloat({ min: -180, max: 180 }).withMessage(msg('validation.invalidLongitude')),
      body('id_lieu_parent').optional({ values: 'null' }).isInt({ min: 1 }).withMessage(msg('validation.siteParentInvalide')),
      body('ordre_visite').optional({ values: 'null' }).isInt({ min: 0, max: 10000 }).withMessage(msg('validation.ordreVisiteInvalide')),
      body('repere').optional({ values: 'null' }).isObject().withMessage(msg('validation.repereMultilingue')),
    ],
    handleValidationErrors,
    patrimoineController.wrap('create'));
  router.put('/:id', authenticate, requireModerationOuPro, validateId(),
    validateStringLengths,
    validateGPS,
    // Type faux : 400 ici au lieu d'une erreur MySQL (500). Vide = inchangé, comme le service.
    [body('typePatrimoine').optional({ values: 'falsy' }).isIn(TYPES_PATRIMOINE).withMessage(msg('validation.typePatrimoineInvalide')),
      // Statut de protection (2026-12-04) : vide = effacé ; réservé à la modération (CHAMPS_MODIFIABLES_CREATEUR)
      body('protection').optional({ values: 'falsy' }).isIn(PROTECTIONS_NATIONALES).withMessage(msg('validation.protectionInvalide')),
      body('protection_date').optional({ values: 'falsy' }).isISO8601({ strict: true }).withMessage(msg('validation.dateProtectionInvalide')),
      body('protection_reference').optional({ values: 'falsy' }).isString().isLength({ max: 200 }).withMessage(msg('validation.referenceProtectionTropLongue')),
      body('unesco').optional({ values: 'falsy' }).isIn(STATUTS_UNESCO_LIEU).withMessage(msg('validation.unescoInvalide')),
      body('unesco_annee').optional({ values: 'falsy' }).isInt({ min: 1978, max: 2100 }).withMessage(msg('validation.anneeInvalide')),
      body('parc_culturel').optional({ values: 'falsy' }).isIn(PARCS_CULTURELS).withMessage(msg('validation.parcCulturelInvalide'))],
    handleValidationErrors,
    patrimoineController.wrap('update'));
  router.delete('/:id', authenticate, requireRole(['Admin']), validateId(), patrimoineController.wrap('delete'));

  return router;
};

module.exports = initPatrimoineRoutes;
module.exports.ECRITURES_CARTE = ECRITURES_CARTE;
