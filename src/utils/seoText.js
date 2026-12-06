const BRAND_AR_MAP = [
  ['maison francis kurkdjian', 'مايسون فرانسيس كوركدجيان'],
  ['maison martin margiela', 'ميزون مارجيلا'],
  ['goldfield & banks', 'جولدفيلد آند بانكس'],
  ['parfums de marly', 'بارفيومز دي مارلي'],
  ['giardini di toscana', 'جيارديني دي توسكانا'],
  ['stephane humbert lucas', 'ستيفان همبرت لوكاس'],
  ['marc antoine barrois', 'مارك أنطوان باروا'],
  ['born to stand out', 'بورن تو ستاند أوت'],
  ['etat libre d\'orange', 'إيتا ليبر دورونج'],
  ['francesca bianchi', 'فرانشيسكا بيانكي'],
  ['essential parfums', 'إيسنشال بارفيومز'],
  ['the spirit of dubai', 'ذا سبيريت أوف دبي'],
  ['ibraheem al qurashi', 'إبراهيم القرشي'],
  ['abdul samad al qurashi', 'عبد الصمد القرشي'],
  ['dkhoon emirates', 'دخون الإمارات'],
  ['unique\'e luxury', 'يونيك لاكجري'],
  ['maison crivelli', 'ميزون كريفلي'],
  ['rosendo mateu', 'روسيندو ماتيو'],
  ['oman luxury', 'عمان لاكجري'],
  ['omanluxury', 'عمان لاكجري'],
  ['emilio pucci', 'إيميليو بوتشي'],
  ['emporio armani', 'إمبوريو أرماني'],
  ['giorgio armani', 'جورجيو أرماني'],
  ['yves saint laurent', 'إيف سان لوران'],
  ['jean paul gaultier', 'جان بول غوتييه'],
  ['carolina herrera', 'كارولينا هيريرا'],
  ['narciso rodriguez', 'نارسيسو رودريغيز'],
  ['tiziana terenzi', 'تيزيانا تيرينزي'],
  ['roberto cavalli', 'روبرتو كافالي'],
  ['clive christian', 'كلايف كريستيان'],
  ['acqua di parma', 'أكوا دي بارما'],
  ['lorenzo pazzaglia', 'لورينزو بازاجليا'],
  ['matiere premiere', 'ماتيير بريميير'],
  ['frederic malle', 'فريدريك مال'],
  ['dolce & gabbana', 'دولتشي آند غابانا'],
  ['dolce gabbana', 'دولتشي آند غابانا'],
  ['britney spears', 'بريتني سبيرز'],
  ['jacques bogart', 'جاك بوجارت'],
  ['guy laroche', 'جي لاروش'],
  ['victor&rolf', 'فيكتور آند رولف'],
  ['viktor&rolf', 'فيكتور آند رولف'],
  ['arabian oud', 'العربية للعود'],
  ['bdk parfums', 'بي دي كيه بارفيومز'],
  ['louis vuitton', 'لويس فيتون'],
  ['penhaligon', 'بنهاليغونز'],
  ['victoria\'s secret', 'فيكتوريا سيكريت'],
  ['bath & body works', 'باث آند بودي وركس'],
  ['calvin klein', 'كالفن كلاين'],
  ['hugo boss', 'هوغو بوس'],
  ['issey miyake', 'إيسي مياكي'],
  ['orto parisi', 'أورتو باريسي'],
  ['memo paris', 'ميمو باريس'],
  ['roja dove', 'روجا دوف'],
  ['tom ford', 'توم فورد'],
  ['ex nihilo', 'إكس نيهيلو'],
  ['jo malone', 'جو مالون'],
  ['amouage', 'أمواج'],
  ['xerjoff', 'زيرجوف'],
  ['guerlain', 'جيرلان'],
  ['givenchy', 'جيفنشي'],
  ['bvlgari', 'بولغاري'],
  ['bulgari', 'بولغاري'],
  ['versace', 'فيرساتشي'],
  ['valentino', 'فالنتينو'],
  ['nasomatto', 'ناسوماتو'],
  ['nishane', 'نيشاني'],
  ['mancera', 'مانسيرا'],
  ['montale', 'مونتال'],
  ['kilian', 'كيليان'],
  ['initio', 'إنيشيو'],
  ['creed', 'كريد'],
  ['chanel', 'شانيل'],
  ['lattafa', 'لطافة'],
  ['rasasi', 'رصاصي'],
  ['sospiro', 'سوسبيرو'],
  ['diptyque', 'ديبتيك'],
  ['byredo', 'بايريدو'],
  ['le labo', 'لو لابو'],
  ['lacoste', 'لاكوست'],
  ['montblanc', 'مونت بلانك'],
  ['burberry', 'بربري'],
  ['dunhill', 'دنهل'],
  ['rabanne', 'باكو رابان'],
  ['azzaro', 'أزارو'],
  ['cartier', 'كارتير'],
  ['escada', 'إسكادا'],
  ['lancome', 'لانكوم'],
  ['laverne', 'لافيرن'],
  ['lavern', 'لافيرن'],
  ['gissah', 'قصة'],
  ['assaf', 'عساف'],
  ['kayali', 'كايالي'],
  ['armaf', 'أرماف'],
  ['afnan', 'أفنان'],
  ['mugler', 'موغلر'],
  ['armani', 'أرماني'],
  ['gucci', 'غوتشي'],
  ['prada', 'برادا'],
  ['dior', 'ديور'],
  ['ysl', 'إيف سان لوران']
];

