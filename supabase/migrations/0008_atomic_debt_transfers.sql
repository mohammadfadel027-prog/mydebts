-- Write both sides of a Telegram customer balance transfer in one database
-- transaction, so the ledger cannot be left with only one side recorded.
create or replace function public.transfer_debt_between_contacts(
  p_user_id uuid,
  p_add_contact_id uuid,
  p_subtract_contact_id uuid,
  p_amount numeric,
  p_currency public.currency_code,
  p_add_description text,
  p_subtract_description text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_add_contact_id = p_subtract_contact_id then
    raise exception 'Transfer requires two different customers';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Transfer amount must be positive';
  end if;
  if p_currency = 'LBP' and p_amount <> trunc(p_amount) then
    raise exception 'LBP transfers must use whole lira';
  end if;
  if not exists (
    select 1 from public.contacts c
    where c.id = p_add_contact_id and c.user_id = p_user_id
  ) or not exists (
    select 1 from public.contacts c
    where c.id = p_subtract_contact_id and c.user_id = p_user_id
  ) then
    raise exception 'Both customers must belong to the ledger owner';
  end if;

  insert into public.debt_transactions (user_id, contact_id, direction, amount, currency, description, status)
  values
    (p_user_id, p_add_contact_id, 'receivable'::public.debt_direction, p_amount, p_currency, p_add_description, 'pending'::public.debt_status),
    (p_user_id, p_subtract_contact_id, 'payable'::public.debt_direction, p_amount, p_currency, p_subtract_description, 'pending'::public.debt_status);
end;
$$;

revoke all on function public.transfer_debt_between_contacts(uuid, uuid, uuid, numeric, public.currency_code, text, text) from public, anon, authenticated;
grant execute on function public.transfer_debt_between_contacts(uuid, uuid, uuid, numeric, public.currency_code, text, text) to service_role;
