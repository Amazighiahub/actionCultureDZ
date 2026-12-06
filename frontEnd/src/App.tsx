// Import de la configuration i18n - DOIT être en premier !
import '../i18n/config';

import React, { Suspense } from 'react';
import { Toaster } from "@/components/ui/toaster";
import NouvelleVersion from '@/components/shared/NouvelleVersion';
import { TooltipProvider } from "@/components/ui/tooltip";
import { DirectionProvider } from "@radix-ui/react-direction";
import { useRTL } from "@/hooks/useRTL";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import InvitationInstallation from '@/components/shared/InvitationInstallation';
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { PermissionsProvider, usePermissionsContext } from "@/providers/PermissionsProvider";
import { ProtectedRoute, AdminRoute, ProfessionalRoute } from "@/components/auth/ProtectedRoute";
import { usePermissions } from "@/hooks/usePermissions";
// Import du listener de notifications toast
import NotificationToastListener from '@/components/NotificationToastListener';
import RTLManager from './components/RtlManager';
import ScrollToTop from './components/ScrollToTop';
import SkipLink from './components/SkipLink';
import ErrorBoundary from './components/shared/ErrorBoundary';
import { LanguagePersistenceManager } from '@/hooks/useLanguagePersistence';
import { useToast } from '@/hooks/use-toast';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useTranslation } from 'react-i18next';

// ============================================================================
// LAZY LOADING — Chaque page est chargée à la demande (code splitting)
// ============================================================================

// Pages publiques
const Index = React.lazy(() => import('./pages/index'));
const NotFound = React.lazy(() => import('./pages/NotFound'));
const Patrimoine = React.lazy(() => import('./pages/Patrimoine'));
const PatrimoineDetail = React.lazy(() => import('./pages/PatrimoineDetail'));
const Evenements = React.lazy(() => import('./pages/Evenements'));
const EventDetailsPage = React.lazy(() => import('./pages/EventDetailsPage'));
const Oeuvres = React.lazy(() => import('./pages/Oeuvres'));
const OeuvreDetail = React.lazy(() => import('./pages/oeuvreDetail/OeuvreDetailPage'));
const Artisanat = React.lazy(() => import('./pages/Artisanat'));
const Gastronomie = React.lazy(() => import('./pages/Gastronomie'));
// Section Tamazight et données ouvertes (2026-11-20)
const Tamazight = React.lazy(() => import('./pages/Tamazight'));
// Patrimoine vivant (patrimoine culturel immatériel), fiche du ministère (2026-12-04)
const PatrimoineVivant = React.lazy(() => import('./pages/PatrimoineVivant'));
const PatrimoineVivantDetail = React.lazy(() => import('./pages/PatrimoineVivantDetail'));
const PatrimoineVivantAdmin = React.lazy(() => import('./pages/admin/PatrimoineVivantAdmin'));
const PatrimoineVivantForm = React.lazy(() => import('./pages/admin/PatrimoineVivantForm'));
const FicheMinistere = React.lazy(() => import('./pages/admin/FicheMinistere'));
const DonneesOuvertes = React.lazy(() => import('./pages/DonneesOuvertes'));
const ServicesVisiteurs = React.lazy(() => import('./pages/ServicesVisiteurs'));
const ServiceDetail = React.lazy(() => import('./pages/ServiceDetail'));
const ArtisanatDetail = React.lazy(() => import('./pages/ArtisanatDetail'));
const ProfessionnelPortfolio = React.lazy(() => import('./pages/ProfessionnelPortfolio'));
const Professionnels = React.lazy(() => import('./pages/Professionnels'));
const OrganisationsAnnuaire = React.lazy(() => import('./pages/OrganisationsAnnuaire'));
const Recherche = React.lazy(() => import('./pages/Recherche'));
const WilayaVitrine = React.lazy(() => import('./pages/WilayaVitrine'));
const OrganisationVitrine = React.lazy(() => import('./pages/OrganisationVitrine'));
const ImportCatalogue = React.lazy(() => import('./pages/ImportCatalogue'));
const APropos = React.lazy(() => import('./pages/APropos'));
const ArticleViewPage = React.lazy(() => import('./pages/articles/ArticleViewPage'));
const PagePersonnalite = React.lazy(() => import('./pages/PagePersonnalite'));
const ProposerModification = React.lazy(() => import('./pages/articles/ProposerModification'));