const PERFUME_TERM_AR_MAP = [
  ['stronger with you', 'سترونجر وذ يو'],
  ['baccarat rouge', 'بكرات روج'],
  ['bianco latte', 'بيانكو لاتيه'],
  ['gris charnel', 'جريس تشارنيل'],
  ['lost cherry', 'لوست شيري'],
  ['black orchid', 'بلاك أوركيد'],
  ['ombre leather', 'أومبري ليذر'],
  ['ombre nomade', 'أومبري نوماد'],
  ['tobacco vanille', 'توباكو فانيليا'],
  ['oud wood', 'عود وود'],
  ['erba pura', 'إيربا بورا'],
  ['la capitale', 'لا كابيتال'],
  ['santal royal', 'سانتال رويال'],
  ['cuir intense', 'كوير إنتنس'],
  ['dior homme', 'ديور هوم'],
  ['born in roma', 'بورن إن روما'],
  ['good girl', 'جود جيرل'],
  ['libre', 'ليبر'],
  ['sauvage', 'سوفاج'],
  ['aventus', 'أفينتوس'],
  ['purpose', 'بيربوس'],
  ['guidance', 'جايدنس'],
  ['interlude', 'إنترلود'],
  ['reflection', 'ريفلكشن'],
  ['jubilation', 'جوبيليشن'],
  ['enclave', 'إنكليف'],
  ['outlands', 'أوتلاندز'],
  ['timber', 'تيمبر'],
  ['overture', 'أوفرتشر'],
  ['decision', 'ديسيجن'],
  ['existence', 'إكزيستنس'],
  ['sindbad', 'سندباد'],
  ['naxos', 'ناكسوس'],
  ['alexandria', 'ألكسندريا'],
  ['layton', 'لايتون'],
  ['althair', 'الثير'],
  ['pegasus', 'بيغاسوس'],
  ['carlisle', 'كارلايل'],
  ['delina', 'ديلينا'],
  ['herod', 'هيرود'],
  ['khamrah', 'خمرة'],
  ['shumukh', 'شموخ'],
  ['tygar', 'تايغر'],
  ['imagination', 'إيماجينيشن'],
  ['megamare', 'ميجامار'],
  ['kirke', 'كيركي'],
  ['intense', 'إنتنس'],
  ['elixir', 'إليكسير'],
  ['absolu', 'أبسولو'],
  ['extrait', 'إكستريت'],
  ['vanilla', 'فانيليا'],
  ['tobacco', 'توباكو'],
  ['sandal', 'صندل'],
  ['leather', 'جلد'],
  ['amber', 'عنبر'],
  ['musk', 'مسك'],
  ['rose', 'روز'],
  ['gold', 'جولد'],
  ['royal', 'رويال'],
  ['black', 'بلاك'],
  ['blue', 'بلو'],
  ['oud', 'عود']
];

/** Return Arabic transliteration hint when product title/brand contains English perfume terms. */
export function buildArabicTransliterationHint(product) {
  const nameAr = String(product?.name_ar || '').trim();
  const nameEn = String(product?.name_en || '').trim();
  const brand = String(product?.brand || '').trim();
  const combined = `${nameAr} ${nameEn} ${brand}`.toLowerCase();
  if (!combined.trim()) return '';

  const tokens = [];
  for (const [en, ar] of PERFUME_TERM_AR_MAP) {
    if (combined.includes(en) && !nameAr.includes(ar)) {
      tokens.push(ar);
    }
    if (tokens.length >= 4) break;
  }
  for (const [en, ar] of BRAND_AR_MAP) {
    if (combined.includes(en) && !nameAr.includes(ar) && !tokens.includes(ar)) {
      tokens.push(ar);
      break;
    }
  }
  return tokens.join(' ');
}

