import { clsx } from 'clsx';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../ui/Button';
import { IconButton } from '../../../ui/IconButton';
import { TextField } from './fields';

export interface VariantDraft {
  /** Yeni satırların henüz `id`'si yok; liste anahtarı bunun üzerinden yürür. */
  key: string;
  id?: string;
  name_de: string;
  name_tr: string;
  priceInput: string;
  is_default: boolean;
  is_active: boolean;
}

const newVariantDraft = (priceInput: string): VariantDraft => ({
  key: crypto.randomUUID(),
  name_de: '',
  name_tr: '',
  priceInput,
  is_default: false,
  is_active: true,
});

/**
 * Çeşitler (Tavuk / Dana, Küçük / Büyük): ad, Türkçesi, fiyat, çöp kutusu — başka bir şey yok.
 * Sıra ve "varsayılan" bu ekranda değiştirilmez; kayıtlı değerleri olduğu gibi korunur, garson
 * panelinde varsayılan yoksa ilk çeşit seçili gelir (`defaultSelection`).
 *
 * Kayıtlı çeşit **silinmez**, pasifleşir ve listeden kalkar: `order_items.variant_id` geçmiş
 * siparişleri ona bağlar. Aynı adla yeniden eklenirse eski kayıt geri açılır (`reviveVariants`).
 */
export function VariantsEditor({
  variants,
  errors,
  startPrice,
  onChange,
}: {
  variants: VariantDraft[];
  errors: Record<string, string | undefined>;
  /** İlk çeşit eklenirken üründeki tek fiyat hazır gelir; iki kez yazılmaz. */
  startPrice: string;
  onChange: (next: VariantDraft[]) => void;
}) {
  const { t } = useTranslation();
  const active = variants.filter((v) => v.is_active);

  const patch = (key: string, fields: Partial<VariantDraft>) =>
    onChange(variants.map((v) => (v.key === key ? { ...v, ...fields } : v)));

  const remove = (target: VariantDraft) =>
    onChange(
      target.id
        ? variants.map((v) => (v.key === target.key ? { ...v, is_active: false, is_default: false } : v))
        : variants.filter((v) => v.key !== target.key),
    );

  return (
    <div className="flex flex-col gap-3">
      {active.length > 0 ? (
        <ul className="flex flex-col gap-4 sm:gap-2">
          {active.map((v, i) => {
            // Geniş ekranda etiketler yalnız ilk satırda görünür, altındakiler tablo gibi hizalanır.
            const labelClassName = i > 0 ? 'sm:sr-only' : undefined;
            return (
              <li key={v.key} className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[1fr_1fr_6.5rem_3rem]">
                <TextField
                  label={t('admin.menu.nameDe')}
                  labelClassName={labelClassName}
                  value={v.name_de}
                  lang="de"
                  error={errors[`${v.key}:name`]}
                  onChange={(name_de) => patch(v.key, { name_de })}
                />
                <TextField
                  label={t('admin.menu.nameTr')}
                  labelClassName={labelClassName}
                  value={v.name_tr}
                  onChange={(name_tr) => patch(v.key, { name_tr })}
                />
                <TextField
                  label={t('admin.menu.price')}
                  labelClassName={labelClassName}
                  value={v.priceInput}
                  inputMode="decimal"
                  placeholder="8,50"
                  inputClassName="tabular"
                  error={errors[`${v.key}:price`]}
                  onChange={(priceInput) => patch(v.key, { priceInput })}
                />
                <IconButton
                  label={t('admin.menu.variants.deactivate')}
                  icon={<Trash2 aria-hidden size={18} />}
                  onClick={() => remove(v)}
                  className={clsx('mt-[1.375rem] justify-self-end', i > 0 && 'sm:mt-0')}
                />
              </li>
            );
          })}
        </ul>
      ) : null}

      <div>
        <Button
          variant="secondary"
          icon={<Plus aria-hidden size={18} />}
          onClick={() => onChange([...variants, newVariantDraft(active.length === 0 ? startPrice : '')])}
        >
          {active.length > 0 ? t('admin.menu.variants.add') : t('admin.menu.variants.addFirst')}
        </Button>
      </div>
    </div>
  );
}
