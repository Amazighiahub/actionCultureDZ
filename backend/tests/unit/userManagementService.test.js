/**
 * Tests unitaires pour DashboardUserManagementService
 */

const DashboardUserManagementService = require('../../services/dashboard/userManagementService');

describe('DashboardUserManagementService', () => {
  let service;
  let mockModels;
  let mockUserRepo;

  beforeEach(() => {
    mockUserRepo = {
      findById: jest.fn(),
      findWithRoles: jest.fn(),
      findAllFiltered: jest.fn(),
      findPendingNonVisiteurs: jest.fn(),
      findDetailsWithRoles: jest.fn(),
      findForExport: jest.fn(),
      searchFiltered: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      hardDeleteUser: jest.fn(),
      count: jest.fn(),
      withTransaction: jest.fn(async (cb) => cb({}))
    };

    mockModels = {
      Role: { findByPk: jest.fn() },
      UserRole: {
        findOne: jest.fn().mockResolvedValue(null),
        destroy: jest.fn(),
        create: jest.fn(),
        bulkCreate: jest.fn()
      },
      Notification: { create: jest.fn() }
    };

    service = new DashboardUserManagementService(mockModels, { user: mockUserRepo });
  });

  // =========================================================================
  // deleteUser
  // =========================================================================
  describe('deleteUser', () => {
    it('should throw if user not found', async () => {
      mockUserRepo.findWithRoles.mockResolvedValue(null);
      await expect(service.deleteUser(99, 1)).rejects.toThrow('Utilisateur non trouvé');
    });

    it('should throw CANNOT_DELETE_ADMIN for admin user', async () => {
      mockUserRepo.findWithRoles.mockResolvedValue({
        id_user: 2,
        Roles: [{ nom_role: 'Admin' }]
      });
      await expect(service.deleteUser(2, 1)).rejects.toThrow('CANNOT_DELETE_ADMIN');
    });

    it('should throw CANNOT_DELETE_ADMIN for super admin user', async () => {
      mockUserRepo.findWithRoles.mockResolvedValue({
        id_user: 2,
        Roles: [{ nom_role: 'Super Admin' }]
      });
      await expect(service.deleteUser(2, 1)).rejects.toThrow('CANNOT_DELETE_ADMIN');
    });

    it('should throw CANNOT_DELETE_SELF', async () => {
      mockUserRepo.findWithRoles.mockResolvedValue({
        id_user: 1,
        Roles: [{ nom_role: 'User' }]
      });
      await expect(service.deleteUser(1, 1)).rejects.toThrow('CANNOT_DELETE_SELF');
    });

    it('should perform soft delete by default', async () => {
      mockUserRepo.findWithRoles.mockResolvedValue({
        id_user: 5, email: 'u@test.com', Roles: []
      });
      mockUserRepo.update.mockResolvedValue(true);

      const result = await service.deleteUser(5, 1);

      expect(result.type).toBe('soft');
      expect(mockUserRepo.update).toHaveBeenCalledWith(5, { statut: 'inactif' });
      expect(mockUserRepo.hardDeleteUser).not.toHaveBeenCalled();
    });

    it('should perform hard delete when option is set', async () => {
      mockUserRepo.findWithRoles.mockResolvedValue({
        id_user: 5, email: 'u@test.com', nom: 'Test', prenom: 'User',
        type_user: 'artiste', Roles: []
      });
      mockUserRepo.hardDeleteUser.mockResolvedValue(true);

      const result = await service.deleteUser(5, 1, { hardDelete: true });

      expect(result.type).toBe('hard');
      expect(result.deleted).toBe(true);
      expect(result.userId).toBe(5);
      expect(mockUserRepo.hardDeleteUser).toHaveBeenCalledWith(5, expect.objectContaining({ adminId: 1 }));
    });
  });

  // =========================================================================
  // changeUserRole
  // =========================================================================
  describe('changeUserRole', () => {
    it('should throw if user not found', async () => {
      mockUserRepo.findById.mockResolvedValue(null);
      await expect(service.changeUserRole(99, 1, 1)).rejects.toThrow('Utilisateur non trouvé');
    });

    it('should throw if role not found', async () => {
      mockUserRepo.findById.mockResolvedValue({ id_user: 1 });
      mockModels.Role.findByPk.mockResolvedValue(null);
      await expect(service.changeUserRole(1, 99, 7)).rejects.toThrow('Rôle non trouvé');
    });

    it('should destroy old roles and create new one in transaction', async () => {
      mockUserRepo.findById.mockResolvedValue({ id_user: 5 });
      mockModels.Role.findByPk.mockResolvedValue({ id_role: 2, nom_role: 'Admin' });

      const result = await service.changeUserRole(5, 2, 1);

      expect(mockUserRepo.withTransaction).toHaveBeenCalled();
      expect(mockModels.UserRole.destroy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_user: 5 } })
      );
      expect(mockModels.UserRole.create).toHaveBeenCalledWith(
        expect.objectContaining({ id_user: 5, id_role: 2, attribue_par: 1 }),
        expect.any(Object)
      );
      expect(result.role.nom_role).toBe('Admin');
    });
  });

  // =========================================================================
  // resetUserPassword
  // =========================================================================
  describe('resetUserPassword', () => {
    it('should throw if user not found', async () => {
      mockUserRepo.findById.mockResolvedValue(null);
      await expect(service.resetUserPassword(99)).rejects.toThrow('Utilisateur non trouvé');
    });

    it('aucun mot de passe renvoyé à l’administrateur ; lien envoyé par e-mail ; sessions coupées', async () => {
      const demande = jest.fn().mockResolvedValue({ expiresIn: '2 heures' });
      service.emailVerificationService = { requestPasswordReset: demande };
      mockUserRepo.findById.mockResolvedValue({ id_user: 1, email: 'personne@example.com' });
      mockUserRepo.update.mockResolvedValue(true);

      const result = await service.resetUserPassword(1);

      expect(result).toEqual({ success: true, lienEnvoye: true });
      expect(JSON.stringify(result)).not.toMatch(/password|mdp/i);
      expect(demande).toHaveBeenCalledWith('personne@example.com', null);
      expect(mockUserRepo.update).toHaveBeenCalledWith(1, expect.objectContaining({
        refresh_token: null, password_changed_at: expect.any(Date)
      }));
    });
  });

  // =========================================================================
  // bulkUserAction
  // =========================================================================
  describe('bulkUserAction', () => {
    it('should validate users in batch with updateMany', async () => {
      mockUserRepo.updateMany.mockResolvedValue(true);

      const result = await service.bulkUserAction('validate', [1, 2, 3], {}, 10);

      expect(mockUserRepo.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ id_user: expect.any(Object) }),
        expect.objectContaining({ statut: 'actif', id_user_validate: 10 })
      );
      expect(result.success).toEqual([1, 2, 3]);
    });

    it('should change roles in transaction', async () => {
      const result = await service.bulkUserAction('change_role', [1, 2], { role_id: 5 }, 10);

      expect(mockUserRepo.withTransaction).toHaveBeenCalled();
      expect(mockModels.UserRole.destroy).toHaveBeenCalled();
      expect(mockModels.UserRole.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ id_user: 1, id_role: 5 }),
          expect.objectContaining({ id_user: 2, id_role: 5 })
        ]),
        expect.any(Object)
      );
      expect(result.success).toEqual([1, 2]);
    });

    it('suppression groupée : suppression complète une par une, administrateur protégé, erreurs rapportées', async () => {
      mockUserRepo.findWithRoles.mockImplementation(async (id) => (
        id === 3 ? { id_user: 3, id_type_user: 29, Roles: [] } : { id_user: id, id_type_user: 1, Roles: [], email: `membre${id}@example.com` }
      ));
      mockUserRepo.hardDeleteUser.mockResolvedValue({ files: [] });

      const result = await service.bulkUserAction('delete', [1, 2, 3], {}, 10);

      expect(mockUserRepo.hardDeleteUser).toHaveBeenCalledTimes(2);
      expect(mockUserRepo.hardDeleteUser).toHaveBeenCalledWith(1, expect.objectContaining({ adminId: 10 }));
      expect(result.success).toEqual([1, 2]);
      expect(result.errors).toEqual([{ id: 3, error: 'CANNOT_DELETE_ADMIN' }]);
    });

    it('should deactivate users in batch via updateMany', async () => {
      mockUserRepo.updateMany.mockResolvedValue(true);
      mockUserRepo.findWithRoles.mockImplementation(async id => ({ id_user: id, id_type_user: 2, Roles: [] }));

      const result = await service.bulkUserAction('deactivate', [1, 2], {}, 10);

      expect(mockUserRepo.updateMany).toHaveBeenCalledTimes(1);
      expect(result.success).toEqual([1, 2]);
    });

    it('should activate users in parallel via Promise.allSettled', async () => {
      // reactivateUser is called for each user
      service.reactivateUser = jest.fn()
        .mockResolvedValueOnce(true)
        .mockRejectedValueOnce(new Error('DB error'));

      const result = await service.bulkUserAction('activate', [1, 2], {}, 10);

      expect(result.success).toEqual([1]);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].userId).toBe(2);
    });
  });

  // =========================================================================
  // getUserDetails
  // =========================================================================
  describe('getUserDetails', () => {
    it('should return user details', async () => {
      const mockUser = { id_user: 1, nom: 'Test', Roles: [] };
      mockUserRepo.findDetailsWithRoles.mockResolvedValue(mockUser);

      const result = await service.getUserDetails(1);
      expect(result).toEqual(mockUser);
    });

    it('should throw if user not found', async () => {
      mockUserRepo.findDetailsWithRoles.mockResolvedValue(null);
      await expect(service.getUserDetails(99)).rejects.toThrow('Utilisateur non trouvé');
    });
  });

  // =========================================================================
  // validateUserAction
  // =========================================================================
  describe('validateUserAction', () => {
    it('should throw for visitor users', async () => {
      mockUserRepo.findById.mockResolvedValue({ id_user: 1, id_type_user: 1, statut: 'en_attente_validation' });
      await expect(service.validateUserAction(1, { valide: true, validateur_id: 2 }))
        .rejects.toThrow('Les visiteurs n\'ont pas besoin de validation');
    });

    it('should throw if user already processed', async () => {
      mockUserRepo.findById.mockResolvedValue({ id_user: 1, id_type_user: 2, statut: 'actif' });
      await expect(service.validateUserAction(1, { valide: true, validateur_id: 2 }))
        .rejects.toThrow('Cet utilisateur a déjà été traité');
    });

    it('should validate user and create notification', async () => {
      const mockUser = { id_user: 1, id_type_user: 2, statut: 'en_attente_validation', nom: 'A', prenom: 'B', email: 'a@b.c', reload: jest.fn() };
      mockUserRepo.findById.mockResolvedValue(mockUser);
      mockUserRepo.updateMany.mockResolvedValue([1]);

      const result = await service.validateUserAction(1, { valide: true, validateur_id: 2 });

      expect(mockUserRepo.updateMany).toHaveBeenCalledWith({ id_user: 1, statut: 'en_attente_validation' }, expect.objectContaining({ statut: 'actif' }));
      expect(mockModels.Notification.create).toHaveBeenCalledWith(expect.objectContaining({ type_notification: 'validation_compte' }));
      expect(result.success).toBe(true);
    });

    it('audit V14 S3 : déjà traité par un autre administrateur entre-temps → 409, personne n’est prévenu', async () => {
      const mockUser = { id_user: 1, id_type_user: 2, statut: 'en_attente_validation', nom: 'A', prenom: 'B', email: 'a@b.c', reload: jest.fn() };
      mockUserRepo.findById.mockResolvedValue(mockUser);
      mockUserRepo.updateMany.mockResolvedValue([0]);
      mockModels.Notification.create.mockClear();
      await expect(service.validateUserAction(1, { valide: true, validateur_id: 2 })).rejects.toMatchObject({ statusCode: 409 });
      expect(mockModels.Notification.create).not.toHaveBeenCalled();
    });

    it('should reject user with reason', async () => {
      const mockUser = { id_user: 1, id_type_user: 2, statut: 'en_attente_validation', nom: 'A', prenom: 'B', email: 'a@b.c', reload: jest.fn() };
      mockUserRepo.findById.mockResolvedValue(mockUser);
      mockUserRepo.updateMany.mockResolvedValue([1]);

      const result = await service.validateUserAction(1, { valide: false, validateur_id: 2, raison: 'Documents manquants' });

      expect(mockUserRepo.updateMany).toHaveBeenCalledWith({ id_user: 1, statut: 'en_attente_validation' }, expect.objectContaining({ statut: 'rejete', raison_rejet: 'Documents manquants' }));
      expect(mockModels.Notification.create).toHaveBeenCalledWith(expect.objectContaining({ type_notification: 'message_admin' }));
      expect(result.message).toContain('rejeté');
    });
  });

  // =========================================================================
  // suspendUserAction
  // =========================================================================
  describe('suspendUserAction', () => {
    it('should throw if user not found', async () => {
      mockUserRepo.findById.mockResolvedValue(null);
      await expect(service.suspendUserAction(99, { raison: 'test' })).rejects.toThrow('Utilisateur non trouvé');
    });

    it('should suspend user with reason', async () => {
      const mockUser = { id_user: 1, reload: jest.fn() };
      mockUserRepo.findById.mockResolvedValue(mockUser);
      mockUserRepo.suspend = jest.fn().mockResolvedValue(mockUser);

      const result = await service.suspendUserAction(1, { raison: 'Abus', duree: 30, suspendu_par: 2 });

      // Colonnes réelles du modèle : motif, date de fin et auteur
      expect(mockUserRepo.suspend).toHaveBeenCalledWith(1, 2, 30, 'Abus');
      expect(result.message).toBe('Utilisateur suspendu');
      // Jamais l'objet du compte entier ; les événements à venir pour que l'administration décide (2026-12-12)
      expect(result.data).toEqual(expect.objectContaining({ id_user: 1, evenements_a_venir: expect.any(Array) }));
      expect(result.data).not.toHaveProperty('email');
    });
  });
});


