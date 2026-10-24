-- Touch prepaid voucher inventory and guarded recharge lifecycle.
create table public.touch_vouchers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  voucher_code text not null check (voucher_code ~ '^[0-9]{14}$'),
  denomination_type numeric(8,2) not null check (denomination_type > 0),
  is_used boolean not null default false,
  used_at timestamptz,
  used_for_phone text,
  status text not null default 'available' check (status in ('available','processing','used')),
  reservation_id uuid,
  created_at timestamptz not null default now(),
  constraint touch_voucher_used_state check ((status = 'used') = is_used),
  constraint touch_voucher_used_details check ((status = 'used') = (used_at is not null and used_for_phone is not null)),
  unique(user_id, voucher_code)
);
create index touch_vouchers_inventory_idx on public.touch_vouchers(user_id, denomination_type, created_at) where status = 'available';
alter table public.touch_vouchers enable row level security;
create policy touch_vouchers_owner_all on public.touch_vouchers for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Atomic claim prevents two registers from selecting the same code.
create or replace function public.claim_touch_voucher(p_denomination numeric, p_phone text, p_reservation uuid)
returns public.touch_vouchers language plpgsql security invoker set search_path = public as $$
declare v public.touch_vouchers;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.touch_vouchers set status='processing', reservation_id=p_reservation, used_for_phone=p_phone
  where id = (select id from public.touch_vouchers where user_id=auth.uid() and denomination_type=p_denomination and status='available' order by created_at for update skip locked limit 1)
  returning * into v;
  return v;
end $$;

create or replace function public.finish_touch_voucher(p_id uuid, p_reservation uuid, p_outcome text)
returns boolean language plpgsql security invoker set search_path = public as $$
begin
  if p_outcome = 'success' then
    update public.touch_vouchers set status='used', is_used=true, used_at=now(), reservation_id=null
    where id=p_id and user_id=auth.uid() and status='processing' and reservation_id=p_reservation;
  elsif p_outcome = 'rejected' then
    update public.touch_vouchers set status='available', used_for_phone=null, reservation_id=null
    where id=p_id and user_id=auth.uid() and status='processing' and reservation_id=p_reservation;
  else
    return false; -- ambiguous provider response: keep reserved for manual reconciliation
  end if;
  return found;
end $$;
