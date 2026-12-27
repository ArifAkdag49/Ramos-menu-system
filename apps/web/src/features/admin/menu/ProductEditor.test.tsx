import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminCategory, AdminIngredient, AdminOptionGroup, AdminProduct } from '../../../data/adminMenu';
import i18n from '../../../i18n';

// Gerçek modülden `MenuApiError` korunur: editör hatayı `instanceof` ile tanır, sahte bir sınıf
// koyulsaydı kod çakışması testi yanlış dalı ölçerdi.
const api = vi.hoisted(() => ({
  upsertProduct: vi.fn(),
  saveVariants: vi.fn(),
  setProductIngredients: vi.fn(),
  setProductGroups: vi.fn(),
  archiveProduct: vi.fn(),
  duplicateProduct: vi.fn(),
}));

vi.mock('./adminMenuApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./adminMenuApi')>()),
  ...api,
}));

import { MenuApiError } from './adminMenuApi';
import { ProductEditor } from './ProductEditor';

const category: AdminCategory = {
  id: 'c1',
  slug: 'doener',
  name_de: 'Drehspieß',
  name_tr: 'Döner',
  name_en: null,
  name_ar: null,
  is_beverage: false,
  sort: 10,
  is_active: true,
};

const withVariants: AdminProduct = {
  id: 'p05',
  slug: 'drehspiess-sandwich',
  category_id: 'c1',
  code: '05',
  name: 'Drehspieß Sandwich',
  description: null,
  base_price_cents: null,
  allergens: null,
  image_path: null,
  is_active: true,
  is_sold_out: false,
  sort: 10,
  archived_at: null,
  product_variants: [
    { id: 'v-k', name_de: 'Kalb', name_tr: 'Dana', price_cents: 850, is_default: true, sort: 10, is_active: true },
  ],
  product_ingredients: [],
  product_option_groups: [],
};

const flat: AdminProduct = {
  ...withVariants,
  id: 'p02',
  slug: 'suppe',
  code: '02',
  name: 'Kuttelsuppe',
  base_price_cents: 690,
  product_variants: [],
};

const ingredient = (id: string, name_de: string, name_tr: string, is_active = true): AdminIngredient => ({
  id,
  slug: id,
  name_de,
  name_tr,
  is_active,
});
const salad = ingredient('i-salat', 'Salat', 'Marul');
const tomato = ingredient('i-tomate', 'Tomaten', 'Domates');
const onion = ingredient('i-zwiebel', 'Zwiebeln', 'Soğan');
const retired = ingredient('i-alt', 'Gurken', 'Salatalık', false);

const sauce: AdminOptionGroup = {
  id: 'g-sosse',
  slug: 'g-sosse',
  admin_label: 'Soße (Döner)',
  name_de: 'Soße',
  name_tr: 'Sos',
  min_select: 0,
  max_select: 3,
  ticket_format: 'label_values',
  sort: 10,
  is_active: true,
  options: [
    { id: 'o1', name_de: 'Knoblauch', name_tr: 'Sarımsaklı', price_delta_cents: 0, is_default: false, is_exclusive: false, sort: 10, is_active: true },
    { id: 'o2', name_de: 'Scharf', name_tr: 'Acı', price_delta_cents: 50, is_default: false, is_exclusive: false, sort: 20, is_active: true },
  ],
};

const full: AdminProduct = {
  ...flat,
  allergens: 'a,g',
  product_ingredients: [
    { sort: 10, ingredients: salad },
    { sort: 20, ingredients: retired },
    { sort: 30, ingredients: onion },
  ],
};

const legend = [
  { code: 'a', de: 'Gluten', tr: 'Glutenli tahıl' },
  { code: 'c', de: 'Eier', tr: 'Yumurta' },
  { code: 'g', de: 'Milch', tr: 'Süt' },
];