describe('protections entre comptes d’administration', () => {
  function service() {
    const repo = { findById: jest.fn(async (id) => ({ id_user: id, email: 'ancien@example.com' })), update: jest.fn(async (id, d) => ({ id_user: id, ...d })), withTransaction: jest.fn(async (cb) => cb({})) };
    const models = {
      User: { findAll: jest.fn(async ({ where }) => (where?.id_type_user ? [{ id_user: 2 }] : [])) },
      Role: { findByPk: jest.fn(async () => ({ id_role: 1, nom_role: 'Administrateur' })) },
      UserRole: { findOne: jest.fn(), destroy: jest.fn(), create: jest.fn(), bulkCreate: jest.fn() },
    };
    const s = new DashboardUserManagementService(models, { user: repo });
    s.models = models; s.userRepo = repo; s._invalidateUserCache = jest.fn(); s._invalidateUserCacheBulk = jest.fn();
    return { s, repo, models };
  }
  it('un administrateur ne modifie ni l’e-mail, ni le rôle d’un autre administrateur, ni son propre rôle', async () => {
    const { s, repo } = service();
    await expect(s.updateUser(2, { email: 'pirate@example.com' }, 1)).rejects.toThrow(/administration/);
    await expect(s.changeUserRole(2, 3, 1)).rejects.toThrow(/administration/);
    await expect(s.changeUserRole(1, 3, 1)).rejects.toThrow(/propre compte/);
    expect(repo.update).not.toHaveBeenCalled();
  });
  it('un administrateur peut changer le rôle d’un modérateur (compte non administrateur)', async () => {
    const { s, models } = service();
    await s.changeUserRole(4, 3, 1);
    expect(models.UserRole.create).toHaveBeenCalledWith(expect.objectContaining({ id_user: 4, id_role: 3 }), expect.anything());
  });

  it('changement groupé : les comptes d’administration et soi-même sont écartés', async () => {
    const { s, models } = service();
    const r = await s.bulkUserAction('change_role', [1, 2, 5], { role_id: 3 }, 1);
    expect(models.UserRole.bulkCreate).toHaveBeenCalledWith([{ id_user: 5, id_role: 3 }], expect.anything());
    expect(r.errors.map((e) => e.id)).toEqual([1, 2]);
  });
});

