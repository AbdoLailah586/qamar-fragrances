-- Update existing combined collections and add dedicated Bakhoor and Original Packaging Perfume categories

UPDATE collections
SET title = 'بادي سبلاش & بادي لوشن & بادي أويل (زيت الجسم)',
    sort_order = 4
WHERE handle = 'بادى-سبلاش-لوشن-للجسم';

UPDATE collections
SET title = 'فواحات & مباخر',
    sort_order = 5
WHERE handle = 'عطور-نيش';

INSERT INTO collections (id, handle, title, short_description, image, sort_order, is_visible)
VALUES (
  'ProductCollection_qamar_bakhoor_hq',
  'بخور-فائق-الجودة',
  'بخور فائق الجودة',
  'تشكيلة مختارة من البخور والعود الفاخر عالي الثبات والفوحان.',
  '/qamar-images/d7a6fbf5d536e2fc.webp',
  6,
  true
)
ON CONFLICT (handle) DO UPDATE SET
  title = EXCLUDED.title,
  short_description = EXCLUDED.short_description,
  sort_order = EXCLUDED.sort_order,
  is_visible = true;

INSERT INTO collections (id, handle, title, short_description, image, sort_order, is_visible)
VALUES (
  'ProductCollection_qamar_orig_packing',
  'عطور-في-الباكينج-الاوريجينال',
  'عطور في الباكينج الاوريجينال',
  'عطور بالعبوة والتغليف الأصلي الأنيق المناسبة للاقتناء والإهداء الفاخر.',
  '/qamar-images/dual-a8878725f678bf13.webp',
  7,
  true
)
ON CONFLICT (handle) DO UPDATE SET
  title = EXCLUDED.title,
  short_description = EXCLUDED.short_description,
  sort_order = EXCLUDED.sort_order,
  is_visible = true;
