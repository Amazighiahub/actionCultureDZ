/**
 * Patrimoine vivant (patrimoine culturel immatériel), 2026-12-04, demande de la responsable : fiche conforme au
 * « Système descriptif » du Ministère de la Culture (fiche de recensement N1 et d'inventaire N2, 30 mai 2019),
 * avec quelques ajouts propres à Tala DZ (période de la pratique, récits séparés de l'histoire documentée,
 * audios par variante, liens vers lieux, événements et œuvres).
 *
 * Toutes les listes fermées du ministère sont ici, avec leurs codes stables (enregistrés dans la base).
 * Ne jamais renommer un code ; on peut changer un libellé ou ajouter une valeur.
 */
const { RAPPORTS } = require('../data/thesaurusPci');
const { VARIANTES } = require('./tamazight');

const v = (code, fr, ar, en) => ({ code, fr, ar, en: en || fr });

/** ETUD — unité d'étude */
const UNITES_ETUDE = [
  v('simple', 'Élément simple', 'عنصر بسيط', 'Simple element'),
  v('compose', 'Élément composé', 'عنصر مركب', 'Composite element'),
  v('partie', 'Partie d’un élément composé', 'جزء من عنصر مركب', 'Part of a composite element'),
];

/** DOM — domaines de la Convention UNESCO de 2003 */
const DOMAINES = [
  v('traditions_orales', 'Traditions et expressions orales, y compris la langue', 'التقاليد وأشكال التعبير الشفهي بما فيها اللغة', 'Oral traditions and expressions, including language'),
  v('arts_spectacle', 'Arts du spectacle', 'فنون الأداء', 'Performing arts'),
  v('pratiques_sociales', 'Pratiques sociales, rituels et événements festifs', 'الممارسات الاجتماعية والطقوس والمناسبات الاحتفالية', 'Social practices, rituals and festive events'),
  v('nature_univers', 'Connaissances et pratiques concernant la nature et l’univers', 'المعارف والممارسات المتعلقة بالطبيعة والكون', 'Knowledge and practices concerning nature and the universe'),
  v('artisanat', 'Savoir-faire liés à l’artisanat traditionnel', 'المهارات المرتبطة بالحرف التقليدية', 'Traditional craftsmanship'),
  v('autre', 'Autre domaine', 'مجال آخر', 'Other domain'),
];

/** UNES — inscription sur une liste de l'UNESCO */
const INSCRIPTIONS_UNESCO = [
  v('non', 'Non inscrit sur une liste de l’UNESCO', 'غير مسجل في قوائم اليونسكو', 'Not inscribed'),
  v('representative', 'Liste représentative du patrimoine de l’humanité', 'القائمة التمثيلية للتراث الثقافي غير المادي للبشرية', 'Representative List'),
  v('sauvegarde_urgente', 'Liste de sauvegarde urgente', 'قائمة التراث الذي يحتاج إلى صون عاجل', 'Urgent Safeguarding List'),
  v('bonnes_pratiques', 'Registre des bonnes pratiques de sauvegarde', 'سجل ممارسات الصون الجيدة', 'Register of Good Safeguarding Practices'),
];

/**
 * LANG — langues de la pratique. Chaque variante du tamazight est une langue à part (demande de la
 * responsable, 2026-12-04 : chaque région a sa variante, surtout dans les audios). Les codes des variantes
 * sont ceux de la section Tamazight (constants/tamazight.js), plus les parlers cités par le ministère.
 */
