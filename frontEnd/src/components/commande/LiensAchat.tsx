/**
 * Où acheter l'œuvre ailleurs : liens choisis par la personne qui l'a ajoutée (Amazon, site de
 * l'éditeur, librairie en ligne…). Le site réel est toujours écrit ; liens commerciaux (sponsored).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { siteDuLien } from '@/services/paiement.service';

interface Props {
  liens: { libelle: string | null; url: string }[];
}

const LiensAchat: React.FC<Props> = ({ liens }) => {
  const { t } = useTranslation();
  const surs = liens.filter((l) => /^https:\/\//i.test(l.url));
  if (!surs.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {surs.map((l) => {
        const site = siteDuLien(l.url);
        return (
          <Button key={l.url} asChild variant="outline" size="sm">
            <a href={l.url} target="_blank" rel="noopener noreferrer nofollow sponsored">
              <ExternalLink className="h-4 w-4 me-1.5" aria-hidden="true" />
              {t('commande.acheterSur', 'Acheter sur {{site}}', { site: l.libelle || site || t('commande.unAutreSite', 'un autre site') })}
              {l.libelle && site && <span className="ms-1 text-xs text-muted-foreground">(<bdi>{site}</bdi>)</span>}
              <span className="sr-only"> {t('common.nouvelOnglet', '(nouvel onglet)')}</span>
            </a>
          </Button>
        );
      })}
    </div>
  );
};

export default LiensAchat;
