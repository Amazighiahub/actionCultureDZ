/**
 * Fenêtre « Gestion de l'événement » (programme, œuvres et articles, participants, documents et photos),
 * commune au tableau de bord du professionnel et à l'administration (2026-11-17 : la responsable
 * crée des événements au nom d'un organisateur et doit pouvoir les gérer).
 *
 * Réseau lent ou coupé (2026-12-11, « fenêtre blanche vide ») : pendant le chargement, un texte
 * « Chargement… » ; si la fenêtre ne peut pas se charger, un message et un bouton « Réessayer »
 * (avant : un rectangle gris sans texte, ou l'erreur remontait jusqu'à la page).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, WifiOff } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { estErreurDeVersion, rechargerPourNouvelleVersion } from '@/utils/rechargementVersion';

type GestionProps = { evenementId: number; evenementNom: string; onglet?: string; onClose: () => void };

/** Nouveau chargement à chaque essai : React garde l'échec d'un React.lazy, il faut en recréer un */
const chargerGestion = () => React.lazy(() => import('@/components/event/GestionEvenement')) as React.LazyExoticComponent<React.ComponentType<GestionProps>>;

/** Rattrape l'échec du chargement de la fenêtre, pour proposer « Réessayer » au lieu d'une page d'erreur */
class GardeChargement extends React.Component<{ secours: React.ReactNode; children: React.ReactNode }, { echec: boolean }> {
  state = { echec: false };

  static getDerivedStateFromError() {
    return { echec: true };
  }

  componentDidCatch(erreur: unknown) {
    // Fichier d'une ancienne version (mise en ligne pendant que la page était ouverte) : recharger une fois
    if (estErreurDeVersion(erreur)) rechargerPourNouvelleVersion();
  }

  render() {
    return this.state.echec ? this.props.secours : this.props.children;
  }
}

const FenetreGestionEvenement: React.FC<{ evenement: EvenementAGerer | null; onClose: () => void }> = ({ evenement, onClose }) => {
  const { t } = useTranslation();
  const [essai, setEssai] = React.useState(0);
  const Gestion = React.useMemo(chargerGestion, [essai]);

  const chargement = (
    <div className="flex h-40 items-center justify-center gap-2 text-muted-foreground" role="status">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      {t('common.loading', 'Chargement...')}
    </div>
  );
  const echec = (
    <div className="flex flex-col items-center gap-3 py-10 text-center" role="alert">
      <WifiOff className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="font-medium">{t('gestion.chargementImpossible', 'La fenêtre n’a pas pu se charger.')}</p>
      <p className="text-sm text-muted-foreground">{t('gestion.verifierConnexion', 'Vérifiez votre connexion Internet, puis réessayez.')}</p>
      <Button onClick={() => setEssai((n) => n + 1)}>{t('common.retry', 'Réessayer')}</Button>
    </div>
  );

  return (
    <Dialog open={evenement !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-4xl max-h-[90dvh] overflow-y-auto [&>*]:min-w-0" aria-describedby={undefined}>
        <DialogTitle className="sr-only">
          {t('gestion.title', "Gestion de l'événement")}{evenement?.nom ? ` – ${evenement.nom}` : ''}
        </DialogTitle>
        {evenement && (
          <GardeChargement key={essai} secours={echec}>
            <React.Suspense fallback={chargement}>
              <Gestion evenementId={evenement.id} evenementNom={evenement.nom} onglet={evenement.onglet} onClose={onClose} />
            </React.Suspense>
          </GardeChargement>
        )}
      </DialogContent>
    </Dialog>
  );
};

export interface EvenementAGerer { id: number; nom: string; onglet?: string }

export default FenetreGestionEvenement;
