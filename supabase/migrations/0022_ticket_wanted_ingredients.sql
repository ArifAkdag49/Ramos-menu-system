-- 0022 — Fişte istenmeyen değil İSTENEN malzemeler (işletme talebi, 18.12.2026).
--
-- Fiş "ohne Tomaten, Hirtensalat, Zwiebeln, Rotkohl" gibi uzun satırlar basıyordu; işletme yalnız istenen
-- malzemelerin yazılmasını istedi ("nur Salat"). Fiş yüküne her kalem için `with` eklenir: ürünün etkin
-- malzemelerinden (garson ekranında görünenler, pi.sort sırasıyla) çıkarılanlar düşülür. `without` aynen
-- kalır: kodlayıcı (packages/shared/src/ticket.ts) bir şey çıkarılmadıysa satır basmaz, çıkarıldıysa `with`
-- listesini ("nur …") ya da hepsi çıkarıldıysa "ohne alles" basar. `with` alanını tanımayan eski kodlayıcı
-- (güncellenmemiş Edge Function / yazdırma ajanı) eski "ohne …" satırını basmaya devam eder.
--
-- Yalnız iç fonksiyonlar değişir (0009 sürümleri + `with`); dosya sonunda iç şema yine kapatılır.

-- Ürünün istenen malzemeleri: etkin malzemeler eksi siparişte çıkarılanlar (kimliğe göre).
create function internal.wanted_ingredients_for_ticket(p_product_id uuid, p_removed jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(g.name_de order by pi.sort), '[]'::jsonb)
  from public.product_ingredients pi
  join public.ingredients g on g.id = pi.ingredient_id
  where pi.product_id = p_product_id
    and g.is_active
    and not exists (select 1 from jsonb_array_elements(coalesce(p_removed, '[]'::jsonb)) r
                    where r->>'id' = g.id::text);
$$;

create or replace function internal.build_order_payload(p_order_id uuid, p_kind text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'kind',      p_kind,
    'header',    s.ticket_header,
    'footer',    s.ticket_footer,
    'table',     t.name,
    'orderNo',   o.order_no,
    'round',     o.round_no,
    'createdAt', o.created_at,
    'waiter',    w.display_name,
    'note',      o.note,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'qty',        i.quantity,
               'code',       i.product_code,
               'name',       i.product_name,
               'isBeverage', i.is_beverage,
               'variant',    i.variant_name_de,
               'without',    (select coalesce(jsonb_agg(r->>'name_de'), '[]'::jsonb)
                              from jsonb_array_elements(i.removed_ingredients) r),
               'with',       internal.wanted_ingredients_for_ticket(i.product_id, i.removed_ingredients),
               'groups',     internal.option_groups_for_ticket(i.selected_options)
                               || internal.extra_charges_for_ticket(i.extra_charges),
               'note',       i.note,
               'priceCents', i.unit_price_cents * i.quantity)
             order by i.is_beverage, i.category_sort, i.sort)
      from public.order_items i
      where i.order_id = o.id and i.status = 'active'), '[]'::jsonb))
  from public.orders o
  join public.table_sessions ts on ts.id = o.session_id
  join public.dining_tables t   on t.id = ts.table_id
  join public.profiles w        on w.id = o.waiter_id
  cross join public.settings s
  where o.id = p_order_id;
$$;

-- STORNO yükü (0009 sürümü + `with`; iptal fişinde fiyat basılmaz).
create or replace function internal.build_storno_payload(p_order_id uuid, p_item_ids uuid[], p_reason text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'kind', 'storno', 'header', s.ticket_header, 'footer', s.ticket_footer,
    'table', t.name, 'orderNo', o.order_no, 'refOrderNo', o.order_no, 'round', o.round_no,
    'createdAt', now(), 'reason', p_reason, 'note', null,
    'waiter', (select p.display_name from public.profiles p where p.id = auth.uid()),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'qty', i.quantity, 'code', i.product_code, 'name', i.product_name,
               'isBeverage', i.is_beverage, 'variant', i.variant_name_de,
               'without', (select coalesce(jsonb_agg(r->>'name_de'), '[]'::jsonb)
                           from jsonb_array_elements(i.removed_ingredients) r),
               'with', internal.wanted_ingredients_for_ticket(i.product_id, i.removed_ingredients),
               'groups', internal.option_groups_for_ticket(i.selected_options)
                           || internal.extra_charges_for_ticket(i.extra_charges),
               'note', i.note)
             order by i.is_beverage, i.category_sort, i.sort)
      from public.order_items i where i.id = any (p_item_ids)), '[]'::jsonb))
  from public.orders o
  join public.table_sessions ts on ts.id = o.session_id
  join public.dining_tables t on t.id = ts.table_id
  cross join public.settings s
  where o.id = p_order_id;
$$;

revoke all on all functions in schema internal from public, anon, authenticated;
