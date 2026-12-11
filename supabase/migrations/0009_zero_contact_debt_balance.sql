-- Add ledger adjustments that bring a customer's USD and LBP balances to zero.
-- The original transactions remain available in the statement history.
create or replace function public.zero_contact_debt_balance(
  p_user_id uuid,
  p_contact_id uuid
)
returns table (usd_before numeric, lbp_before numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usd numeric;
  v_lbp numeric;
begin
  if not exists (
    select 1 from public.contacts c
    where c.id = p_contact_id and c.user_id = p_user_id
  ) then
    raise exception 'Customer does not belong to the ledger owner';
  end if;

  select
    coalesce(sum(case when t.currency = 'USD'
      then case t.direction when 'receivable' then t.amount else -t.amount end end), 0),
    coalesce(sum(case when t.currency = 'LBP'
      then case t.direction when 'receivable' then t.amount else -t.amount end end), 0)
  into v_usd, v_lbp
  from public.debt_transactions t
  where t.user_id = p_user_id
    and t.contact_id = p_contact_id
    and t.status = 'pending';

  if v_usd <> 0 then
    insert into public.debt_transactions (user_id, contact_id, direction, amount, currency, description, status)
    values (
      p_user_id, p_contact_id,
      case when v_usd > 0 then 'payable'::public.debt_direction else 'receivable'::public.debt_direction end,
      abs(v_usd), 'USD'::public.currency_code, 'Balance set to zero via Telegram bot', 'pending'::public.debt_status
    );
  end if;

  if v_lbp <> 0 then
    insert into public.debt_transactions (user_id, contact_id, direction, amount, currency, description, status)
    values (
      p_user_id, p_contact_id,
      case when v_lbp > 0 then 'payable'::public.debt_direction else 'receivable'::public.debt_direction end,
      abs(v_lbp), 'LBP'::public.currency_code, 'Balance set to zero via Telegram bot', 'pending'::public.debt_status
    );
  end if;

  return query select v_usd, v_lbp;
end;
$$;

revoke all on function public.zero_contact_debt_balance(uuid, uuid) from public, anon, authenticated;
grant execute on function public.zero_contact_debt_balance(uuid, uuid) to service_role;
