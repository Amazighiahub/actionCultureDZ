/** Cartes des fiches « Patrimoine vivant » (liste publique et page d'un lieu) */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ItemCard, ItemGrid } from '@/components/shared/ItemCard';
import { getLocalizedText } from '@/utils/getLocalizedText';
import { useReferentielPV } from '@/hooks/usePatrimoineVivant';
import { lib, libTerme, type CarteElement } from '@/services/patrimoineVivant.service';

export const CartesPV: React.FC<{ elements: CarteElement[] }> = ({ elements }) => {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const { ref, index } = useReferentielPV();
  return (
    <ItemGrid>
      {elements.map((e) => (
        <ItemCard
          key={e.id_element}
          to={e.url}
          title={getLocalizedText(e.nom as never, lang)}
          image={e.photo?.url}
          subtitle={[e.typologie?.[0] ? libTerme(index, e.typologie[0], lang) : '', e.role || ''].filter(Boolean).join(' · ')}
          badge={e.etat ? lib(ref?.etats, e.etat, lang) : undefined}
        />
      ))}
    </ItemGrid>
  );
};
