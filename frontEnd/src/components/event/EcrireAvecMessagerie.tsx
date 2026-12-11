/**
 * L'organisateur écrit à ses participants depuis SA messagerie (Gmail, Yahoo…) : les adresses sont
 * mises en copie cachée (Cci), personne ne voit celles des autres. Rien ne passe par l'envoi d'e-mails
 * du site : le quota du jour reste pour les e-mails importants (mot de passe oublié, vérification).
 * Seules les personnes inscrites sont concernées (pas les invitations qui n'ont pas encore accepté).
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { correspondAuStatut } from '@/utils/filtreStatutParticipant';

const STATUTS_CONCERNES = ['inscrit', 'confirme', 'present'];
/** Au-delà, certaines messageries tronquent le lien : on propose de copier les adresses */
const LONGUEUR_LIEN_MAX = 1800;

interface ParticipantMinimal {
  statut_participation: string;
  valide_par?: number | null;
  User?: { email?: string | null } | null;
}

interface Props {
  participants: ParticipantMinimal[];
  evenementNom: string;
  /** Filtre de statut de l'écran (ex. « confirme », acceptées d'avance comprises) : seulement ces personnes */
  statut?: string;
  /** Nom du statut filtré, montré sur les boutons (« Copier les adresses : Confirmé (12) », audit V14 A4) */
  libelleFiltre?: string;
  /** Un filtre de l'écran est choisi : sans adresse, les boutons restent visibles et grisés (audit V14 A5) */
  filtreActif?: boolean;
}

const EcrireAvecMessagerie: React.FC<Props> = ({ participants, evenementNom, statut, libelleFiltre, filtreActif }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [copie, setCopie] = useState(false);

  const adresses = useMemo(() => Array.from(new Set(participants
    .filter((p) => (statut && statut !== 'all' ? correspondAuStatut(p, statut) :STATUTS_CONCERNES.includes(p.statut_participation)))
    .map((p) => (p.User?.email || '').trim())
    .filter((e) => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(e)))), [participants, statut]);

  if (!adresses.length) {
    // Filtre sans personne à qui écrire : le bouton reste, grisé, avec la raison (avant : il disparaissait)
    if (!filtreActif) return null;
    return (
      <Button variant="outline" disabled title={t('pro.participants.messagerie.personne', 'Personne à qui écrire avec ce filtre')}>
        <Mail className="h-4 w-4 me-2" aria-hidden="true" />
        {t('pro.participants.messagerie.personne', 'Personne à qui écrire avec ce filtre')}
      </Button>
    );
  }

  const sujet = encodeURIComponent(evenementNom || '');
  const lien = `mailto:?bcc=${adresses.map(encodeURIComponent).join(',')}&subject=${sujet}`;
  const lienTropLong = lien.length > LONGUEUR_LIEN_MAX;

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(adresses.join(', '));
      setCopie(true);
      setTimeout(() => setCopie(false), 3000);
      toast({
        title: t('pro.participants.messagerie.copiees', '{{count}} adresse(s) copiée(s)', { count: adresses.length }),
        description: t('pro.participants.messagerie.collez', 'Ouvrez votre messagerie et collez-les dans « Cci » (copie cachée), jamais dans « À » : chacun verrait les adresses des autres.'),
      });
    } catch {
      toast({ title: t('common.error', 'Erreur'), description: t('pro.participants.messagerie.copieImpossible', 'Copie impossible : sélectionnez les adresses à la main.'), variant: 'destructive' });
    }
  };

  return (
    <>
      {!lienTropLong && (
        <Button variant="outline" asChild>
          <a href={lien}>
            <Mail className="h-4 w-4 me-2" aria-hidden="true" />
            {libelleFiltre
              ? t('pro.participants.messagerie.ouvrirFiltre', 'Écrire avec ma messagerie : {{statut}} ({{count}})', { count: adresses.length, statut: libelleFiltre })
              : t('pro.participants.messagerie.ouvrir', 'Écrire avec ma messagerie ({{count}})', { count: adresses.length })}
          </a>
        </Button>
      )}
      <Button variant="outline" onClick={copier}>
        {copie ? <Check className="h-4 w-4 me-2" aria-hidden="true" /> : <Copy className="h-4 w-4 me-2" aria-hidden="true" />}
        {libelleFiltre
          ? t('pro.participants.messagerie.copierFiltre', 'Copier les adresses : {{statut}} ({{count}})', { count: adresses.length, statut: libelleFiltre })
          : t('pro.participants.messagerie.copier', 'Copier les adresses ({{count}})', { count: adresses.length })}
      </Button>
    </>
  );
};

export default EcrireAvecMessagerie;
