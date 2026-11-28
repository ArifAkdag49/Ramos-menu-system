-- 0021 — Yazıcı istasyonunu KODLA eşleştirme (işletme talebi, 28.11.2026).
--
-- Bugüne kadar bir tableti/telefonu yazıcı istasyonu yapmanın tek yolu mutfak hesabıyla giriş yapıp Mutfak
-- ekranındaki anahtarı açmaktı (`register_station_device`, 0015). Artık ikinci bir yol var: admin panelden
-- (ya da destek tarafından SQL ile) tek kullanımlık bir kod üretilir; cihazda GİRİŞ YAPILMADAN `/istasyon`
-- sayfasına kod yazılır. Sayfa `station_pair` ile cihaz anahtarını alır ve yerel hizmeti başlatır. Sonrası
-- 0015 ile birebir aynıdır: aynı `station_devices` satırı, aynı `station-feed` sözleşmesi, aynı kuyruk
-- kuralları. Uygulamada (APK) değişiklik gerekmez.
--
-- Kod: 8 karakter, `ABCD-EF23` biçiminde gösterilir; karışan karakterler (I, O, 0, 1) yoktur
-- (32^8 ≈ 1,1 × 10^12 olasılık). 24 saat geçerlidir, bir kez kullanılır. Düz hâli ASLA saklanmaz: yalnız
-- sha256 özeti. Girişte büyük/küçük harf, tire ve boşluk önemsizdir.
--
-- `station_pair` girişsizdir (anon'a açılır; dosya sonunda, toplu revoke'tan SONRA). Kaba kuvvete karşı:
-- son 15 dakikada 20 hatalı deneme olduysa yeni deneme kabul edilmez ('rate_limited'). Hatalı denemenin
-- kaydı kalabilsin diye fonksiyon HATA FIRLATMAZ, sonucu `result` alanında döndürür (istisna işlemi geri
-- alır, kayıt da silinirdi).
--
-- KURAL (0010/0011/0012/0013/0015/0016/0020 notları): dosya sonundaki toplu revoke/grant bloğundan SONRA
-- önceki daraltmalar ve anon izinleri tekrarlanır; bu dosyanın eklediği `station_pair` anon izni de
-- sonraki migration'larda tekrarlanmalıdır.

-- ---------- tablolar ----------
create table public.station_pair_codes (
  id         uuid primary key default gen_random_uuid(),
  code_hash  text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  device_id  uuid references public.station_devices (id) on delete set null
);
create index station_pair_codes_created_by_idx on public.station_pair_codes (created_by);  -- FK indeksi
create index station_pair_codes_device_id_idx on public.station_pair_codes (device_id);    -- FK indeksi
alter table public.station_pair_codes enable row level security;

-- Hatalı kod denemeleri (yalnız zaman): 15 dakikalık pencerede sayılır, 1 günden eskisi silinir.
create table public.station_pair_failures (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);
create index station_pair_failures_at_idx on public.station_pair_failures (at);
alter table public.station_pair_failures enable row level security;

-- İki tabloya da istemci doğrudan erişemez; yazım ve okuma yalnız aşağıdaki fonksiyonlarla.
revoke all on public.station_pair_codes, public.station_pair_failures from anon, authenticated;