const LANGUES_PRATIQUE = [
  v('arabe_algerien', 'Arabe algérien (darja)', 'العربية الجزائرية (الدارجة)', 'Algerian Arabic'),
  v('arabe_classique', 'Arabe classique', 'العربية الفصحى', 'Classical Arabic'),
  v('hassaniya', 'Hassaniya', 'الحسانية', 'Hassaniya'),
  v('kabyle', 'Kabyle (taqbaylit)', 'القبائلية', 'Kabyle'),
  v('chaoui', 'Chaoui (tachawit)', 'الشاوية', 'Chaoui'),
  v('mozabite', 'Mozabite (tumẓabt)', 'الميزابية', 'Mozabite'),
  v('chenoui', 'Chenoui (tachenwit)', 'الشناوية', 'Chenoui'),
  v('touareg', 'Touareg (tamahaq)', 'التارقية', 'Tuareg'),
  v('zenete', 'Zénète (taznatit, Gourara)', 'الزناتية', 'Zenati'),
  v('ouargli', 'Ouargli (tagargrent)', 'الورقلية', 'Ouargli'),
  v('chelhi', 'Chelhi (tachelhit)', 'الشلحية', 'Shilha'),
  v('beldi', 'Tabeldit (Igli)', 'البلدية (إقلي)', 'Tabeldit'),
  v('korandje', 'Korandjé (Tabelbala)', 'الكورندجي (تبلبالة)', 'Korandje'),
  v('francais_algerien', 'Français d’expression algérienne', 'الفرنسية الجزائرية', 'Algerian French'),
  v('autre', 'Autre langue', 'لغة أخرى', 'Other language'),
];
/** Variantes du tamazight (audios, langues) : celles de la section Tamazight, plus les parlers du ministère */
const VARIANTES_TAMAZIGHT = [...new Set([...VARIANTES.filter((x) => x !== 'autre'), 'chelhi', 'beldi'])];

/** ETAT — état de l'élément */
const ETATS = [
  v('expansion', 'En voie d’expansion', 'في توسع', 'Expanding'),
  v('reactivation', 'En voie de réactivation', 'في طور الإحياء', 'Being revived'),
  v('vivant', 'Vivant', 'حي', 'Living'),
  v('regression', 'En régression', 'في تراجع', 'Declining'),
  v('disparition', 'En voie de disparition', 'مهدد بالاندثار', 'Disappearing'),
  v('denaturation', 'En voie de dénaturation', 'في طور التشوه', 'Being distorted'),
  v('peril', 'En péril imminent', 'في خطر داهم', 'In imminent danger'),
];

/** MENP — menaces sur la pratique (liste du ministère, complétée par le glossaire de l'UNESCO) */
const MENACES_PRATIQUE = [
  v('designification', 'Désignification (perte du sens)', 'فقدان المعنى', 'Loss of meaning'),
  v('denaturation', 'Dénaturation', 'التشويه', 'Distortion'),
  v('folklorisation', 'Folklorisation', 'الفلكلرة', 'Folklorisation'),
  v('pejoration', 'Péjoration (mépris, rejet)', 'الازدراء', 'Disparagement'),
  v('obsolescence', 'Obsolescence', 'التقادم', 'Obsolescence'),
  v('theatralisation', 'Théâtralisation, touristification', 'التحويل إلى عرض سياحي', 'Staging for tourists'),
  v('surcommercialisation', 'Surcommercialisation', 'الإفراط في التسويق', 'Over-commercialisation'),
  v('petrification', 'Pétrification (refus d’évoluer)', 'التحجر', 'Petrification'),
  v('autre', 'Autre menace', 'تهديد آخر', 'Other threat'),
  v('aucune', 'Aucune menace', 'لا يوجد تهديد', 'No threat'),
];

/** MENV — menaces sur la viabilité de la transmission (ministère, complété par l'UNESCO) */
const MENACES_TRANSMISSION = [
  v('ressources', 'Disparition de ressources matérielles', 'اختفاء الموارد المادية', 'Loss of material resources'),
  v('metiers', 'Disparition de métiers', 'اندثار الحرف', 'Disappearing trades'),
  v('consommateurs', 'Disparition de consommateurs', 'اختفاء المستهلكين', 'Loss of consumers'),
  v('environnement', 'Mutation de l’environnement', 'تغير البيئة', 'Environmental change'),
  v('jeunesse', 'Désintérêt des jeunes', 'عزوف الشباب', 'Declining youth interest'),
  v('praticiens_ages', 'Praticiens âgés ou peu nombreux', 'قلة الممارسين أو تقدم سنهم', 'Few or ageing practitioners'),
  v('exode_rural', 'Exode rural', 'النزوح الريفي', 'Rural exodus'),
  v('langue', 'Recul de la langue de la pratique', 'تراجع لغة الممارسة', 'Decline of the language'),
  v('remuneration', 'Rémunération insuffisante', 'ضعف المردود', 'Insufficient income'),
  v('autre', 'Autre menace', 'تهديد آخر', 'Other threat'),
  v('aucune', 'Pas de menace', 'لا يوجد تهديد', 'No threat'),
];

