/**
 * Texte multilingue affiché avec sa vraie langue (WCAG 3.1.2, langue d'un passage) : quand la
 * traduction de la page manque et qu'un texte de repli s'affiche (titre arabe sur une page en
 * français, tamazight en tifinagh…), il reçoit lang, dir et la police de son écriture, pour que
 * le lecteur d'écran le prononce avec la bonne voix. Même langue que la page : rien n'est ajouté,
 * le rendu reste celui d'avant.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { texteLocaliseAvecLangue } from '@/utils/getLocalizedText';
import { toHtmlLang, directionLangue, LANGUAGE_FONT_CLASSES, estLangueSupportee } from '@/types/common/multilingual.types';

type Balise = 'span' | 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'div';

interface Props extends Omit<React.HTMLAttributes<HTMLElement>, 'children'> {
  valeur: unknown;
  as?: Balise;
  /** Texte si rien n'est rempli */
  repli?: string;
}

/** Attributs de langue d'un texte de repli (vides quand c'est la langue de la page) */
export function attributsLangue(langueTexte: string | null, languePage: string): { lang?: string; dir?: 'ltr' | 'rtl' | 'auto'; police?: string } {
  if (!langueTexte) return { dir: 'auto' };
  const base = (l: string) => l.split('-')[0];
  if (langueTexte === languePage || (base(langueTexte) === base(languePage) && !langueTexte.startsWith('tz'))) return {};
  return {
    lang: toHtmlLang(langueTexte),
    dir: directionLangue(langueTexte),
    police: estLangueSupportee(langueTexte) ? LANGUAGE_FONT_CLASSES[langueTexte] : undefined,
  };
}

const TexteLocalise: React.FC<Props> = ({ valeur, as: Tag = 'span', repli = '', className, ...reste }) => {
  const { i18n } = useTranslation();
  const page = i18n.language || 'fr';
  const { texte, langue } = texteLocaliseAvecLangue(valeur, page, repli);
  const { lang, dir, police } = attributsLangue(langue, page);
  const classes = [className, police].filter(Boolean).join(' ') || undefined;
  return <Tag {...reste} lang={lang} dir={dir} className={classes}>{texte}</Tag>;
};

export default TexteLocalise;
