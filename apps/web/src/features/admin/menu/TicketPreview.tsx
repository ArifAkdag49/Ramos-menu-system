import { clsx } from 'clsx';
import { linesToText, renderTicket, type Line, type TicketPayload } from '@ramos/shared';
import { useMemo } from 'react';

const COLUMNS = 48;

/**
 * Fiş önizlemesi: sipariş çekmecesi gerçek bir fiş işini, Ayarlar ise örnek fişi aynı kâğıtla gösterir —
 * ikisi arasında görsel fark olmasın diye çizim tek yerdedir. Kutu 48 kolonluk tek aralıklı yazıyla
 * çizilir (BUILD-PROMPT §5); ters renkli satırlar yazıcıdaki gibi zemin/yazı renkleri değişmiş görünür.
 */
export function TicketPayloadPaper({
  payload,
  transliterate = false,
}: {
  payload: TicketPayload;
  /** Ayarlar önizlemesi: yazıcının transliterasyon anahtarı açıksa kâğıtta "Ş" yerine "S" görünür. */
  transliterate?: boolean;
}) {
  const lines = useMemo(
    () => renderTicket(payload, { columns: COLUMNS, transliterate }),
    [payload, transliterate],
  );
  return <TicketPaper lines={lines} />;
}

/**
 * Fiş her zaman Almanca (BUILD-PROMPT §5). TR arayüzde de bu kutunun içeriği Almanca kalır,
 * bu yüzden kapsayıcıya `lang="de"` verilir: ekran okuyucu doğru sesle okur ve `text-transform`
 * uygulayan bir stil "i" harfini Türkçe kuralıyla "İ" yapamaz (§6).
 */
function TicketPaper({ lines }: { lines: Line[] }) {
  return (
    <div
      lang="de"
      data-testid="ticket-preview"
      className="@container overflow-x-auto rounded-card border border-border bg-[#F5F5F0] p-4 text-[#0A0A0A]"
    >
      {/* Dar kutuda (telefon) yazı kutuya sığacak kadar küçülür, kâğıt yandan kesilmez: en geniş
          satır çift yükseklikli 48 kolondur (≈ 48 × 0,6 em = 28,8 em). Geniş kutuda boyut
          `text-xs`/`text-sm`de kalır; kayma yalnız çok dar kutularda son çare olarak kalır. */}
      <pre className="w-max font-mono text-[length:min(0.75rem,calc(100cqw/33.6))] leading-[1.45]">
        {lines.map((line, i) => {
          const text = linesToText([line], COLUMNS);
          const isText = line.kind === 'text';
          return (
            <span
              key={i}
              className={clsx(
                'block',
                isText && line.bold && 'font-bold',
                isText && line.height === 2 && 'text-[length:min(0.875rem,calc(100cqw/28.8))]',
                // Çift genişlik: tek aralıklı yazıda harf başına 1ch ek aralık = kâğıttaki 2 kolon.
                isText && line.width === 2 && 'tracking-[1ch]',
                isText && line.invert && 'bg-[#0A0A0A] text-[#F5F5F0]',
              )}
            >
              {text === '' ? ' ' : text}
            </span>
          );
        })}
      </pre>
    </div>
  );
}