/** JIMP — justification de l'importance */
const IMPORTANCES = [
  v('artisanale', 'Importance artisanale et de savoir-faire', 'أهمية حرفية ومهارية', 'Craft and know-how'),
  v('artistique', 'Importance artistique et esthétique', 'أهمية فنية وجمالية', 'Artistic and aesthetic'),
  v('communautaire', 'Importance communautaire', 'أهمية مجتمعية', 'Community'),
  v('hospitalite', 'Importance d’accueil et d’hospitalité', 'أهمية الضيافة', 'Hospitality'),
  v('cohesion', 'Importance de cohésion sociale', 'أهمية التماسك الاجتماعي', 'Social cohesion'),
  v('environnementale', 'Importance de viabilité environnementale', 'أهمية الاستدامة البيئية', 'Environmental sustainability'),
  v('economique', 'Importance de viabilité économique', 'أهمية الاستدامة الاقتصادية', 'Economic sustainability'),
  v('educative', 'Importance éducative et socioculturelle', 'أهمية تربوية وثقافية', 'Educational and sociocultural'),
  v('ethique', 'Importance éthique et exemplaire', 'أهمية أخلاقية', 'Ethical'),
  v('historique', 'Importance historique et de mémoire', 'أهمية تاريخية وذاكرية', 'Historical and memorial'),
  v('identitaire', 'Importance identitaire et d’appartenance', 'أهمية هوياتية', 'Identity and belonging'),
  v('recreative', 'Importance récréative et ludique', 'أهمية ترفيهية', 'Recreational'),
  v('spirituelle', 'Importance spirituelle', 'أهمية روحية', 'Spiritual'),
  v('symbolique', 'Importance symbolique', 'أهمية رمزية', 'Symbolic'),
  v('therapeutique', 'Importance thérapeutique', 'أهمية علاجية', 'Therapeutic'),
  v('autre', 'Autre importance', 'أهمية أخرى', 'Other'),
];

/** PARCO — participation de la communauté à la collecte */
const PARTICIPATIONS = [
  v('aucune', 'Aucune participation', 'لا مشاركة', 'No participation'),
  v('encouragement', 'Encouragement à l’identification de l’élément', 'التشجيع على تحديد العنصر', 'Encouraged the identification'),
  v('facilitation', 'Facilitation des contacts pour la collecte', 'تسهيل الاتصالات لجمع المعطيات', 'Facilitated contacts'),
  v('active', 'Participation active à la collecte', 'مشاركة فعلية في جمع المعطيات', 'Active participation'),
];

/** CONCO — consentement à la collecte */
const CONSENTEMENTS = [
  v('ecrit', 'Consentement écrit', 'موافقة كتابية', 'Written consent'),
  v('oral', 'Consentement oral', 'موافقة شفوية', 'Oral consent'),
  v('non_obtenu', 'Consentement pas encore obtenu', 'لم يتم الحصول على الموافقة بعد', 'Consent not yet obtained'),
  // 2026-12-05, demande de la responsable : pour un élément pratiqué dans tout le pays (couscous, raï…), aucune
  // communauté précise ne peut donner son accord. Ce choix ne couvre jamais des personnes nommées (PRAT).
  v('partage', 'Élément partagé par toute l’Algérie (pas de communauté précise)', 'عنصر مشترك بين كل الجزائريين (دون جماعة محددة)', 'Element shared across Algeria (no specific community)'),
];
/** Consentements qui permettent la publication */
const CONSENTEMENTS_PUBLIABLES = ['ecrit', 'oral', 'partage'];

