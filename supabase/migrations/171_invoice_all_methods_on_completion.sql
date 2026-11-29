-- Cash, card, and bank-transfer invoices enqueue only when the job is already completed
-- and the collected payment clears the balance. Completion notify also sends for any settled method.

begin;

create or replace function public.enqueue_cash_paid_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.method is distinct from 'cash' then
    return new;
  end if;
  if coalesce(new.outstanding_after, 0) > 0.009 then
    return new;
  end if;
  if not exists (
    select 1
    from public.quotes q
    where q.id = new.quote_id
      and (
        q.completed_at is not null
        or lower(coalesce(q.status, '')) = 'completed'
        or lower(coalesce(q.operational_status, '')) = 'completed'
      )
  ) then
    return new;
  end if;
  insert into public.job_customer_notify_queue (quote_id, event_key, status_raw)
  values (new.quote_id, 'cash_paid_invoice', 'cash');
  return new;
end;
$$;

create or replace function public.enqueue_card_paid_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.method is distinct from 'card' then
    return new;
  end if;
  if coalesce(new.outstanding_after, 0) > 0.009 then
    return new;
  end if;
  if not exists (
    select 1
    from public.quotes q
    where q.id = new.quote_id
      and (
        q.completed_at is not null
        or lower(coalesce(q.status, '')) = 'completed'
        or lower(coalesce(q.operational_status, '')) = 'completed'
      )
  ) then
    return new;
  end if;
  insert into public.job_customer_notify_queue (quote_id, event_key, status_raw)
  values (new.quote_id, 'card_paid_invoice', 'card');
  return new;
end;
$$;

create or replace function public.enqueue_bank_paid_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.method is distinct from 'bank_transfer' then
    return new;
  end if;
  if coalesce(new.outstanding_after, 0) > 0.009 then
    return new;
  end if;
  if not exists (
    select 1
    from public.quotes q
    where q.id = new.quote_id
      and (
        q.completed_at is not null
        or lower(coalesce(q.status, '')) = 'completed'
        or lower(coalesce(q.operational_status, '')) = 'completed'
      )
  ) then
    return new;
  end if;
  -- Reuse cash_paid_invoice event: process-job-customer-notify runs completion invoice eligibility for all methods.
  insert into public.job_customer_notify_queue (quote_id, event_key, status_raw)
  values (new.quote_id, 'cash_paid_invoice', 'bank_transfer');
  return new;
end;
$$;

drop trigger if exists trg_enqueue_cash_paid_invoice on public.driver_collected_payments;
create trigger trg_enqueue_cash_paid_invoice
  after insert on public.driver_collected_payments
  for each row
  execute function public.enqueue_cash_paid_invoice();

drop trigger if exists trg_enqueue_card_paid_invoice on public.driver_collected_payments;
create trigger trg_enqueue_card_paid_invoice
  after insert on public.driver_collected_payments
  for each row
  execute function public.enqueue_card_paid_invoice();

drop trigger if exists trg_enqueue_bank_paid_invoice on public.driver_collected_payments;
create trigger trg_enqueue_bank_paid_invoice
  after insert on public.driver_collected_payments
  for each row
  execute function public.enqueue_bank_paid_invoice();

commit;
