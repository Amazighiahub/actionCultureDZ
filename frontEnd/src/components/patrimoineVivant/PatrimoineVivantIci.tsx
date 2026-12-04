/**
 * Page d'un lieu : « Patrimoine vivant ici » — pratiques, savoir-faire, fêtes, musiques reliées à ce lieu
 * (ou à ses points de visite). Rien n'est affiché s'il n'y en a pas.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { patrimoineVivantService } from '@/services/patrimoineVivant.service';
import { CartesPV } from './CartesPV';

export const PatrimoineVivantIci: React.FC<{ lieuId: number }> = ({ lieuId }) => {
  const { t } = useTranslation();
  const { data: elements = [] } = useQuery({
    queryKey: ['patrimoine-vivant', 'lieu', lieuId],
    queryFn: async () => {
      const r = await patrimoineVivantService.parLieu(lieuId);
      return r.success && Array.isArray(r.data) ? r.data : [];
    },
  });
  if (!elements.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
          {t('patrimoineVivant.ici.titre', 'Patrimoine vivant ici')}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('patrimoineVivant.ici.intro', 'Pratiques, savoir-faire, fêtes et musiques transmises dans ce lieu.')}
          {' '}<Link to="/patrimoine-vivant" className="underline">{t('patrimoineVivant.ici.tout', 'Tout le patrimoine vivant')}</Link>
        </p>
      </CardHeader>
      <CardContent><CartesPV elements={elements} /></CardContent>
    </Card>
  );
};