-- ---------- yardımcılar ----------
create function internal.station_pair_sha(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex');
$$;

-- Girilen kodu karşılaştırılabilir hâle getirir: büyük harf, yalnız harf ve rakam ("abcd-ef23" → "ABCDEF23").
create function internal.station_pair_normalize(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g');
$$;

-- Yeni kod üretir ve özetini kaydeder. Dönüş: {id, code: 'ABCD-EF23', expires_at, expires: 'GG.AA.YYYY SS:DD' (Berlin)}.
-- Admin RPC'si (`station_pair_code`) bunu çağırır; destek de SQL ile doğrudan çağırabilir:
--   select internal.station_pair_new_code(null);
create function internal.station_pair_new_code(p_created_by uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 karakter: bayt & 31 yansız seçer
  v_bytes bytea; v_code text; v_id uuid;
  v_exp timestamptz := now() + interval '24 hours';
begin
  -- Kullanılmış ya da süresi dolmuş eski kodlar birikmesin (kayıt olarak 30 gün yeter).
  delete from public.station_pair_codes c where c.expires_at < now() - interval '30 days';
  loop
    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(c_alphabet, (get_byte(v_bytes, i) & 31) + 1, 1);
    end loop;
    begin
      insert into public.station_pair_codes (code_hash, created_by, expires_at)
      values (internal.station_pair_sha(v_code), p_created_by, v_exp)
      returning id into v_id;
      exit;
    exception when unique_violation then
      null;  -- aynı kod (pratikte olmaz): yenisini üret
    end;
  end loop;
  return jsonb_build_object(
    'id', v_id,
    'code', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4),
    'expires_at', v_exp,
    'expires', to_char(v_exp at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI'));
end $$;

-- ---------- admin RPC'si ----------
-- Dönüş: {code, expires_at, expires}. Düz kod yalnız burada, bir kez döner.
create function public.station_pair_code() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me public.profiles; v jsonb;
begin
  v_me := internal.require_role('admin');
  v := internal.station_pair_new_code(v_me.id);
  perform internal.audit('station_pair_code_create', 'station_pair_code', v ->> 'id',
                         jsonb_build_object('expires', v ->> 'expires'));
  return v - 'id';
end $$;

-- ---------- girişsiz eşleştirme ----------
-- Dönüş: {result: 'ok', id, token} | {result: 'bad_code'} | {result: 'rate_limited'}. Hata fırlatmaz (dosya başı).
-- Başarıda `register_station_device` ile aynı kayıt oluşur; düz anahtar yalnız burada, bir kez döner ve cihazın
-- yerel deposunda saklanır. Ad geçersizse (boş / 60 karakterden uzun) 'Android' yazılır: kod boşa gitmesin.
create function public.station_pair(p_code text, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := internal.station_pair_normalize(p_code);
  v_name text := btrim(coalesce(p_name, ''));
  v_row public.station_pair_codes;
  v_fails int; v_token text; v_id uuid;
begin
  delete from public.station_pair_failures f where f.at < now() - interval '1 day';
  select count(*) into v_fails from public.station_pair_failures f where f.at > now() - interval '15 minutes';
  if v_fails >= 20 then
    return jsonb_build_object('result', 'rate_limited');
  end if;

  if length(v_code) = 8 then
    select * into v_row from public.station_pair_codes c
     where c.code_hash = internal.station_pair_sha(v_code) and c.used_at is null and c.expires_at > now()
     for update;
  end if;
  if v_row.id is null then
    insert into public.station_pair_failures default values;
    return jsonb_build_object('result', 'bad_code');
  end if;

  if length(v_name) not between 1 and 60 then v_name := 'Android'; end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.station_devices (name, token_hash, created_by)
  values (v_name, internal.station_pair_sha(v_token), v_row.created_by)
  returning id into v_id;
  update public.station_pair_codes c set used_at = now(), device_id = v_id where c.id = v_row.id;
  perform internal.audit('station_device_pair', 'station_device', v_id::text, jsonb_build_object('name', v_name));
  return jsonb_build_object('result', 'ok', 'id', v_id, 'token', v_token);
end $$;

-- ---------- toplu fonksiyon yetkileri (önceki migration'lardaki kalıp) ----------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
revoke all on all functions in schema internal from public, anon, authenticated;

-- 0010: ready_push_targets yalnız service_role.
revoke execute on function public.ready_push_targets(uuid) from public, anon, authenticated;
grant execute on function public.ready_push_targets(uuid) to service_role;

-- 0012: SDP iç fonksiyonları yalnız service_role (Edge Function).
revoke execute on function public.sdp_claim_next(text) from public, anon, authenticated;
revoke execute on function public.sdp_complete(text, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.sdp_claim_next(text) to service_role;
grant execute on function public.sdp_complete(text, uuid, boolean, text) to service_role;

-- 0015: station-feed iç fonksiyonları yalnız service_role (Edge Function).
revoke execute on function public.station_feed_claim(text) from public, anon, authenticated;
revoke execute on function public.station_feed_complete(text, uuid, boolean, text) from public, anon, authenticated;
revoke execute on function public.station_feed_heartbeat(text, text, boolean, jsonb, text) from public, anon, authenticated;
grant execute on function public.station_feed_claim(text) to service_role;
grant execute on function public.station_feed_complete(text, uuid, boolean, text) to service_role;
grant execute on function public.station_feed_heartbeat(text, text, boolean, jsonb, text) to service_role;

-- 0016: menu-sync iç fonksiyonları yalnız service_role (Edge Function).
revoke execute on function public.menu_sync_pull(text, timestamptz, int) from public, anon, authenticated;
revoke execute on function public.menu_sync_push(text, jsonb) from public, anon, authenticated;
revoke execute on function public.menu_sync_touch(text, text) from public, anon, authenticated;
grant execute on function public.menu_sync_pull(text, timestamptz, int) to service_role;
grant execute on function public.menu_sync_push(text, jsonb) to service_role;
grant execute on function public.menu_sync_touch(text, text) to service_role;

-- 0011: müşteri QR menüsü anon'a açık — toplu revoke'tan SONRA.
grant execute on function public.public_menu() to anon, authenticated;
-- 0020: mesai okutma sayfası (girişsiz personel telefonu) anon'a açık.
grant execute on function public.timeclock_config(text) to anon, authenticated;
grant execute on function public.timeclock_pair(text) to anon, authenticated;
grant execute on function public.timeclock_scan(text, text, float8, float8, float8) to anon, authenticated;
-- 0021: istasyon kod eşleştirme sayfası (girişsiz tablet) anon'a açık.
grant execute on function public.station_pair(text, text) to anon, authenticated;
