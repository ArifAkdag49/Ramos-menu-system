import { formatEuro, localName } from '@ramos/shared';
import { Check, Copy, Save, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AdminCategory, AdminIngredient, AdminOptionGroup, AdminProduct } from '../../../data/adminMenu';
import { Button } from '../../../ui/Button';
import { Chip } from '../../../ui/Chip';
import { Sheet } from '../../../ui/Sheet';
import {
  archiveProduct,
  duplicateProduct,
  MenuApiError,
  saveVariants,
  setProductGroups,
  setProductIngredients,
  upsertProduct,
  type VariantInput,
} from './adminMenuApi';
import { Disclosure, Section, SelectField, TextArea, TextField, Toggle } from './fields';
import { reviveVariants, toggleInOrder, variantNameTaken, type AllergenEntry } from './menuAdminLogic';
import { centsToInput, parseEuroInput } from './money';
import { ProductImageField } from './ProductImageField';
import { QuickAddIngredient } from './QuickAdd';
import { VariantsEditor, type VariantDraft } from './VariantsEditor';

interface Form {
  code: string;
  name: string;
  description: string;
  category_id: string;
  basePriceInput: string;
  allergens: string[];
  is_active: boolean;
  is_sold_out: boolean;
  variants: VariantDraft[];
  ingredientIds: string[];
  groupIds: string[];
  image_path: string | null;
}

const draftsFrom = (product: AdminProduct | null): VariantDraft[] =>
  (product?.product_variants ?? [])
    .slice()
    .sort((a, b) => a.sort - b.sort)
    .map((v) => ({
      key: v.id,
      id: v.id,
      name_de: v.name_de,
      name_tr: v.name_tr ?? '',
      priceInput: centsToInput(v.price_cents),
      is_default: v.is_default,
      is_active: v.is_active,
    }));