const show = (product: AdminProduct) =>
  render(
    <ProductEditor
      open
      product={product}
      categories={[category]}
      ingredients={[onion, salad, tomato, retired]}
      groups={[sauce]}
      allergenLegend={legend}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
    {
      // "Listede yok, yeni ekle" panelleri menü sorgularını tazelemek için istemciye ihtiyaç duyar.
      wrapper: ({ children }) => (
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      ),
    },
  );

const saveButton = () => screen.getByRole('button', { name: 'Kaydet' });

describe('ProductEditor', () => {
  // Admin ekranı restoranda Türkçe kullanılır; beklenen metinler TR sözlüğünden.
  beforeAll(() => {
    void i18n.changeLanguage('tr');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    api.upsertProduct.mockResolvedValue('p05');
    api.saveVariants.mockResolvedValue(undefined);
    api.setProductIngredients.mockResolvedValue(undefined);
    api.setProductGroups.mockResolvedValue(undefined);
    api.archiveProduct.mockResolvedValue(undefined);
  });

  it('çeşitli üründe tek fiyat alanı yok, çeşit satırları var', () => {
    show(withVariants);
    expect(screen.getAllByLabelText('Fiyat')).toHaveLength(1);
    expect(screen.getByDisplayValue('Kalb')).toBeInTheDocument();
    expect(screen.getByDisplayValue('8,50')).toBeInTheDocument();
  });

  it('çeşitsiz üründe tek fiyat alanı görünür', () => {
    show(flat);
    expect(screen.getByLabelText('Fiyat')).toHaveValue('6,90');
  });

  it('“7,5” girilince kayda 750 kuruş gider', async () => {
    const user = userEvent.setup();
    show(withVariants);
    const price = screen.getByDisplayValue('8,50');
    await user.clear(price);
    await user.type(price, '7,5');
    await user.click(saveButton());

    expect(api.saveVariants).toHaveBeenCalledWith('p05', [
      expect.objectContaining({ id: 'v-k', price_cents: 750 }),
    ]);
    // Varyantlı üründe taban fiyat null yazılır: iki fiyat kaynağı kalmaz.
    expect(api.upsertProduct).toHaveBeenCalledWith(expect.objectContaining({ base_price_cents: null }));
  });

  it('numara çakışmasında hata numara alanının altında görünür', async () => {
    const user = userEvent.setup();
    api.upsertProduct.mockRejectedValue(new MenuApiError('23505', 'duplicate key'));
    show(withVariants);
    await user.click(saveButton());

    const message = await screen.findByText('Bu numara başka üründe kullanılıyor');
    expect(message).toBeInTheDocument();
    expect(screen.getByLabelText('Numara')).toHaveAttribute('aria-invalid', 'true');
  });

  it('Menüden kaldır önce onay ister, sonra çağırır', async () => {
    const user = userEvent.setup();
    show(withVariants);

    await user.click(screen.getByRole('button', { name: 'Menüden kaldır' }));
    expect(api.archiveProduct).not.toHaveBeenCalled();
    expect(screen.getByText(/menüden kalksın mı/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Menüden kaldır' }));
    expect(api.archiveProduct).toHaveBeenCalledWith('p05');
  });

  it('ekran sade: fiş önizleme ve grup düzenleme yok, uzun listeler kapalı', () => {
    show(full);
    expect(screen.queryByTestId('ticket-preview')).toBeNull();
    expect(screen.queryByText('Fiş önizleme')).toBeNull();
    expect(screen.queryByRole('button', { name: /seçenek ekle|yeni seçim grubu/i })).toBeNull();
    // Kapalı satır şu anki durumu söyler; seçilmemiş çipler ekranda değildir.
    expect(screen.getByRole('button', { name: /Malzemeler.*Marul, Soğan/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /Alerjenler.*Glutenli tahıl, Süt/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Soslar ve ekstralar.*Seçilmedi/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Domates' })).toBeNull();
  });

  it('malzeme, sos ve alerjen dokununca seçilir; pasif malzeme bağlantısı korunur', async () => {
    const user = userEvent.setup();
    api.upsertProduct.mockResolvedValue('p02');
    show(full);

    await user.click(screen.getByRole('button', { name: /^Malzemeler/ }));
    await user.click(screen.getByRole('button', { name: 'Domates' }));
    // Yanlışlıkla kapatılıp geri açılan malzeme eski yerine döner.
    await user.click(screen.getByRole('button', { name: 'Marul' }));
    await user.click(screen.getByRole('button', { name: 'Marul' }));

    await user.click(screen.getByRole('button', { name: /^Soslar ve ekstralar/ }));
    expect(screen.getByText('Sarımsaklı, Acı +0,50 €')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /^Sos/ }));

    await user.click(screen.getByRole('button', { name: /^Alerjenler/ }));
    await user.click(screen.getByRole('button', { name: 'c · Yumurta' }));
    await user.click(saveButton());

    expect(api.setProductIngredients).toHaveBeenCalledWith('p02', ['i-salat', 'i-alt', 'i-zwiebel', 'i-tomate']);
    expect(api.setProductGroups).toHaveBeenCalledWith('p02', ['g-sosse']);
    expect(api.upsertProduct).toHaveBeenCalledWith(expect.objectContaining({ allergens: 'a,c,g' }));
  });

  it('dokunulmayan ürün aynen kaydedilir', async () => {
    const user = userEvent.setup();
    api.upsertProduct.mockResolvedValue('p02');
    show(full);
    await user.click(saveButton());
    expect(api.upsertProduct).toHaveBeenCalledWith(
      expect.objectContaining({ base_price_cents: 690, allergens: 'a,g', is_active: true, is_sold_out: false }),
    );
    expect(api.setProductIngredients).toHaveBeenCalledWith('p02', ['i-salat', 'i-alt', 'i-zwiebel']);
    expect(api.setProductGroups).toHaveBeenCalledWith('p02', []);
    expect(api.saveVariants).not.toHaveBeenCalled();
  });

  it('ilk çeşit ürünün fiyatıyla gelir', async () => {
    const user = userEvent.setup();
    show(flat);
    await user.click(screen.getByRole('button', { name: /Çeşit ekle/ }));
    expect(screen.getByLabelText('Fiyat')).toHaveValue('6,90');
    await user.type(screen.getByLabelText('Almanca ad'), 'Klein');
    await user.click(saveButton());
    expect(api.saveVariants).toHaveBeenCalledWith('p05', [
      expect.objectContaining({ id: undefined, name_de: 'Klein', price_cents: 690, is_active: true }),
    ]);
    expect(api.upsertProduct).toHaveBeenCalledWith(expect.objectContaining({ base_price_cents: null }));
  });

  it('kaldırılan çeşit pasifleşir; aynı adla eklenince eski kayıt geri gelir', async () => {
    const user = userEvent.setup();
    show(withVariants);
    await user.click(screen.getByRole('button', { name: 'Bu çeşidi kaldır' }));
    expect(screen.queryByDisplayValue('Kalb')).toBeNull();

    await user.click(screen.getByRole('button', { name: /Çeşit ekle/ }));
    await user.type(screen.getByLabelText('Almanca ad'), 'Kalb');
    await user.type(screen.getByLabelText('Fiyat'), '9');
    await user.click(saveButton());
    expect(api.saveVariants).toHaveBeenCalledWith('p05', [
      expect.objectContaining({ id: 'v-k', name_de: 'Kalb', name_tr: 'Dana', price_cents: 900, is_active: true }),
    ]);
  });

  it('aynı adlı iki çeşit kaydedilmez, hata satırda görünür', async () => {
    const user = userEvent.setup();
    show(withVariants);
    await user.click(screen.getByRole('button', { name: 'Çeşit ekle' }));
    const names = screen.getAllByLabelText('Almanca ad');
    await user.type(names[1]!, 'kalb');
    await user.type(screen.getAllByLabelText('Fiyat')[1]!, '9');
    await user.click(saveButton());
    expect(screen.getAllByText('Bu ad zaten var')).toHaveLength(2);
    expect(api.upsertProduct).not.toHaveBeenCalled();
  });
});