// Pages d'authentification
const Auth = React.lazy(() => import('./pages/Auth'));
const ForgotPassword = React.lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = React.lazy(() => import('./pages/ResetPassword'));
const ConfirmEmailChange = React.lazy(() => import('./pages/ConfirmEmailChange'));
const VerifyEmailPage = React.lazy(() => import('./pages/VerifyEmailPage'));
const VerificationEmailEnvoyee = React.lazy(() => import('./pages/VerificationEmailEnvoyee'));
const NewsletterConfirmer = React.lazy(() => import('./pages/NewsletterConfirmer'));

// Dashboards
const DashboardPro = React.lazy(() => import('./pages/DashboardPro'));
const DashboardAdmin = React.lazy(() => import('./pages/DashboardAdmin'));
const DashboardUser = React.lazy(() => import('./pages/DashboardUser'));
const DevenirProfessionnel = React.lazy(() => import('./pages/DevenirProfessionnel'));

// Pages de création/modification (professionnels)
const AjouterOeuvre = React.lazy(() => import('./pages/ajouterOeuvre'));
const AjouterEvenement = React.lazy(() => import('./pages/AjouterEvenement'));
const AjouterServicePro = React.lazy(() => import('./pages/AjouterServicePro'));
const AjouterPatrimoineRapide = React.lazy(() => import('./pages/AjouterPatrimoineRapide'));
const ModifierPatrimoine = React.lazy(() => import('./pages/ModifierPatrimoine'));
const AjouterArtisanat = React.lazy(() => import('./pages/AjouterArtisanat'));
const AjouterOrganisation = React.lazy(() => import('./pages/AjouterOrganisation'));
const EditArticle = React.lazy(() => import('./pages/articles/edit/EditArticle'));

// Pages admin
// AjouterPatrimoine admin remplacé par AjouterPatrimoineRapide (même formulaire pour tous)

// Pages Programme
const CreateProgrammePage = React.lazy(() => import('./pages/CreateProgrammePage'));
const EditProgrammePage = React.lazy(() => import('./pages/EditProgrammePage'));
const ViewProgrammePage = React.lazy(() => import('./pages/ViewProgrammePage'));

// Pages de gestion

// Pages de notifications
const NotificationsPage = React.lazy(() => import('./pages/notifications/Notifications'));
const MesCommandes = React.lazy(() => import('./pages/MesCommandes'));
const NotificationPreferences = React.lazy(() => import('./pages/notifications/Preferences'));

// ============================================================================
// Composant de chargement pour Suspense
// ============================================================================
const PageLoader = () => {
  const { t } = useTranslation();
  // role="status" : le chargement est annoncé aux lecteurs d'écran
  return (
    <div className="flex items-center justify-center min-h-[60vh]" role="status">
      <div className="flex flex-col items-center gap-4">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" aria-hidden="true" />
        <span className="sr-only">{t('common.loading', 'Chargement...')}</span>
      </div>
    </div>
  );
};


// Composant pour router vers le bon dashboard selon le rôle
const DashboardRouter = () => {
  const { isAdmin, isProfessional, isVisitor } = usePermissions();
  
  if (isAdmin) {
    return <Navigate to="/admin/dashboard" replace />;
  }
  if (isProfessional) {
    return <Navigate to="/dashboard-pro" replace />;
  }
  if (isVisitor) {
    return <Navigate to="/dashboard-user" replace />;
  }
  
  // Par défaut, rediriger vers l'accueil
  return <Navigate to="/" replace />;
};

// Composant wrapper pour les fonctionnalités globales nécessitant l'authentification
const AuthenticatedFeatures = () => {
  const { isAuthenticated } = usePermissionsContext();
  if (!isAuthenticated) return null;
  return <NotificationToastListener />;
};

// Listener global pour les toasts déclenchés depuis httpClient (ex: erreurs HTTP)
const GlobalToastListener = () => {
  const { toast } = useToast();

  React.useEffect(() => {
    const handler = (event: CustomEvent) => {
      const { title, description, variant } = event.detail;
      toast({ title, description, variant: variant === 'destructive' ? 'destructive' : 'default' });
    };
    window.addEventListener('app:toast', handler as EventListener);
    return () => window.removeEventListener('app:toast', handler as EventListener);
  }, [toast]);

  return null;
};

// Bannière affichée quand le navigateur détecte une perte de connexion réseau
const OfflineBanner = () => {
  const isOnline = useOnlineStatus();
  const { t } = useTranslation();
  if (isOnline) return null;
  return (
    <div className="fixed top-0 inset-x-0 z-[100] bg-destructive text-destructive-foreground text-center py-2 text-sm font-medium">
      {t('app.offlineBanner', 'Connexion réseau perdue — les données affichées peuvent ne plus être à jour.')}
    </div>
  );
};

