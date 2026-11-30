/**
 * Mention du prix pour l'étranger (en euros, fixé par l'organisateur) à côté du prix en dinars :
 * « 30 € depuis l'étranger », ou « dès 20 € depuis l'étranger » quand il dépend du profil.
 * Rien quand l'organisateur n'a pas fixé de prix pour l'étranger.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalizedNumber } from '@/hooks/useLocalizedNumber';
import { prixEtrangerMin, tarificationDe } from '@/utils/tarifEvenement';

interface Props {
  event: { tarif?: number | string | null; tarification?: unknown };
  className?: string;
}

const PrixEtranger: React.FC<Props> = ({ event, className = 'text-sm text-muted-foreground' }) => {
  const { t } = useTranslation();
  const { formatPrice } = useLocalizedNumber();
  const t0 = tarificationDe(event);
  const min = prixEtrangerMin(t0);
  if (min === null) return null;
  const prix = formatPrice(min, 'EUR', false);
  return (
    <span className={className}>
      {t0.mode === 'profil'
        ? t('events.tarif.desEtranger', 'dès {{prix}} depuis l’étranger', { prix })
        : t('events.tarif.depuisEtranger', '{{prix}} depuis l’étranger', { prix })}
    </span>
  );
};

export default PrixEtranger;
