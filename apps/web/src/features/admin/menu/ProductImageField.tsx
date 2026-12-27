import { clsx } from 'clsx';
import { ImagePlus } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../ui/Button';
import { ProductImage } from '../../../ui/ProductImage';
import { removeProductImage, uploadProductImage, validateImageFile } from './imageUpload';

const ACCEPT = 'image/jpeg,image/png,image/webp';

/**
 * Ürün fotoğrafı: küçük kare + yanında düğmeler. Fotoğraf **yoksa** bu bir hata değildir (seed hiçbir
 * ürüne görsel yazmaz, BUILD-PROMPT §11); aynı ölçüde yer tutucu durur, fotoğraf gelince düzen kaymaz
 * (§10.11). Dosya bu satırın üzerine sürüklenip de bırakılabilir.
 */
export function ProductImageField({
  product,
  onChanged,
}: {
  product: { id: string; code: string | null; image_path: string | null };
  onChanged: (path: string | null) => void;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) {
      setError(t(`admin.menu.image.error.${problem}`));
      return;
    }
    setError(null);
    setBusy('upload');
    try {
      const path = await uploadProductImage(product, file);
      onChanged(path);
    } catch {
      setError(t('admin.menu.image.error.failed'));
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = async () => {
    setConfirmRemove(false);
    setError(null);
    setBusy('remove');
    try {
      await removeProductImage(product);
      onChanged(null);
    } catch {
      setError(t('admin.menu.image.error.failed'));
    } finally {
      setBusy(null);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    void handleFile(e.dataTransfer.files[0]);
  };

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        aria-label={t('admin.menu.image.choose')}
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={clsx('flex items-center gap-4 rounded-card', dragging && 'outline-2 outline-offset-4 outline-lime')}
      >
        <div className="w-24 shrink-0">
          <ProductImage path={product.image_path} size="full" code={product.code} />
        </div>
        {confirmRemove ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">{t('admin.menu.image.removeConfirm')}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => void handleRemove()}>
                {t('admin.menu.image.remove')}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmRemove(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              icon={<ImagePlus aria-hidden size={18} />}
              loading={busy === 'upload'}
              disabled={busy !== null}
              onClick={() => inputRef.current?.click()}
            >
              {product.image_path ? t('admin.menu.image.replace') : t('admin.menu.image.choose')}
            </Button>
            {product.image_path ? (
              <Button
                variant="ghost"
                loading={busy === 'remove'}
                disabled={busy !== null}
                onClick={() => setConfirmRemove(true)}
              >
                {t('admin.menu.image.remove')}
              </Button>
            ) : null}
          </div>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-danger-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}
