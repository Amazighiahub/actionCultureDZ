/**
 * Thésaurus du patrimoine culturel immatériel (Ministère de la Culture, programme Patrimoine, version du
 * 30 mai 2019), repris pour la fiche « Patrimoine vivant » de Tala DZ (2026-12-04, demande de la responsable).
 *
 * Trois niveaux : rapport (terme de tête, réservé à la recherche) › catégorie › terme. Seuls les termes et les
 * catégories se choisissent dans une fiche (champ TYPO / PARTI du ministère), comme le veut le thésaurus.
 * Chaque code est unique et stable : il est enregistré dans la base. Ne jamais renommer un code ; on peut
 * changer un libellé ou ajouter un terme.
 *
 * Libellés : fr et ar ; l'anglais et le tamazight reprennent le français (pas de traduction automatique
 * pour le tamazight). Les termes arabes translittérés suivent la table du ministère (ḥ, ṣ, ḍ, ṭ, ʿ, dj, gh…).
 */
const t = (code, fr, ar) => ({ code, fr, ar });
const c = (code, fr, ar, termes) => ({ code, fr, ar, termes });

const RAPPORTS = [
  {
    code: 'matiere', fr: 'Rapport à la matière', ar: 'العلاقة بالمادة', en: 'Relation to matter',
    categories: [
      c('prelevement', 'Prélèvement (chasse, cueillette, pêche)', 'القطف والصيد', [
        t('paturage', 'Pâturage', 'الرعي'), t('cueillette', 'Cueillette', 'القطف'),
        t('chasse', 'Chasse', 'الصيد البري'), t('chasse_faucon', 'Chasse au faucon', 'الصيد بالصقور'),
        t('peche', 'Pêche', 'الصيد البحري'),
      ]),
      c('agriculture', 'Agriculture', 'الفلاحة', [
        t('cereales', 'Culture des céréales', 'زراعة الحبوب'), t('irrigation', 'Irrigation traditionnelle', 'الري التقليدي'),
        t('pressoir_olives', 'Pressoir à olives', 'معصرة الزيتون'), t('moulin_cereales', 'Moulin à céréales', 'مطحنة الحبوب'),
        t('sechage_fruits', 'Séchage des fruits (figues, raisins, abricots)', 'تجفيف الفواكه'),
        t('matmar', 'Silo souterrain (maṭmar)', 'المطمر'), t('grenier', 'Grenier collectif', 'المخزن الجماعي'),
      ]),
      c('elevage', 'Élevage', 'تربية المواشي', [
        t('elevage_chevaux', 'Élevage de chevaux', 'تربية الخيول'), t('elevage_camelin', 'Élevage camelin', 'تربية الإبل'),
        t('pastoralisme', 'Pastoralisme nomade', 'الرعي الرحّل'), t('transhumance', 'Transhumance', 'الترحال الموسمي'),
        t('marquage_betes', 'Marquage des bêtes', 'وسم المواشي'), t('soin_troupeau', 'Soin naturel du troupeau', 'العلاج التقليدي للقطيع'),
      ]),
      c('eau', 'Rapport à l’eau', 'العلاقة بالماء', [
        t('puits', 'Puits (ḥāsī)', 'البئر (الحاسي)'), t('foggara', 'Foggara', 'الفقارة'),
        t('mesure_eau', 'Mesure de l’eau (kayl al-mā’)', 'كيل الماء'), t('justice_eau', 'Justice et partage de l’eau', 'أعراف تقسيم الماء'),
        t('source_amenagee', 'Source aménagée (‘ayn)', 'العين'),
      ]),
      c('economie_domestique', 'Économie domestique', 'الاقتصاد المنزلي', [
        t('conserves', 'Viande séchée (qaddīd, khlī‘)', 'القديد والخليع'), t('laitages', 'Laitages (lben, rāyab, klīla)', 'الألبان (اللبن، الرايب، الكليلة)'),
        t('beurre_cuit', 'Beurre cuit (dhan)', 'الدهان'), t('tissage_tente', 'Tissage de la tente', 'نسج الخيمة'),
      ]),
      c('travail_collectif', 'Travail collectif', 'العمل الجماعي', [
        t('twiza', 'Twīza (entraide)', 'التويزة'), t('wziaa', 'Wzī‘a (partage collectif)', 'الوزيعة'),
      ]),
      c('echanges', 'Échanges et marchés', 'التبادل والأسواق', [
        t('foire', 'Foire', 'المعرض'), t('marche_hebdo', 'Marché hebdomadaire', 'السوق الأسبوعي'),
        t('caravane', 'Commerce caravanier', 'تجارة القوافل'), t('colportage', 'Colportage', 'الباعة المتجولون'),
      ]),
    ],
  },
  {
    code: 'espace', fr: 'Rapport à l’espace', ar: 'العلاقة بالمكان', en: 'Relation to space',
    categories: [
      c('habiter', 'Manière d’habiter', 'طرق السكن', [
        t('maison_traditionnelle', 'Maison traditionnelle', 'البيت التقليدي'), t('tente_nomade', 'Tente nomade (khayma)', 'الخيمة'),
        t('douar', 'Douar', 'الدوار'), t('ksar', 'Ksar (gṣar, ighram)', 'القصر'),
        t('seuil', 'Rituel du seuil (‘atba)', 'طقس العتبة'),
      ]),
      c('ameublement', 'Ameublement', 'الأثاث', [t('mobilier_traditionnel', 'Mobilier traditionnel', 'الأثاث التقليدي')]),
      c('lieux_sociaux', 'Lieux de la vie sociale', 'أماكن الحياة الاجتماعية', [
        t('tajmaat', 'Siège de l’assemblée (tajmaât, djamā‘a)', 'تاجماعت (الجماعة)'), t('place', 'Place', 'الساحة'),
        t('cafe', 'Café', 'المقهى'),
      ]),
      c('lieux_religieux', 'Lieux du religieux', 'الأماكن الدينية', [
        t('mosquee', 'Mosquée', 'المسجد'), t('zaouia', 'Zaouïa', 'الزاوية'), t('mausolee', 'Mausolée (qubba, mqām)', 'الضريح (القبة، المقام)'),
        t('ecole_coranique', 'École coranique', 'الكتّاب'), t('cimetiere', 'Cimetière', 'المقبرة'),
        t('siege_azzaba', 'Siège des ‘azzaba', 'مقر العزابة'),
      ]),
      c('toponymie', 'Toponymie', 'أسماء الأماكن', [
        t('origine_nom', 'Origine du nom d’un lieu', 'أصل تسمية المكان'), t('toponyme_eau', 'Nom de source, puits ou oued', 'أسماء العيون والآبار والأودية'),
        t('toponyme_relief', 'Nom de montagne, colline ou dune', 'أسماء الجبال والتلال والكثبان'),
      ]),
    ],
  },
  {
    code: 'temps', fr: 'Rapport au temps', ar: 'العلاقة بالزمن', en: 'Relation to time',
    categories: [
      c('passe', 'Rapport au passé (mémoire)', 'العلاقة بالماضي (الذاكرة)', [
        t('lieu_memoire', 'Lieu de mémoire', 'مكان الذاكرة'), t('lieu_bataille', 'Lieu de bataille', 'موقع معركة'),
        t('cimetiere_martyrs', 'Cimetière de martyrs', 'مقبرة الشهداء'), t('recit_historique', 'Récit historique', 'رواية تاريخية'),
        t('epopee', 'Épopée', 'الملحمة'), t('rihla', 'Récit de voyage (riḥla)', 'الرحلة'),
      ]),
      c('calendrier', 'Fêtes et calendrier', 'الأعياد والتقويم', [
        t('calendrier_agraire', 'Calendrier agraire (julien)', 'التقويم الفلاحي'), t('yennayer', 'Yennayer (nouvel an)', 'ينّاير'),
        t('printemps', 'Premier jour du printemps', 'عيد الربيع'), t('achoura', '‘Āshūrā', 'عاشوراء'),
        t('mawlid', 'Mawlid', 'المولد النبوي'), t('aid', 'Aïd', 'العيد'),
        t('ziyara', 'Ziyāra aux mausolées', 'زيارة الأضرحة'), t('waada', 'Pèlerinage saisonnier (wa‘da, moussem)', 'الوعدة (الموسم)'),
        t('fetes_nationales', 'Fêtes nationales', 'الأعياد الوطنية'),
      ]),
      c('futur', 'Rapport au futur', 'العلاقة بالمستقبل', [
        t('prevision_meteo', 'Prévision des saisons', 'التنبؤ بالمواسم'), t('khatt_rmal', 'Art divinatoire (khaṭ al-rmal)', 'خط الرمل'),
      ]),
    ],
  },
  {
    code: 'corps', fr: 'Rapport au corps', ar: 'العلاقة بالجسد', en: 'Relation to the body',
    categories: [
      c('sante', 'Santé et soins', 'الصحة والعلاج', [
        t('pharmacopee', 'Pharmacopée, plantes médicinales', 'الأعشاب الطبية'), t('djbira', 'Reboutage (djbīra)', 'الجبيرة'),
        t('massage', 'Massage thérapeutique (dalk)', 'الدلك'), t('ruqya', 'Ruqya', 'الرقية'),
        t('rdim', 'Bain de sable (rdīm)', 'الردم في الرمل'), t('thermalisme', 'Thermalisme', 'الحمامات المعدنية'),
      ]),
      c('hygiene', 'Hygiène et beauté', 'النظافة والزينة', [
        t('hammam', 'Hammam', 'الحمّام'), t('henne', 'Henné', 'الحناء'), t('ghassoul', 'Ghassoul', 'الغاسول'),
        t('maquillage', 'Maquillage traditionnel', 'الزينة التقليدية'), t('tatouage', 'Tatouage (wshām)', 'الوشم'),
      ]),
      c('habillement_homme', 'Habillement d’homme', 'اللباس الرجالي', [
        t('burnous', 'Burnous', 'البرنوس'), t('kachabia', 'Kachabia, djellaba', 'القشابية والجلابة'),
        t('chech', 'Chèche, turban', 'الشاش والعمامة'), t('chechia', 'Chéchia', 'الشاشية'),
        t('sarwal', 'Sarwal', 'السروال'), t('balgha', 'Babouches (balgha)', 'البلغة'),
      ]),
      c('habillement_femme', 'Habillement de femme', 'اللباس النسوي', [
        t('robe_kabyle', 'Robe kabyle', 'الجبة القبائلية'), t('karakou', 'Karakou, robe algéroise', 'الكاراكو'),
        t('djebba', 'Djebba constantinoise', 'الجبة القسنطينية'), t('blousa', 'Blousa oranaise', 'البلوزة الوهرانية'),
        t('chedda', 'Chedda de Tlemcen', 'الشدّة التلمسانية'), t('haik', 'Haïk, mlaya, melhfa', 'الحايك والملاية والملحفة'),
        t('mendil', 'Foulard (mandīl)', 'المنديل'), t('bijoux', 'Bijoux et parures', 'الحلي'),
      ]),
      c('alimentation', 'Alimentation et art culinaire', 'الطعام وفن الطبخ', [
        t('couscous', 'Couscous', 'الكسكس'), t('tajine', 'Tajine', 'الطاجين'), t('soupe', 'Soupe (chorba, harira)', 'الشوربة والحريرة'),
        t('pain', 'Pain traditionnel (kesra, matlou‘)', 'الخبز التقليدي'), t('patisserie', 'Pâtisserie traditionnelle', 'الحلويات التقليدية'),
        t('boissons', 'Thé, café, boissons', 'الشاي والقهوة'), t('diffa', 'Repas d’hospitalité (ḍīfa)', 'الضيفة'),
        t('zerda', 'Repas festif (zarda, wa‘da)', 'الزردة'), t('manieres_table', 'Manières de table', 'آداب المائدة'),
      ]),
    ],
  },
  {
    code: 'sacre', fr: 'Rapport au monde invisible et au sacré', ar: 'العلاقة بالغيب والمقدس', en: 'Relation to the sacred',
    categories: [
      c('rituels_musulmans', 'Rituels religieux', 'الشعائر الدينية', [
        t('tarawih', 'Tarāwīḥ', 'التراويح'), t('salka', 'Récitation du Coran en chœur (salka)', 'السلكة'),
        t('hizb', 'Lecture collective du ḥizb', 'قراءة الحزب'), t('laylat_qadr', 'Laylat al-qadr', 'ليلة القدر'),
      ]),
      c('soufisme', 'Confréries soufies', 'الطرق الصوفية', [
        t('hadra', 'Ḥadra (chants et rythmes sacrés)', 'الحضرة'), t('djedba', 'Transe (djdhīb)', 'الجذبة'),
        t('rakb', 'Rakb (caravane de pèlerins)', 'الركب'), t('ziyara_maitre', 'Ziyāra au mausolée d’un maître', 'زيارة ضريح الشيخ'),
        t('hospitalite_zaouia', 'Hospitalité des zaouïas', 'ضيافة الزوايا'), t('karamat', 'Karamāt (récits de miracles)', 'كرامات الأولياء'),
      ]),
      c('ages_vie', 'Rituels des âges de la vie', 'طقوس مراحل الحياة', [
        t('naissance', 'Naissance (sbou‘, tasmiya)', 'الولادة (السبوع، التسمية)'), t('premiere_coupe', 'Première coupe de cheveux', 'الحسانة الأولى'),
        t('circoncision', 'Circoncision (ṭhāra)', 'الختان (الطهارة)'), t('funerailles', 'Funérailles et condoléances', 'الجنائز والعزاء'),
        t('culte_morts', 'Visite des tombes', 'زيارة القبور'),
      ]),
      c('rituel_pluie', 'Rituel de la pluie', 'طقس الاستسقاء', [t('ghoundja', 'Ghundjāya, anzar', 'الغنجة (أنزار)')]),
    ],
  },
  {
    code: 'imaginaire', fr: 'Rapport à l’imaginaire', ar: 'العلاقة بالخيال', en: 'Relation to the imaginary',
    categories: [
      c('contes', 'Contes', 'الحكايات', [
        t('conte_animaux', 'Conte d’animaux', 'حكايات الحيوان'), t('conte_fantastique', 'Conte fantastique (ogresse…)', 'الحكايات العجيبة (الغولة…)'),
        t('conte_moral', 'Conte moral', 'الحكاية الأخلاقية'), t('djeha', 'Facéties de Djeha', 'نوادر جحا'),
        t('conte_politique', 'Conte politique', 'الحكاية السياسية'),
      ]),
      c('recits', 'Récits', 'الروايات', [
        t('legende_locale', 'Légende locale', 'الأسطورة المحلية'), t('hagiographie', 'Récit hagiographique', 'مناقب الأولياء'),
        t('geste_heros', 'Geste d’un héros local (tawārīkh)', 'سيرة بطل محلي'), t('chronique_locale', 'Chronique locale', 'التاريخ المحلي'),
      ]),
      c('chant_poesie', 'Chant et poésie', 'الغناء والشعر', [
        t('melhoun', 'Poésie chantée (malḥūn)', 'الشعر الملحون'), t('madih', 'Louanges (madḥ)', 'المديح'),
        t('ghazal', 'Chant d’amour (ghazal)', 'الغزل'), t('hidja', 'Chant satirique (hidjā’)', 'الهجاء'),
        t('chant_enfants', 'Chants d’enfants', 'أغاني الأطفال'), t('bkayat', 'Oraison funèbre chantée (bakkāyāt)', 'البكائيات'),
        t('tajwid', 'Psalmodie du Coran (tadjwīd)', 'التجويد'), t('poesie_guerriere', 'Poésie guerrière', 'الشعر الحربي'),
      ]),
      c('textes_oraux', 'Autres textes oraux', 'نصوص شفوية أخرى', [
        t('mythologie', 'Mythologie', 'الأساطير'), t('genealogie', 'Généalogie', 'الأنساب'),
        t('proverbes', 'Proverbes, énigmes, maximes', 'الأمثال والألغاز والحكم'), t('prenoms', 'Prénoms et noms (anthroponymie)', 'أسماء الأشخاص'),
      ]),
    ],
  },
  {
    code: 'rythmes', fr: 'Rapport aux rythmes', ar: 'العلاقة بالإيقاع', en: 'Relation to rhythms',
    categories: [
      c('musique', 'Musique et chant', 'الموسيقى والغناء', [
        t('andalou', 'Andalou (nūba)', 'الموسيقى الأندلسية (النوبة)'), t('malouf', 'Malouf', 'المالوف'),
        t('sanaa', 'Ṣan‘a', 'الصنعة'), t('hawzi', 'Ḥawzī', 'الحوزي'), t('chaabi', 'Sha‘bī', 'الشعبي'),
        t('diwan', 'Dīwān, gnawa', 'الديوان (القناوة)'), t('nashd', 'Chant soufi (nashd)', 'الإنشاد الصوفي'),
        t('bedoui', 'Bédoui', 'البدوي'), t('ayay', 'Ayāy (laghwāṭī)', 'الأياي'), t('rai', 'Raï', 'الراي'),
        t('chant_kabyle', 'Chant kabyle (ashwīq…)', 'الغناء القبائلي (أشويق…)'), t('rahaba', 'Raḥāba (Aurès)', 'الرحابة'),
        t('ahellil', 'Ahellil (Gourara)', 'أهليل'), t('imzad_musique', 'Imzad', 'الإمزاد'),
        t('tinde', 'Tindé', 'التيندي'), t('zorna', 'Ṭabla wa-zurna', 'الطبل والزرنة'),
      ]),
      c('danses', 'Danses et parades', 'الرقص والاستعراض', [
        t('alaoui', '‘Alāwī', 'العلاوي'), t('saadaoui', 'Sa‘dāwī', 'السعداوي'), t('haydous', 'Haydūs (ahaydus)', 'أحيدوس'),
        t('nayli', 'Nāylī', 'النايلي'), t('danse_kabyle', 'Danse kabyle', 'الرقص القبائلي'),
        t('baroud', 'Bārūd', 'البارود'), t('sebeiba', 'Sbeiba (Djanet)', 'السبيبة'), t('takouba', 'Takouba', 'التاكوبا'),
        t('danse_sacree', 'Danse sacrée, transe', 'الرقص الصوفي'),
      ]),
      c('instruments', 'Instruments de musique', 'الآلات الموسيقية', [
        t('gasba', 'Gaṣba (flûte)', 'القصبة'), t('nay', 'Nāy', 'الناي'), t('ghayta', 'Ghayṭa, zurna', 'الغيطة والزرنة'),
        t('mezoued', 'Cornemuse (mazwad)', 'المزود'), t('oud', '‘Ūd (luth)', 'العود'), t('mandole', 'Mandole', 'المندول'),
        t('guembri', 'Gumbri', 'القنبري'), t('imzad', 'Imzad (vielle)', 'الإمزاد'), t('kamandja', 'Kamandja (violon)', 'الكمنجة'),
        t('rbab', 'Rbāb', 'الرباب'), t('bendir', 'Bendir', 'البندير'), t('derbouka', 'Darbūka', 'الدربوكة'),
        t('tbal', 'Ṭbal', 'الطبل'), t('qraqeb', 'Qrāqab', 'القرقابو'), t('tar', 'Ṭār', 'الطار'),
      ]),
      c('interpretes', 'Musiciens et troupes', 'الموسيقيون والفرق', [
        t('troupe', 'Troupe, orchestre', 'الفرقة'), t('meddah', 'Meddah, conteur', 'المداح والقوال'),
      ]),
    ],
  },
  {
    code: 'savoir_faire', fr: 'Métiers et savoir-faire', ar: 'الحرف والمهارات', en: 'Crafts and know-how',
    categories: [
      c('bois', 'Travail du bois et des fibres', 'العمل بالخشب والألياف', [
        t('lutherie', 'Lutherie', 'صناعة الآلات الموسيقية'), t('vannerie', 'Vannerie (alfa, palmier, dūm)', 'صناعة السلال (الحلفاء، النخيل، الدوم)'),
        t('ebenisterie', 'Ébénisterie, menuiserie d’art', 'النجارة الفنية'), t('bois_palmier', 'Portes et escaliers en bois de palmier', 'أبواب وسلالم من خشب النخيل'),
      ]),
      c('laine', 'Travail de la laine et du poil', 'العمل بالصوف والوبر', [
        t('tissage', 'Tissage (nasīdj)', 'النسيج'), t('tapis', 'Tapis (zarbiyya)', 'الزربية'),
        t('teinture', 'Teinture', 'الصباغة'), t('confection_burnous', 'Confection du burnous', 'صناعة البرنوس'),
        t('broderie', 'Broderie', 'التطريز'),
      ]),
      c('terre_pierre', 'Travail de l’argile, de la terre et de la pierre', 'العمل بالطين والحجر', [
        t('poterie', 'Poterie', 'الفخار'), t('ceramique', 'Céramique, faïence', 'الخزف'),
        t('taille_pierre', 'Taille de pierre', 'نحت الحجر'), t('platre', 'Plâtre sculpté', 'النقش على الجبس'),
        t('construction_terre', 'Construction en terre (toub)', 'البناء بالطوب'),
      ]),
      c('metal', 'Travail du métal', 'العمل بالمعادن', [
        t('dinanderie', 'Dinanderie', 'النحاسيات'), t('forge', 'Forge', 'الحدادة'),
        t('bijouterie', 'Bijouterie, orfèvrerie', 'الصياغة'), t('coutellerie', 'Coutellerie', 'صناعة السكاكين'),
      ]),
      c('cuir', 'Travail du cuir', 'العمل بالجلد', [
        t('tannerie', 'Tannerie (dbāgha)', 'الدباغة'), t('sellerie', 'Sellerie', 'صناعة السروج'),
        t('maroquinerie', 'Maroquinerie', 'الجلديات'), t('broderie_cuir', 'Broderie sur cuir', 'التطريز على الجلد'),
      ]),
      c('bouche', 'Artisanat de bouche', 'الحرف الغذائية', [
        t('pates', 'Pâtes traditionnelles (rashtā, dioul)', 'العجائن التقليدية (الرشتة، الديول)'),
        t('patisserie_metier', 'Pâtisserie', 'صناعة الحلويات'),
      ]),
      c('plantes', 'Artisanat lié aux plantes', 'الحرف المرتبطة بالنباتات', [
        t('herboristerie', 'Herboristerie (ḥshāyash)', 'العشابة'), t('distillation', 'Distillation (eau de rose, de fleur d’oranger)', 'التقطير (ماء الورد والزهر)'),
        t('parfumerie', 'Parfumerie', 'العطور'),
      ]),
    ],
  },
  {
    code: 'nature', fr: 'Rapport au monde naturel et à l’univers', ar: 'العلاقة بالطبيعة والكون', en: 'Relation to nature and the universe',
    categories: [
      c('vegetal', 'Monde végétal', 'عالم النبات', [
        t('plantes_utiles', 'Plantes sauvages utiles', 'النباتات البرية النافعة'), t('alfa', 'Alfa (ḥalfa)', 'الحلفاء'),
        t('palmier', 'Palmier dattier', 'النخيل'),
      ]),
      c('animal', 'Monde animal', 'عالم الحيوان', [
        t('cheval_barbe', 'Cheval barbe', 'الحصان البربري'), t('harnachement', 'Harnachement (srūdj)', 'السروج والعدة'),
        t('furusiyya', 'Chevalerie (furūsiyya)', 'الفروسية'), t('dromadaire', 'Dromadaire', 'الجمل'),
        t('faune_sauvage', 'Faune sauvage', 'الحيوانات البرية'),
      ]),
      c('mineral', 'Monde minéral', 'عالم المعادن', [t('argiles', 'Argiles et pierres', 'الطين والحجارة'), t('sel', 'Sel', 'الملح')]),
      c('ciel', 'Ciel et climat', 'السماء والمناخ', [
        t('etoiles', 'Lecture des étoiles', 'قراءة النجوم'), t('meteo_trad', 'Météorologie traditionnelle', 'الأنواء'),
        t('cosmologie', 'Cosmogonie et cosmologie', 'تصور الكون'),
      ]),
    ],
  },
  {
    code: 'societe', fr: 'Rapport à l’autre : organisation sociale', ar: 'العلاقة بالآخر: التنظيم الاجتماعي', en: 'Social organisation',
    categories: [
      c('institutions', 'Institutions traditionnelles', 'المؤسسات التقليدية', [
        t('assemblee_village', 'Assemblée de village (tajmaât, djmā‘a, mī‘ād)', 'مجلس القرية (تاجماعت، الجماعة، الميعاد)'),
        t('azzaba', '‘Azzaba (M’zab)', 'العزابة'), t('droit_coutumier', 'Droit coutumier (‘urf)', 'العرف'),
        t('propriete_coutumiere', 'Propriété ‘arsh, melk', 'ملكية العرش والملك'), t('reconciliation', 'Réconciliation des parties', 'الصلح'),
      ]),
      c('parente', 'Parenté', 'القرابة', [t('famille', 'Famille élargie (ahl, ‘ā’ila)', 'العائلة'), t('tribu', 'Tribu, fraction (qabīla, ‘arsh)', 'القبيلة والعرش')]),
      c('mariage', 'Rituel matrimonial', 'طقوس الزواج', [
        t('khotba', 'Demande en mariage (khuṭba)', 'الخطبة'), t('henna_mariee', 'Cérémonie du henné', 'ليلة الحنة'),
        t('hammam_mariee', 'Cérémonie du bain', 'حمّام العروس'), t('habillement_mariee', 'Cérémonie de l’habillement (talbās)', 'التلباس'),
        t('tasdira', 'Présentation des costumes (taṣdīra)', 'التصديرة'), t('cortege', 'Cortège nuptial', 'الزفة'),
        t('septieme_jour', 'Cérémonie du septième jour (sāba‘)', 'السابع'),
      ]),
      c('valeurs', 'Valeurs et savoir-vivre', 'القيم وآداب العيش', [
        t('hospitalite', 'Sens de l’hospitalité', 'الضيافة'), t('parole_donnee', 'Respect de la parole donnée', 'الوفاء بالكلمة'),
        t('bonne_education', 'Bonne éducation, politesse', 'حسن الأدب'),
      ]),
      c('jeux', 'Fêtes, jeux et sports', 'الأفراح والألعاب', [
        t('fantasia', 'Fantasia (‘alfa, gūm)', 'الفنتازيا (العلفة، القوم)'), t('fete_populaire', 'Fête populaire', 'العيد الشعبي'),
        t('koura', 'Jeu de balle (koura, thakourth)', 'الكورة (ثاكورث)'), t('matrag', 'Combat au bâton (matrag)', 'المطرق'),
        t('jeux_traditionnels', 'Jeux traditionnels (kherbga, dames, toupie…)', 'الألعاب التقليدية (الخربقة، الضاما، الزربوط…)'),
        t('tir_cible', 'Tir à la cible', 'الرماية'),
      ]),
    ],
  },
];

module.exports = { RAPPORTS };
