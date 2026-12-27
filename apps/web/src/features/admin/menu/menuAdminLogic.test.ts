import { describe, expect, it } from 'vitest';
import {
  readAllergenLegend,
  reorder,
  reviveVariants,
  slugify,
  slugWithFallback,
  toggleInOrder,
  validateGroup,
  variantNameTaken,
} from './menuAdminLogic';

describe('menü admin mantığı', () => {
  it('grup kuralları', () => {
    expect(validateGroup({ min_select: 2, max_select: 1 }, 3)).toBe('min_gt_max');
    expect(validateGroup({ min_select: 5, max_select: 5 }, 4)).toBe('min_gt_options');
    expect(validateGroup({ min_select: 0, max_select: 3 }, 2)).toBe('max_gt_options');
    expect(validateGroup({ min_select: 5, max_select: 5 }, 16)).toBeNull();
  });

  it('sürükle-bırak sırası 10’un katları', () => {
    expect(reorder([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 'c', 'a')).toEqual([
      { id: 'c', sort: 10 },
      { id: 'a', sort: 20 },
      { id: 'b', sort: 30 },
    ]);
  });

  it('ileri taşıma hedefin özgün yerine bırakır', () => {
    expect(reorder([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 'a', 'c')).toEqual([
      { id: 'b', sort: 10 },
      { id: 'c', sort: 20 },
      { id: 'a', sort: 30 },
    ]);
  });

  it('taşıma yoksa yazma da yok', () => {
    expect(reorder([{ id: 'a' }, { id: 'b' }], 'a', 'a')).toEqual([]);
    expect(reorder([{ id: 'a' }, { id: 'b' }], 'a', 'yok')).toEqual([]);
  });

  it.each([
    ['Drehspieß Sandwich', 'drehspiess-sandwich'],
    ['Şiş Kebap', 'sis-kebap'],
    ['Iskender · Ali Nazik', 'iskender-ali-nazik'],
    ['Käse-Pizza (groß)', 'kase-pizza-gross'],
    ['  Pide   ', 'pide'],
  ])('slug: %s → %s', (name, slug) => expect(slugify(name as string)).toBe(slug));

  it('slug boş kalırsa kısa ek verilir', () =>
    expect(slugWithFallback('···', 'abcdef01-2345')).toBe('x-abcdef01'));

  it('alerjen lejantı bozuk kayıtları atlar', () => {
    expect(
      readAllergenLegend([
        { code: 'a', de: 'Glutenhaltiges Getreide', tr: 'Glutenli tahıl' },
        { de: 'kodsuz' },
        null,
        'metin',
        { code: '7' },
      ]),
    ).toEqual([
      { code: 'a', de: 'Glutenhaltiges Getreide', tr: 'Glutenli tahıl' },
      { code: '7', de: '7', tr: '7' },
    ]);
    expect(readAllergenLegend(null)).toEqual([]);
    expect(readAllergenLegend('[]')).toEqual([]);
  });

  it('listeden çıkarılıp geri eklenen öğe eski yerine döner', () => {
    const order = ['a', 'b', 'c', 'd'];
    expect(toggleInOrder(['a', 'b', 'c'], 'b', order)).toEqual(['a', 'c']);
    expect(toggleInOrder(['a', 'c'], 'b', order)).toEqual(['a', 'b', 'c']);
    expect(toggleInOrder(['a', 'b'], 'd', order)).toEqual(['a', 'b', 'd']);
  });

  it('listede görünmeyen (pasif) seçili öğe korunur', () => {
    expect(toggleInOrder(['pasif', 'c'], 'a', ['a', 'b', 'c'])).toEqual(['pasif', 'a', 'c']);
    expect(toggleInOrder(['pasif', 'c'], 'c', ['a', 'b', 'c'])).toEqual(['pasif']);
  });

  it('kaldırılmış çeşit aynı adla eklenince eski kayıt geri gelir', () => {
    const old = { id: 'k', name_de: 'Kalb', name_tr: 'Dana', price: 1, is_active: false };
    const other = { id: 'h', name_de: 'Hähnchen', name_tr: 'Tavuk', price: 1, is_active: true };
    const fresh = { name_de: ' kalb ', name_tr: '', price: 2, is_active: true };
    expect(reviveVariants([old, other, fresh])).toEqual([
      other,
      { id: 'k', name_de: ' kalb ', name_tr: 'Dana', price: 2, is_active: true },
    ]);
    // Eşleşme yoksa liste aynen kalır; kaldırılmış kayıt da kaydedilmeye devam eder.
    expect(reviveVariants([old, other])).toEqual([old, other]);
  });

  it('aynı adlı ikinci çeşit yakalanır', () => {
    const a = { name_de: 'Klein', name_tr: '', is_active: true };
    const b = { name_de: 'klein ', name_tr: '', is_active: true };
    const c = { name_de: 'Groß', name_tr: '', is_active: true };
    expect(variantNameTaken([a, b, c], b)).toBe(true);
    expect(variantNameTaken([a, b, c], c)).toBe(false);
  });
});