/**
 * Sens d'écriture donné une fois pour toutes aux composants Radix (onglets, listes déroulantes, menus,
 * boutons radio…). Sans lui, ils posaient dir="ltr" même en arabe : l'ancienne règle « tout à droite »
 * le masquait, l'alignement logique (audit V11 UX-3) le rendait visible.
 */
const DirectionComposants = ({ children }: { children: React.ReactNode }) => {
  const { direction } = useRTL();
  return <DirectionProvider dir={direction}>{children}</DirectionProvider>;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <DirectionComposants>
    <TooltipProvider>
      <PermissionsProvider>
        {/* React Router 7 (2026-12-04, failles de la version 6) : les réglages « v7_ » sont devenus le comportement normal */}
        <BrowserRouter>
           {/* Gestionnaire de persistance de langue */}
           <LanguagePersistenceManager />
          {/* Gestionnaire RTL */}
          <RTLManager />
          {/* Lien d'évitement : premier arrêt clavier, saute vers le contenu */}
          <SkipLink />
          {/* Scroll en haut (et focus sur le contenu) à chaque changement de page */}
          <ScrollToTop />
          {/* Bannière offline */}
          <OfflineBanner />
          {/* Listener global pour les notifications toast */}
          <AuthenticatedFeatures />
          {/* Listener pour les toasts httpClient (erreurs HTTP, rate limit, etc.) */}
          <GlobalToastListener />
         
          <Suspense fallback={<PageLoader />}>
          <Routes>
            {/* Routes publiques (canonical = lowercase) */}
            <Route path="/" element={<Index />} />
            <Route path="/patrimoine" element={<ErrorBoundary><Patrimoine /></ErrorBoundary>} />
            <Route path="/patrimoine/services" element={<ErrorBoundary><ServicesVisiteurs /></ErrorBoundary>} />
            <Route path="/patrimoine/:id" element={<ErrorBoundary><PatrimoineDetail /></ErrorBoundary>} />
            <Route path="/services/:id" element={<ErrorBoundary><ServiceDetail /></ErrorBoundary>} />
            <Route path="/evenements" element={<Evenements />} />
            <Route path="/evenements/:id" element={<EventDetailsPage />} />
            <Route path="/oeuvres" element={<Oeuvres />} />
            <Route path="/oeuvres/:id" element={<OeuvreDetail />} />
            <Route path="/artisanat" element={<Artisanat />} />
            <Route path="/artisanat/gastronomie" element={<ErrorBoundary><Gastronomie /></ErrorBoundary>} />
            <Route path="/artisanat/:id" element={<ErrorBoundary><ArtisanatDetail /></ErrorBoundary>} />
            <Route path="/professionnels" element={<ErrorBoundary><Professionnels /></ErrorBoundary>} />
            <Route path="/professionnels/:id" element={<ErrorBoundary><ProfessionnelPortfolio /></ErrorBoundary>} />
            <Route path="/organisations" element={<ErrorBoundary><OrganisationsAnnuaire /></ErrorBoundary>} />
            <Route path="/recherche" element={<ErrorBoundary><Recherche /></ErrorBoundary>} />
            <Route path="/wilayas" element={<ErrorBoundary><WilayaVitrine /></ErrorBoundary>} />
            <Route path="/wilayas/:id" element={<ErrorBoundary><WilayaVitrine /></ErrorBoundary>} />
            <Route path="/organisations/:id" element={<ErrorBoundary><OrganisationVitrine /></ErrorBoundary>} />
            <Route path="/a-propos" element={<ErrorBoundary><APropos /></ErrorBoundary>} />
            <Route path="/tamazight" element={<ErrorBoundary><Tamazight /></ErrorBoundary>} />
            <Route path="/patrimoine-vivant" element={<ErrorBoundary><PatrimoineVivant /></ErrorBoundary>} />
            <Route path="/patrimoine-vivant/:id" element={<ErrorBoundary><PatrimoineVivantDetail /></ErrorBoundary>} />
            <Route path="/donnees-ouvertes" element={<ErrorBoundary><DonneesOuvertes /></ErrorBoundary>} />
            <Route path="/auth" element={<Auth />} />
            {/* Redirects SEO : anciennes URLs PascalCase → lowercase */}
            <Route path="/Patrimoine" element={<Navigate to="/patrimoine" replace />} />
            <Route path="/Evenements" element={<Navigate to="/evenements" replace />} />
            <Route path="/Oeuvres" element={<Navigate to="/oeuvres" replace />} />
            <Route path="/Artisanat" element={<Navigate to="/artisanat" replace />} />
            <Route path="/Auth" element={<Navigate to="/auth" replace />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:token" element={<ResetPassword />} />
            <Route path="/articles/:id" element={<ErrorBoundary><ArticleViewPage /></ErrorBoundary>} />
            <Route path="/articles/:id/proposer" element={<ProtectedRoute><ErrorBoundary><ProposerModification /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/personnalites/:id" element={<ErrorBoundary><PagePersonnalite /></ErrorBoundary>} />
            
            {/* Route dashboard qui redirige selon le rôle */}
            <Route 
              path="/dashboard" 
              element={
                <ProtectedRoute>
                  <DashboardRouter />
                </ProtectedRoute>
              } 
            />
            
            {/* Dashboard Administrateur */}
            <Route 
              path="/admin/dashboard" 
              element={
                <AdminRoute>
                  <DashboardAdmin />
                </AdminRoute>
              } 
            />
            
            {/* Dashboard Professionnel - Uniquement pour les professionnels validés */}
            <Route 
              path="/dashboard-pro" 
              element={
                <ProfessionalRoute>
                  <ErrorBoundary><DashboardPro /></ErrorBoundary>
                </ProfessionalRoute>
              } 
            />
            
            {/* « Devenir professionnel » : demande d'un visiteur connecté (2026-12-06) */}
            <Route
              path="/devenir-professionnel"
              element={
                <ProtectedRoute>
                  <ErrorBoundary><DevenirProfessionnel /></ErrorBoundary>
                </ProtectedRoute>
              }
            />

            {/* Dashboard Visiteur */}
            <Route 
              path="/dashboard-user" 
              element={
                <ProtectedRoute>
                  <ErrorBoundary><DashboardUser /></ErrorBoundary>
                </ProtectedRoute>
              } 
            />
            
            {/* Routes de création - Uniquement pour les professionnels validés */}
            <Route 
              path="/ajouter-oeuvre" 
              element={
                <ProfessionalRoute>
                  <ErrorBoundary><AjouterOeuvre /></ErrorBoundary>
                </ProfessionalRoute>
              } 
            />
            
            <Route 
              path="/editer-article/:id" 
              element={
                <ProfessionalRoute>
                  <ErrorBoundary><EditArticle /></ErrorBoundary>
                </ProfessionalRoute>
              } 
            />
            
            <Route
              path="/ajouter-evenement"
              element={
                <ProfessionalRoute>
                  <ErrorBoundary><AjouterEvenement /></ErrorBoundary>
                </ProfessionalRoute>
              }
            />

            {/* Ancienne adresse : un seul formulaire de service, celui des professionnels */}
            <Route path="/ajouter-service" element={<Navigate to="/ajouter-mon-service" replace />} />

            <Route
              path="/ajouter-mon-service"
              element={
                <ProfessionalRoute>
                  <AjouterServicePro />
                </ProfessionalRoute>
              }
            />

            <Route
              path="/ajouter-patrimoine"
              element={
                <ProtectedRoute>
                  <AjouterPatrimoineRapide />
                </ProtectedRoute>
              }
            />

            <Route
              path="/ajouter-artisanat"
              element={
                <ProfessionalRoute>
                  <AjouterArtisanat />
                </ProfessionalRoute>
              }
            />

            <Route
              path="/ajouter-organisation"
              element={
                <ProfessionalRoute>
                  <AjouterOrganisation />
                </ProfessionalRoute>
              }
            />

            {/* Routes de modification - Réutilisent les pages Ajouter en mode édition */}
            <Route
              path="/modifier-oeuvre/:id"
              element={
                <ProfessionalRoute>
                  <ErrorBoundary><AjouterOeuvre /></ErrorBoundary>
                </ProfessionalRoute>
              }
            />
            <Route
              path="/modifier-evenement/:id"
              element={
                <ProfessionalRoute>
                  <ErrorBoundary><AjouterEvenement /></ErrorBoundary>
                </ProfessionalRoute>
              }
            />
            {/* Page d'une organisation : ses responsables (contrôle par le serveur) */}
            {/* Catalogue d'une maison d'édition (Excel) : ses responsables (contrôle par le serveur) */}
            <Route
              path="/organisations/:id/catalogue"
              element={
                <ProtectedRoute>
                  <ImportCatalogue />
                </ProtectedRoute>
              }
            />
            <Route
              path="/organisations/:id/modifier"
              element={
                <ProtectedRoute>
                  <AjouterOrganisation />
                </ProtectedRoute>
              }
            />
            <Route
              path="/modifier-service/:id"
              element={
                <ProfessionalRoute>
                  <AjouterServicePro />
                </ProfessionalRoute>
              }
            />
            <Route
              path="/modifier-patrimoine/:id"
              element={
                <ProfessionalRoute>
                  <ModifierPatrimoine />
                </ProfessionalRoute>
              }
            />
            <Route
              path="/modifier-artisanat/:id"
              element={
                <ProfessionalRoute>
                  <AjouterArtisanat />
                </ProfessionalRoute>
              }
            />

            {/* Routes Programme */}
            <Route
              path="/programme/creer"
              element={
                <ProfessionalRoute>
                  <ErrorBoundary><CreateProgrammePage /></ErrorBoundary>
                </ProfessionalRoute>
              }
            />
            {/* Les deux pages lisent l'événement et l'activité dans l'adresse */}
            <Route
              path="/programme/modifier/:eventId/:programmeId"
              element={
                <ProfessionalRoute>
                  <EditProgrammePage />
                </ProfessionalRoute>
              }
            />
            <Route path="/programme/:eventId/:programmeId" element={<ErrorBoundary><ViewProgrammePage /></ErrorBoundary>} />

            {/* Ancien formulaire (doublon d'« Ajouter un artisanat », jamais relié) : adresse redirigée */}
            <Route path="/gestion-artisanat" element={<Navigate to="/ajouter-artisanat" replace />} />

            {/* Aliases de compatibilité pour les liens existants */}
            <Route path="/profile" element={<Navigate to="/dashboard-user?onglet=profil" replace />} />
            <Route path="/mes-favoris" element={<Navigate to="/dashboard-user" replace />} />
            {/* Commandes (achats et ventes) : paiement direct au vendeur */}
            <Route path="/mes-commandes" element={<ProtectedRoute><ErrorBoundary><MesCommandes /></ErrorBoundary></ProtectedRoute>} />

            {/* Routes des notifications - Accessibles à tous les utilisateurs connectés */}
            <Route 
              path="/notifications" 
              element={
                <ProtectedRoute>
                  <NotificationsPage />
                </ProtectedRoute>
              } 
            />
            
            <Route 
              path="/notifications/preferences" 
              element={
                <ProtectedRoute>
                  <NotificationPreferences />
                </ProtectedRoute>
              } 
            />

            {/* Compatibilité anciennes URLs en PascalCase */}
            <Route path="/Notifications" element={<Navigate to="/notifications" replace />} />
            <Route path="/notifications/Preferences" element={<Navigate to="/notifications/preferences" replace />} />
            
            {/* Patrimoine vivant - Admin (2026-12-04) */}
            <Route path="/admin/patrimoine-vivant" element={<AdminRoute><PatrimoineVivantAdmin /></AdminRoute>} />
            <Route path="/admin/patrimoine-vivant/ajouter" element={<AdminRoute><PatrimoineVivantForm /></AdminRoute>} />
            <Route path="/admin/patrimoine-vivant/modifier/:id" element={<AdminRoute><PatrimoineVivantForm /></AdminRoute>} />
            <Route path="/admin/patrimoine-vivant/:id/fiche" element={<AdminRoute><FicheMinistere /></AdminRoute>} />

            {/* Routes de gestion du patrimoine - Admin */}
            <Route
              path="/admin/patrimoine/ajouter"
              element={
                <AdminRoute>
                  <AjouterPatrimoineRapide />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/patrimoine/modifier/:id"
              element={
                <AdminRoute>
                  <ModifierPatrimoine />
                </AdminRoute>
              }
            />

            {/* Routes administratives - Redirection vers le dashboard avec l'onglet approprié */}
            <Route path="/admin/*" element={
              <AdminRoute>
                <Routes>
                  <Route path="users" element={<Navigate to="/admin/dashboard?tab=users" replace />} />
                  <Route path="metadata" element={<Navigate to="/admin/dashboard?tab=overview" replace />} />
                  <Route path="validation" element={<Navigate to="/admin/dashboard?tab=users" replace />} />
                  <Route path="*" element={<Navigate to="/admin/dashboard" replace />} />
                </Routes>
              </AdminRoute>
            } />
            
            {/* Routes de vérification email */}
            <Route path="/verification-email-envoyee" element={<VerificationEmailEnvoyee />} />
            <Route path="/newsletter/confirmer" element={<NewsletterConfirmer />} />
            <Route path="/verify-email/:token" element={<VerifyEmailPage />} />
            <Route path="/confirm-email-change/:token" element={<ConfirmEmailChange />} />

            {/* Route catch-all pour 404 */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>

          <InvitationInstallation />
          <Toaster />
          {/* Onglet resté ouvert pendant une mise en ligne : propose de recharger */}
          <NouvelleVersion />
        </BrowserRouter>
      </PermissionsProvider>
    </TooltipProvider>
    </DirectionComposants>
  </QueryClientProvider>
);

export default App;
