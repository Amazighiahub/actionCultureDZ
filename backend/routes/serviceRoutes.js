/**
 * Routes pour les services culturels
 * Utilise le pattern Controller → Service → Repository
 */

const express = require('express');
const { publicHttpCache, conditionalCache } = require('../middlewares/cacheMiddleware');
const { param, body } = require('express-validator');
const serviceController = require('../controllers/serviceController');
const { handleValidationErrors, validateId, validateStringLengths, validateGPS } = require('../middlewares/validationMiddleware');
const { createContentLimiter, mediasLimiter, statsServiceLimiter } = require('../middlewares/rateLimitMiddleware');
const asyncHandler = require('../utils/asyncHandler');
const { msg } = require('../utils/messageValidation');

const initServiceRoutes = (models, authMiddleware) => {
  const router = express.Router();
  const { authenticate, optionalAuth, requireRole, requireValidatedProfessional, requireVerifiedEmail } = authMiddleware;

  // ============================================================================
  // ROUTES PUBLIQUES
  // ============================================================================

  router.get('/', asyncHandler((req, res) => serviceController.list(req, res)));
  router.get('/search', asyncHandler((req, res) => serviceController.search(req, res)));
  // Page « Services aux visiteurs » : services validés, filtres type / wilaya / texte
  // Même réponse pour tous : gardée 3 minutes, comme les listes publiques (audit V11 BDD-7)
  // Cache serveur 3 min : jusqu'à 500 services relus avec leurs lieux à chaque filtre (analyse V12, P5)
  router.get('/annuaire', conditionalCache(180), publicHttpCache(180), asyncHandler((req, res) => serviceController.annuaire(req, res)));
  router.get('/lieu/:lieuId', asyncHandler((req, res) => serviceController.getByLieu(req, res)));

  // ============================================================================
  // ROUTES AUTHENTIFIÉES (specific paths BEFORE :id catch-all)
  // ============================================================================

  router.get('/my/list', authenticate, asyncHandler((req, res) => serviceController.getMyServices(req, res)));

  // ============================================================================
  // ROUTES ADMIN (specific paths BEFORE :id catch-all)
  // ============================================================================

  router.get('/admin/pending', authenticate, requireRole(['Admin', 'Moderateur']), asyncHandler((req, res) => serviceController.getPending(req, res)));
  // Tous les services des professionnels (?statut=en_attente|valide|rejete), pour la modération
  router.get('/admin/list', authenticate, requireRole(['Admin', 'Moderateur']), asyncHandler((req, res) => serviceController.listForModeration(req, res)));
  router.get('/admin/stats', authenticate, requireRole(['Admin']), asyncHandler((req, res) => serviceController.getStats(req, res)));

  // ============================================================================
  // ROUTES AVEC :id (après les routes spécifiques)
  // ============================================================================

  router.get('/:id', optionalAuth, validateId(), asyncHandler((req, res) => serviceController.getById(req, res)));
  // Réservé aux professionnels validés (comme les œuvres et les événements)
  router.post('/', authenticate, requireValidatedProfessional,
    createContentLimiter,
    validateStringLengths,
    validateGPS,
    [
      body('nom').notEmpty().withMessage(msg('validation.nomServiceRequis')),
      body('type_service').optional().notEmpty().withMessage(msg('validation.typeServiceRequis')),
      // Champs facultatifs : le formulaire envoie '' ou null quand ils sont laissés vides
      body('email').optional({ values: 'falsy' }).isEmail().withMessage(msg('auth.invalidEmail')),
      body('telephone').optional({ values: 'falsy' }).matches(/^[0-9+\-\s()]{8,20}$/).withMessage(msg('validation.telephoneInvalide')),
      body('site_web').optional({ values: 'falsy' }).isURL().withMessage(msg('validation.invalidWebsite')),
      body('tarif_min').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage(msg('validation.tarifMinInvalide')),
      body('tarif_max').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage(msg('validation.tarifMaxInvalide')),
    ],
    handleValidationErrors,
    asyncHandler((req, res) => serviceController.create(req, res)));
  router.put('/:id', authenticate, validateId(),
    validateStringLengths,
    validateGPS,
    asyncHandler((req, res) => serviceController.update(req, res)));
  router.delete('/:id', authenticate, validateId(), asyncHandler((req, res) => serviceController.delete(req, res)));
  // Galerie de photos (10 au plus) et menus en PDF ou image (3 au plus) : le professionnel ou la modération
  router.post('/:id/medias', authenticate, requireVerifiedEmail, mediasLimiter, validateId(),
    [
      body('type').isIn(['photo', 'menu']).withMessage(msg('validation.invalidStatus')),
      body('url').isString().isLength({ min: 10, max: 500 }).withMessage(msg('validation.lienInvalide')),
      body('nom').optional({ values: 'falsy' }).isString().isLength({ max: 100 }).withMessage(msg('validation.texteTropLong', { max: 100 })),
    ],
    handleValidationErrors,
    asyncHandler((req, res) => serviceController.ajouterMedia(req, res)));
  router.delete('/:id/medias/:idMedia', authenticate, validateId(), validateId('idMedia'),
    asyncHandler((req, res) => serviceController.retirerMedia(req, res)));
  // Statistiques pour le professionnel : signal d'une vue ou d'un clic (sans compte ni IP), et lecture
  router.post('/:id/stat', optionalAuth, statsServiceLimiter, validateId(),
    [body('action').isIn(['vue', 'whatsapp', 'reservation', 'appel']).withMessage(msg('validation.invalidStatus'))],
    handleValidationErrors,
    asyncHandler((req, res) => serviceController.compterStat(req, res)));
  router.get('/:id/stats', authenticate, validateId(), asyncHandler((req, res) => serviceController.statistiques(req, res)));
  router.get('/:id/menus/:idMedia/menu.pdf', optionalAuth, validateId(), validateId('idMedia'),
    asyncHandler((req, res) => serviceController.menuPdf(req, res)));

  // Admin actions sur :id
  router.post('/:id/validate', authenticate, requireRole(['Admin', 'Moderateur']), validateId(), asyncHandler((req, res) => serviceController.validate(req, res)));
  router.post('/:id/reject', authenticate, requireRole(['Admin', 'Moderateur']), validateId(), asyncHandler((req, res) => serviceController.reject(req, res)));

  return router;
};

module.exports = initServiceRoutes;
