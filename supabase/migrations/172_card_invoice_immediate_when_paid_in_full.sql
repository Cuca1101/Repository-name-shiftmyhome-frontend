-- Card paid in full → enqueue invoice immediately (no completion wait).
-- Cash and bank transfer still wait until the job is completed.

begin;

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
  -- Mixed card + cash: cash rows mean the completion / cash rule owns the invoice.
  if exists (
    select 1
    from public.driver_collected_payments p
    where p.quote_id = new.quote_id
      and p.method = 'cash'
  ) then
    return new;
  end if;
  insert into public.job_customer_notify_queue (quote_id, event_key, status_raw)
  values (new.quote_id, 'card_paid_invoice', 'card');
  return new;
end;
$$;

drop trigger if exists trg_enqueue_card_paid_invoice on public.driver_collected_payments;
create trigger trg_enqueue_card_paid_invoice
  after insert on public.driver_collected_payments
  for each row
  execute function public.enqueue_card_paid_invoice();

commit;
