import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminIngredient } from '../../../data/adminMenu';
import i18n from '../../../i18n';

const api = vi.hoisted(() => ({
  upsertIngredient: vi.fn(),
}));

vi.mock('./adminMenuApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./adminMenuApi')>()),
  ...api,
}));

import { MenuApiError } from './adminMenuApi';
import { QuickAddIngredient } from './QuickAdd';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

const onion: AdminIngredient = { id: 'i1', slug: 'zwiebeln', name_de: 'Zwiebeln', name_tr: 'Soğan', is_active: true };

describe('QuickAdd', () => {
  beforeAll(() => {
    void i18n.changeLanguage('tr');
  });
  beforeEach(() => vi.clearAllMocks());

  it('yeni malzeme oluşturulur ve ürüne seçilir', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    api.upsertIngredient.mockResolvedValue('i-new');
    render(<QuickAddIngredient ingredients={[onion]} onCreated={onCreated} />, { wrapper });

    await user.click(screen.getByRole('button', { name: 'Listede yok — yeni malzeme ekle' }));
    await user.type(screen.getByLabelText('Almanca ad'), '  Gurken ');
    await user.type(screen.getByLabelText('Türkçe ad'), 'Salatalık');
    await user.click(screen.getByRole('button', { name: 'Ekle' }));

    expect(api.upsertIngredient).toHaveBeenCalledWith({ name_de: 'Gurken', name_tr: 'Salatalık', is_active: true });
    expect(onCreated).toHaveBeenCalledWith('i-new');
    // Panel kapanır, düğme geri gelir.
    expect(screen.getByRole('button', { name: 'Listede yok — yeni malzeme ekle' })).toBeInTheDocument();
  });

  it('aynı adlı malzeme kaydedilmez', async () => {
    const user = userEvent.setup();
    render(<QuickAddIngredient ingredients={[onion]} onCreated={vi.fn()} />, { wrapper });
    await user.click(screen.getByRole('button', { name: 'Listede yok — yeni malzeme ekle' }));
    await user.type(screen.getByLabelText('Almanca ad'), 'zwiebeln{Enter}');
    expect(screen.getByText('Bu ad zaten var')).toBeInTheDocument();
    expect(api.upsertIngredient).not.toHaveBeenCalled();
  });

  it('sunucudaki ad çakışması söylenir, panel açık kalır', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    api.upsertIngredient.mockRejectedValue(new MenuApiError('23505', 'duplicate'));
    render(<QuickAddIngredient ingredients={[onion]} onCreated={onCreated} />, { wrapper });
    await user.click(screen.getByRole('button', { name: 'Listede yok — yeni malzeme ekle' }));
    await user.type(screen.getByLabelText('Almanca ad'), 'Gurken{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu ad zaten var');
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('Vazgeç düğmesinde Enter kayıt yapmaz', async () => {
    const user = userEvent.setup();
    render(<QuickAddIngredient ingredients={[onion]} onCreated={vi.fn()} />, { wrapper });
    await user.click(screen.getByRole('button', { name: 'Listede yok — yeni malzeme ekle' }));
    await user.type(screen.getByLabelText('Almanca ad'), 'Gurken');
    screen.getByRole('button', { name: 'Vazgeç' }).focus();
    await user.keyboard('{Enter}');
    expect(api.upsertIngredient).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Almanca ad')).toBeNull();
  });
});