function resolveGenderLabelAr(product, isSingleItem) {
  if (isSingleItem) return 'معطر ومنتج عناية';
  const g = String(product?.gender || '').toLowerCase();
  const cat = String(product?.category || '');
  if (g === 'men' || cat.includes('رجالى')) return 'عطر رجالي';
  if (g === 'women' || cat.includes('نسائى')) return 'عطر نسائي';
  if (cat.includes('مسك') || cat.includes('زيوت')) return 'زيت عطري ومسك خام';
  if (cat.includes('سبلاش') || cat.includes('لوشن')) return 'بادي سبلاش ولوشن معطر';
  return 'عطر نيش للجنسين';
}

/** Build a unique, bilingual Arabic+English product description using real product attributes & notes. */
export function buildRichProductSeoDescription(product, notesEntry = null, storeName = 'قمر للعطور') {
  const specsObj = product?.specs && typeof product.specs === 'object' ? product.specs : {};
  const details = specsObj.__product_data && typeof specsObj.__product_data === 'object' ? specsObj.__product_data : {};
  const rawDesc = String(details.description_ar || specsObj.description_ar || product?.description_ar || '').trim();
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const isSingleItem = specsObj.product_kind === 'single' || variants.length === 0;
  const nameAr = String(product?.name_ar || '').trim();
  const nameEn = String(product?.name_en || '').trim();
  const brand = String(product?.brand || '').trim();
  const arabicHint = buildArabicTransliterationHint(product);

  const isBoilerplate =
    !rawDesc ||
    rawDesc === nameAr ||
    rawDesc.includes('بجودة محاكاة مطابقة للأوريجينال وثبات فواح.') ||
    rawDesc.includes('متوفر الآن لدى قمر للعطور بجودة عالية.');

  const typeLabel = resolveGenderLabelAr(product, isSingleItem);
  const priceValues = variants.map(v => Number(v?.price)).filter(n => Number.isFinite(n) && n > 0);
  const lowPrice = priceValues.length ? Math.min(...priceValues) : Number(product?.price || 0);
  const sizesSummary = variants
    .filter(v => v?.label && Number(v?.price) > 0)
    .slice(0, 6)
    .map(v => `${v.label} (${Math.round(Number(v.price))} ج.م)`)
    .join(' · ');

  const topNotes = String(notesEntry?.top_notes || product?.notes_top || '').trim();
  const heartNotes = String(notesEntry?.heart_notes || product?.notes_heart || '').trim();
  const baseNotes = String(notesEntry?.base_notes || product?.notes_base || '').trim();
  const scentFamily = String(notesEntry?.scent_family || product?.scent_family || '').trim();
  const notesSummary = [
    topNotes ? `الافتتاحية: ${topNotes}` : '',
    heartNotes ? `القلب: ${heartNotes}` : '',
    baseNotes ? `القاعدة: ${baseNotes}` : ''
  ]
    .filter(Boolean)
    .join(' | ');

  if (!isBoilerplate) {
    const extra = [
      arabicHint ? `(${arabicHint})` : '',
      notesSummary ? `المكونات: ${notesSummary}` : '',
      sizesSummary ? `الأحجام والأسعار: ${sizesSummary}` : ''
    ]
      .filter(Boolean)
      .join(' — ');
    return extra ? `${rawDesc} — ${extra}` : rawDesc;
  }

  const parts = [
    `${typeLabel}: ${nameAr}${nameEn && nameEn !== nameAr ? ` (${nameEn})` : ''}${arabicHint ? ` — ${arabicHint}` : ''}${brand ? ` من دار ${brand}` : ''}.`,
    scentFamily ? `العائلة العطرية: ${scentFamily}.` : '',
    notesSummary ? `الهرم العطري (${notesSummary}).` : '',
    sizesSummary
      ? `متوفر بتقسيمات وأحجام متعددة (${sizesSummary}) — أحجام 50ml و100ml تمنحك توفير أقصى.`
      : lowPrice > 0
        ? `السعر: ${Math.round(lowPrice)} ج.م.`
        : '',
    !isSingleItem
      ? `تركيز عالي محاكي للأوريجينال بثبات وفوحان ممتاز من متجر ${storeName} (Qamar Fragrances) مع شحن سريع لجميع محافظات مصر والدفع عند الاستلام.`
      : `متوفر الآن في متجر ${storeName} (Qamar Fragrances) مع شحن سريع لجميع محافظات مصر والدفع عند الاستلام.`
  ].filter(Boolean);

  return parts.join(' ');
}