function formFrom(product: AdminProduct | null, fallbackCategoryId: string): Form {
  return {
    code: product?.code ?? '',
    name: product?.name ?? '',
    description: product?.description ?? '',
    category_id: product?.category_id ?? fallbackCategoryId,
    basePriceInput: product?.base_price_cents != null ? centsToInput(product.base_price_cents) : '',
    allergens: (product?.allergens ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    is_active: product?.is_active ?? true,
    is_sold_out: product?.is_sold_out ?? false,
    variants: draftsFrom(product),
    ingredientIds: (product?.product_ingredients ?? [])
      .slice()
      .sort((a, b) => a.sort - b.sort)
      .map((pi) => pi.ingredients.id),
    groupIds: (product?.product_option_groups ?? [])
      .slice()
      .sort((a, b) => a.sort - b.sort)
      .map((pg) => pg.option_groups.id),
    image_path: product?.image_path ?? null,
  };
}

/**
 * Ürün editörü — listedeki satıra dokununca sağdan açılan çekmece (masaüstü öncelikli, telefonda
 * tam ekran). Tek ana eylem **Kaydet**tir; Çoğalt ve Menüden kaldır altta, sessiz durur
 * (BUILD-PROMPT §10.1).
 *
 * İşletme sahibi için **kasıtlı olarak sade** (27.12.2026): sık değişenler (fotoğraf, ad, fiyat,
 * satışta/tükendi) açıkta; malzeme, sos/ekstra ve alerjen tek satırlık özetle kapalı durur. Üçünde de
 * tek hareket vardır: dokun, seçilsin ya da kalksın. Seçim gruplarının **içi** (seçenek, fiyat farkı,
 * en az/en çok) burada değil Seçim grupları sekmesinde düzenlenir — gruplar ortaktır, bir üründe
 * yapılan değişiklik hepsini etkilerdi. Fiş önizlemesi Ayarlar'da ve sipariş geçmişindedir.
 *
 * Kaydetme sırası kasıtlı: önce ürün satırı (yeni üründe `id` buradan gelir), sonra varyantlar,
 * en son bağlantılar. Ürün numarası çakışırsa (`23505`) hiçbir bağlantı yazılmamış olur.
 *
 * Form durumu yalnız ilk render'da kurulur; başka bir ürüne geçildiğinde çağıran taraf `key` ile
 * bileşeni yeniden doğurur (React'in "duruma anahtarla sıfırla" kalıbı). Efekt içinde `setState`
 * çağırmak aynı işi yapardı ama her ürün değişiminde fazladan bir render turu doğururdu.
 */
export function ProductEditor({
  product,
  categories,
  ingredients,
  groups,
  allergenLegend,
  open,
  onClose,
  onSaved,
}: {
  product: AdminProduct | null;
  categories: AdminCategory[];
  ingredients: AdminIngredient[];
  groups: AdminOptionGroup[];
  allergenLegend: AllergenEntry[];
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === 'de' ? 'de' : 'tr';
  const [initial] = useState<Form>(() => formFrom(product, categories[0]?.id ?? ''));
  const [form, setForm] = useState<Form>(initial);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const patch = (fields: Partial<Form>) => setForm((f) => ({ ...f, ...fields }));
  const variants = reviveVariants(form.variants);
  const activeVariants = variants.filter((v) => v.is_active);
  const hasVariants = activeVariants.length > 0;

  // Üründe olanlar önde, kalanlar arkada. Sıra panel açıldığı andaki seçime göredir: dokununca
  // hiçbir şey yer değiştirmez.
  const ingredientRows = selectedFirst(ingredients.filter((i) => i.is_active), initial.ingredientIds);
  const groupRows = selectedFirst(groups.filter((g) => g.is_active), initial.groupIds);
  // Kayıt sırası: pasifleştiği için ekranda görünmeyen bağlantılar da kendi yerini korur.
  const ingredientOrder = [...initial.ingredientIds, ...ingredientRows.map((i) => i.id)];
  const groupOrder = [...initial.groupIds, ...groupRows.map((g) => g.id)];
  const allergenOrder = allergenLegend.map((a) => a.code);

  const summaryOf = (names: string[]) => (names.length > 0 ? names.join(', ') : t('admin.menu.noneChosen'));

  const validate = (): Record<string, string> | null => {
    const found: Record<string, string> = {};
    if (!form.name.trim()) found.name = t('admin.menu.errors.nameRequired');
    if (!form.category_id) found.category = t('admin.menu.errors.categoryRequired');

    if (hasVariants) {
      for (const v of activeVariants) {
        if (!v.name_de.trim()) found[`${v.key}:name`] = t('admin.menu.errors.nameRequired');
        else if (variantNameTaken(variants, v)) found[`${v.key}:name`] = t('admin.menu.quick.errors.taken');
        if (parseEuroInput(v.priceInput) === null) found[`${v.key}:price`] = t('admin.menu.errors.priceInvalid');
      }
    } else if (parseEuroInput(form.basePriceInput) === null) {
      found.basePrice = t('admin.menu.errors.priceInvalid');
    }
    return Object.keys(found).length > 0 ? found : null;
  };

  const handleSave = async () => {
    const problems = validate();
    if (problems) {
      setErrors(problems);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const id = await upsertProduct({
        id: product?.id,
        category_id: form.category_id,
        code: form.code.trim() || null,
        name: form.name.trim(),
        description: form.description.trim() || null,
        // Varyantlı üründe taban fiyat **null** olmalıdır: iki fiyat kaynağı kalırsa hangisinin
        // geçerli olduğu belirsizleşir ve garson ekranında yanlış tutar çıkar.
        base_price_cents: hasVariants ? null : parseEuroInput(form.basePriceInput),
        allergens: form.allergens.length > 0 ? form.allergens.join(',') : null,
        is_active: form.is_active,
        is_sold_out: form.is_sold_out,
        sort: product?.sort ?? 0,
      });

      if (variants.length > 0) {
        const rows: VariantInput[] = variants.map((v, i) => ({
          id: v.id,
          name_de: v.name_de.trim(),
          name_tr: v.name_tr.trim() || null,
          price_cents: parseEuroInput(v.priceInput) ?? 0,
          is_default: v.is_default,
          sort: (i + 1) * 10,
          is_active: v.is_active,
        }));
        await saveVariants(id, rows);
      }
      await setProductIngredients(id, form.ingredientIds);
      await setProductGroups(id, form.groupIds);

      onSaved(t('admin.menu.saved'));
    } catch (e) {
      const problem = errorFor(e);
      setErrors({ [problem.field]: t(problem.key) });
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!product) return;
    setSaving(true);
    try {
      await duplicateProduct(product);
      onSaved(t('admin.menu.duplicated'));
    } catch (e) {
      const problem = errorFor(e);
      setErrors({ [problem.field]: t(problem.key) });
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!product) return;
    setSaving(true);
    try {
      await archiveProduct(product.id);
      onSaved(t('admin.menu.archived'));
    } catch (e) {
      const problem = errorFor(e);
      setErrors({ [problem.field]: t(problem.key) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      side="right"
      busy={saving}
      onClose={onClose}
      title={product ? product.name : t('admin.menu.products.new')}
      closeLabel={t('common.close')}
      footer={
        <Button fullWidth size="lg" icon={<Save aria-hidden size={20} />} loading={saving} onClick={() => void handleSave()}>
          {t('common.save')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4 pb-4">
        {errors.form ? (
          <p role="alert" className="rounded-card border border-danger/40 bg-danger/15 px-3 py-2 text-sm text-danger-ink">
            {errors.form}
          </p>
        ) : null}

        <Card>
          {product ? (
            <ProductImageField
              product={{ id: product.id, code: product.code, image_path: form.image_path }}
              onChanged={(image_path) => patch({ image_path })}
            />
          ) : (
            <p className="text-xs text-muted">{t('admin.menu.image.saveFirst')}</p>
          )}
          <TextField
            label={t('admin.menu.productName')}
            value={form.name}
            error={errors.name}
            onChange={(name) => patch({ name })}
          />
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <TextField
              label={t('admin.menu.code')}
              value={form.code}
              error={errors.code}
              maxLength={8}
              placeholder="05"
              inputClassName="tabular"
              onChange={(code) => patch({ code })}
            />
            <SelectField
              label={t('admin.menu.category')}
              value={form.category_id}
              onChange={(category_id) => patch({ category_id })}
              options={categories.map((c) => ({ value: c.id, label: localName(c, locale) }))}
            />
          </div>
          <TextArea
            label={t('admin.menu.description')}
            rows={2}
            value={form.description}
            onChange={(description) => patch({ description })}
          />
        </Card>

        <Section title={t('admin.menu.price')}>
          {hasVariants ? null : (
            <TextField
              label={t('admin.menu.price')}
              labelClassName="sr-only"
              value={form.basePriceInput}
              error={errors.basePrice}
              inputMode="decimal"
              placeholder="7,50"
              inputClassName="tabular sm:w-40"
              onChange={(basePriceInput) => patch({ basePriceInput })}
            />
          )}
          <VariantsEditor
            variants={form.variants}
            errors={errors}
            startPrice={form.basePriceInput}
            onChange={(next) => patch({ variants: next })}
          />
        </Section>

        <Card>
          <Toggle
            label={t('admin.menu.isActive')}
            hint={t('admin.menu.isActiveHint')}
            checked={form.is_active}
            onChange={(is_active) => patch({ is_active })}
          />
          <Toggle
            label={t('admin.menu.isSoldOut')}
            hint={t('admin.menu.isSoldOutHint')}
            checked={form.is_sold_out}
            onChange={(is_sold_out) => patch({ is_sold_out })}
          />
        </Card>

        <div className="divide-y divide-border overflow-hidden rounded-card border border-border">
          <Disclosure
            title={t('admin.menu.sections.ingredients')}
            summary={summaryOf(
              form.ingredientIds.flatMap((id) => {
                const i = ingredients.find((x) => x.id === id && x.is_active);
                return i ? [localName(i, locale)] : [];
              }),
            )}
          >
            <p className="text-xs text-muted">{t('admin.menu.ingredients.pickHint')}</p>
            <ChipPicker
              items={ingredientRows.map((i) => ({ id: i.id, label: localName(i, locale) }))}
              selected={form.ingredientIds}
              onToggle={(id) =>
                setForm((f) => ({ ...f, ingredientIds: toggleInOrder(f.ingredientIds, id, ingredientOrder) }))
              }
            />
            <QuickAddIngredient
              ingredients={ingredients}
              onCreated={(id) => setForm((f) => ({ ...f, ingredientIds: [...f.ingredientIds, id] }))}
            />
          </Disclosure>

          <Disclosure
            title={t('admin.menu.sections.groups')}
            summary={summaryOf(
              form.groupIds.flatMap((id) => {
                const g = groups.find((x) => x.id === id && x.is_active);
                return g ? [localName(g, locale)] : [];
              }),
            )}
          >
            <p className="text-xs text-muted">{t('admin.menu.groups.pickHint')}</p>
            <div className="flex flex-col gap-3">
              {groupRows.map((g) => (
                <Toggle
                  key={g.id}
                  label={localName(g, locale)}
                  hint={g.options
                    .filter((o) => o.is_active)
                    .sort((a, b) => a.sort - b.sort)
                    .map((o) =>
                      o.price_delta_cents > 0
                        ? `${localName(o, locale)} +${formatEuro(o.price_delta_cents)}`
                        : localName(o, locale),
                    )
                    .join(', ')}
                  checked={form.groupIds.includes(g.id)}
                  onChange={() =>
                    setForm((f) => ({ ...f, groupIds: toggleInOrder(f.groupIds, g.id, groupOrder) }))
                  }
                />
              ))}
            </div>
          </Disclosure>

          <Disclosure
            title={t('admin.menu.sections.allergens')}
            summary={summaryOf(
              form.allergens.map((code) => allergenLegend.find((a) => a.code === code)?.[locale] ?? code),
            )}
          >
            <ChipPicker
              items={allergenLegend.map((a) => ({ id: a.code, label: `${a.code} · ${a[locale]}` }))}
              selected={form.allergens}
              onToggle={(code) =>
                setForm((f) => ({ ...f, allergens: toggleInOrder(f.allergens, code, allergenOrder) }))
              }
            />
          </Disclosure>
        </div>

        {product ? (
          confirmArchive ? (
            <div className="flex flex-col gap-3 rounded-card border border-danger/40 bg-danger/10 p-4">
              <p className="text-sm text-danger-ink">{t('admin.menu.archiveConfirm')}</p>
              <div className="flex gap-2">
                <Button variant="danger" loading={saving} onClick={() => void handleArchive()}>
                  {t('admin.menu.archive')}
                </Button>
                <Button variant="ghost" onClick={() => setConfirmArchive(false)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                icon={<Copy aria-hidden size={18} />}
                disabled={saving}
                onClick={() => void handleDuplicate()}
              >
                {t('common.duplicate')}
              </Button>
              <Button
                variant="ghost"
                icon={<Trash2 aria-hidden size={18} />}
                disabled={saving}
                onClick={() => setConfirmArchive(true)}
              >
                {t('admin.menu.archive')}
              </Button>
            </div>
          )
        ) : null}
      </div>
    </Sheet>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 rounded-card border border-border p-4">{children}</div>;
}

/** Dokunulunca açılıp kapanan çipler. Seçili olan yalnız renkle değil, onay işaretiyle de ayrılır. */
function ChipPicker({
  items,
  selected,
  onToggle,
}: {
  items: { id: string; label: string }[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((x) => {
        const on = selected.includes(x.id);
        return (
          <Chip
            key={x.id}
            selected={on}
            icon={on ? <Check aria-hidden size={16} /> : undefined}
            className="text-sm"
            onClick={() => onToggle(x.id)}
          >
            {x.label}
          </Chip>
        );
      })}
    </div>
  );
}

/** Seçili olanlar kendi sırasıyla önde, kalanlar kütüphane sırasıyla arkada. */
function selectedFirst<T extends { id: string }>(all: T[], selected: string[]): T[] {
  const rank = (x: T) => {
    const i = selected.indexOf(x.id);
    return i < 0 ? selected.length : i;
  };
  return [...all].sort((a, b) => rank(a) - rank(b));
}

type ErrorField = 'code' | 'form';
type ErrorKey =
  | 'admin.menu.errors.codeTaken'
  | 'admin.menu.errors.inUse'
  | 'errors.not_authorized'
  | 'errors.unknown';

/**
 * Kayıt hatasını alana bağlar. `23505` ürün numarası benzersizlik ihlalidir ve tek çözümü
 * numarayı değiştirmektir — bu yüzden mesaj genel bir toast değil, **alanın altında** durur.
 * `23503` kaydın başka yerde kullanıldığını söyler; çözüm silmek değil pasifleştirmektir
 * (global-constraints §Kayıtlar).
 */
function errorFor(e: unknown): { field: ErrorField; key: ErrorKey } {
  if (e instanceof MenuApiError) {
    if (e.code === '23505') return { field: 'code', key: 'admin.menu.errors.codeTaken' };
    if (e.code === '23503') return { field: 'form', key: 'admin.menu.errors.inUse' };
    if (e.code === '42501') return { field: 'form', key: 'errors.not_authorized' };
  }
  return { field: 'form', key: 'errors.unknown' };
}