/**
 * RESTR — restrictions d'utilisation. Seule « aucune » permet la publication sur le site : les autres gardent
 * la fiche réservée à la modération (respect des pratiques secrètes ou sacrées, art. 13 de la Convention).
 */
const RESTRICTIONS = [
  v('aucune', 'Aucune restriction, y compris à la publication', 'لا قيود بما في ذلك النشر', 'No restriction'),
  v('autorisation', 'Publication sujette à autorisation préalable', 'النشر مشروط بإذن مسبق', 'Publication needs prior authorisation'),
  v('publication_interdite', 'Publication interdite (web et papier)', 'النشر ممنوع', 'Publication forbidden'),
  v('communication_interdite', 'Communication de la fiche interdite', 'الاطلاع على البطاقة ممنوع', 'Communication forbidden'),
];
const RESTRICTION_PUBLIABLE = 'aucune';

/** BIBLIO — types de sources, dans l'ordre du ministère */
const TYPES_SOURCES = [
  v('orale', 'Source orale', 'مصدر شفوي', 'Oral source'),
  v('manuscrite', 'Source manuscrite (archives)', 'مصدر مخطوط', 'Manuscript source'),
  v('imprimee', 'Source imprimée', 'مصدر مطبوع', 'Printed source'),
  v('livre', 'Livre', 'كتاب', 'Book'),
  v('article', 'Article', 'مقال', 'Article'),
  v('these', 'Thèse ou mémoire', 'أطروحة أو مذكرة', 'Thesis'),
  v('audiovisuel', 'Document audiovisuel', 'وثيقة سمعية بصرية', 'Audiovisual'),
  v('web', 'Source en ligne', 'مصدر إلكتروني', 'Online source'),
];

/** Statut de la fiche : rédaction › pré-validation (direction de la culture) › validation finale › publication */
const STATUTS = ['brouillon', 'a_valider', 'pre_valide', 'publie', 'archive'];

/** Liens d'une fiche vers les autres contenus du site */
const TYPES_LIENS = ['lieu', 'evenement', 'oeuvre', 'element'];

// ---------------------------------------------------------------------------------------------------------
// Thésaurus : index des codes
// ---------------------------------------------------------------------------------------------------------
const INDEX_THESAURUS = new Map();
for (const r of RAPPORTS) {
  INDEX_THESAURUS.set(r.code, { ...r, niveau: 'rapport', rapport: r.code, categories: undefined });
  for (const cat of r.categories) {
    INDEX_THESAURUS.set(`${r.code}.${cat.code}`, { code: `${r.code}.${cat.code}`, fr: cat.fr, ar: cat.ar, niveau: 'categorie', rapport: r.code });
    for (const terme of cat.termes) {
      INDEX_THESAURUS.set(`${r.code}.${cat.code}.${terme.code}`, {
        code: `${r.code}.${cat.code}.${terme.code}`, fr: terme.fr, ar: terme.ar, niveau: 'terme', rapport: r.code, categorie: `${r.code}.${cat.code}`,
      });
    }
  }
}

/** Code du thésaurus utilisable dans une fiche : catégorie ou terme (le rapport est réservé à la recherche) */
const estCodeTypologie = (code) => {
  const e = INDEX_THESAURUS.get(code);
  return !!e && e.niveau !== 'rapport';
};

const codes = (liste) => liste.map((x) => x.code);

module.exports = {
  RAPPORTS, INDEX_THESAURUS, estCodeTypologie,
  UNITES_ETUDE, DOMAINES, INSCRIPTIONS_UNESCO, LANGUES_PRATIQUE, VARIANTES_TAMAZIGHT, ETATS, MENACES_PRATIQUE,
  MENACES_TRANSMISSION, IMPORTANCES, PARTICIPATIONS, CONSENTEMENTS, CONSENTEMENTS_PUBLIABLES, RESTRICTIONS, RESTRICTION_PUBLIABLE,
  TYPES_SOURCES, STATUTS, TYPES_LIENS, codes,
};
