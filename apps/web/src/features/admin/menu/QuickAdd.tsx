import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AdminIngredient } from '../../../data/adminMenu';
import { qk } from '../../../data/keys';
import { Button } from '../../../ui/Button';
import { MenuApiError, upsertIngredient } from './adminMenuApi';
import { TextField } from './fields';
import { cleanName, nameError, QUICK_NAME_MAX, type NameError } from './quickAddLogic';

const NAME_ERROR_KEY = {
  required: 'admin.menu.quick.errors.required',
  too_long: 'admin.menu.quick.errors.tooLong',
  taken: 'admin.menu.quick.errors.taken',
} as const satisfies Record<NameError, string>;

/** Sunucu hatası: aynı grupta aynı ad (23505) ayrı söylenir, gerisi genel hata. */
const saveErrorKey = (e: unknown) =>
  e instanceof MenuApiError && e.code === '23505'
    ? 'admin.menu.quick.errors.taken'
    : e instanceof MenuApiError && e.code === '42501'
      ? 'errors.not_authorized'
      : 'errors.unknown';

/**
 * Listede olmayan malzemeyi ürünü bırakmadan ekler. Kayıt malzeme kütüphanesine hemen yazılır
 * (Malzemeler sekmesinde de görünür); ürüne bağlanması ürünün kendi Kaydet'iyle olur.
 * Düzenleyicide `<form>` yok, ama alanlarda Enter'ın yine de ekleme yapması için yakalanır.
 */
export function QuickAddIngredient({
  ingredients,
  onCreated,
}: {
  ingredients: readonly AdminIngredient[];
  onCreated: (id: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [de, setDe] = useState('');
  const [tr, setTr] = useState('');
  const [shown, setShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameErr = nameError(de, ingredients.map((i) => i.name_de));
  const reset = () => {
    setOpen(false);
    setDe('');
    setTr('');
    setShown(false);
    setError(null);
  };

  const submit = async () => {
    if (saving) return;
    setShown(true);
    if (nameErr) return;
    setSaving(true);
    setError(null);
    try {
      const id = await upsertIngredient({ name_de: cleanName(de), name_tr: cleanName(tr) || null, is_active: true });
      await queryClient.invalidateQueries({ queryKey: qk.menu });
      onCreated(id);
      reset();
    } catch (e) {
      setError(t(saveErrorKey(e)));
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <div>
        <Button variant="ghost" icon={<Plus aria-hidden size={18} />} onClick={() => setOpen(true)}>
          {t('admin.menu.quick.newIngredient')}
        </Button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={t('admin.menu.quick.newIngredient')}
      onKeyDown={(e) => {
        // Düğmelerde Enter kendi işini yapar; burada yalnız yazı alanındaki Enter yakalanır.
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          void submit();
        }
      }}
      className="flex flex-col gap-3 rounded-control border border-border p-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={t('admin.menu.nameDe')}
          value={de}
          maxLength={QUICK_NAME_MAX}
          lang="de"
          placeholder="Gurken"
          error={shown && nameErr ? t(NAME_ERROR_KEY[nameErr]) : null}
          onChange={setDe}
        />
        <TextField
          label={t('admin.menu.nameTr')}
          value={tr}
          maxLength={QUICK_NAME_MAX}
          placeholder="Salatalık"
          onChange={setTr}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-danger-ink">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" loading={saving} onClick={() => void submit()}>
          {t('common.add')}
        </Button>
        <Button variant="ghost" disabled={saving} onClick={reset}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