describe('UserManagementService.updateUser — e-mail changé par l’administration', () => {
  const service = (autre = null) => {
    const s = Object.create(DashboardUserManagementService.prototype);
    s.models = {
      User: { findOne: jest.fn().mockResolvedValue(autre), findAll: jest.fn().mockResolvedValue([]) },
      EmailVerification: { invalidateUserTokens: jest.fn() }
    };
    s.userRepo = { findById: jest.fn().mockResolvedValue({ id_user: 5, email: 'ancien.fictif@exemple.dz', id_type_user: 1 }), update: jest.fn(async (id, d) => ({ id_user: id, ...d })) };
    s._refuserSiAdministration = jest.fn();
    s._invalidateUserCache = jest.fn();
    return s;
  };

  it('adresse prise par un autre compte : refusée (409), rien écrit', async () => {
    const s = service({ id_user: 9 });
    await expect(s.updateUser(5, { email: 'pris.fictif@exemple.dz' }, 1)).rejects.toMatchObject({ statusCode: 409 });
    expect(s.userRepo.update).not.toHaveBeenCalled();
  });

  it('adresse libre : enregistrée en minuscules, liens envoyés à l’ancienne adresse annulés', async () => {
    const emailService = require('../../services/emailService');
    const envoi = jest.spyOn(emailService, 'sendEmail').mockResolvedValue({ success: true });
    const s = service();
    await s.updateUser(5, { email: ' Nouveau.Fictif@Exemple.dz ' }, 1);
    expect(envoi).toHaveBeenCalledWith('ancien.fictif@exemple.dz', expect.any(String), expect.any(String), null, null, { type: 'securite' });
    envoi.mockRestore();
    expect(s.userRepo.update).toHaveBeenCalledWith(5, expect.objectContaining({ email: 'nouveau.fictif@exemple.dz' }));
    expect(s.models.EmailVerification.invalidateUserTokens).toHaveBeenCalledWith(5);
  });
});
