-- Borrow & Lend (personal loans, IOUs, verbatim agreements, repayments,
-- attachments, monthly digest inclusion, and specific-day email reminders).

-- ------------------------------------------------------------------- loans --
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  direction text not null check (direction in ('lent', 'borrowed')),
  counterparty_name text not null check (char_length(trim(counterparty_name)) > 0),
  counterparty_contact text,
  counterparty_relation text,
  term text not null default 'short-term' check (term in ('short-term', 'long-term')),
  purpose text,
  payment_method text,
  currency text not null default 'NPR'
    check (currency in ('USD','NPR','INR','EUR','GBP','AED')),
  principal numeric(18,2) not null check (principal > 0),
  interest_type text not null default 'none'
    check (interest_type in ('none', 'simple', 'compound', 'flat')),
  interest_rate numeric(8,4) not null default 0 check (interest_rate >= 0),
  interest_period text not null default 'annual'
    check (interest_period in ('monthly', 'annual')),
  flat_interest_amount numeric(18,2) not null default 0 check (flat_interest_amount >= 0),
  start_date date not null,
  due_date date,
  settled_at date,
  status text not null default 'active'
    check (status in ('active', 'partially_paid', 'settled', 'forgiven', 'defaulted')),
  agreement_text text,
  agreement_date date,
  witness_name text,
  collateral_note text,
  note text,
  reminder_enabled boolean not null default true,
  reminder_days_before integer not null default 3 check (reminder_days_before between 0 and 90),
  reminder_date date,
  monthly_reminder_day integer check (monthly_reminder_day is null or monthly_reminder_day between 1 and 28),
  include_in_monthly_digest boolean not null default true,
  last_reminded_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint loans_dates_ordered check (due_date is null or start_date <= due_date)
);

create index if not exists loans_user_status_idx
  on public.loans (user_id, status);
create index if not exists loans_user_due_date_idx
  on public.loans (user_id, due_date);
create index if not exists loans_reminder_active_idx
  on public.loans (status, reminder_enabled, due_date, reminder_date, monthly_reminder_day)
  where status in ('active', 'partially_paid') and reminder_enabled = true;

-- --------------------------------------------------------- loan repayments --
create table if not exists public.loan_repayments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  occurred_at timestamp not null,
  amount numeric(18,2) not null check (amount > 0),
  principal_part numeric(18,2) not null default 0 check (principal_part >= 0),
  interest_part numeric(18,2) not null default 0 check (interest_part >= 0),
  payment_method text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists loan_repayments_loan_id_idx
  on public.loan_repayments (loan_id);
create index if not exists loan_repayments_user_id_idx
  on public.loan_repayments (user_id);

-- -------------------------------------------------------- loan attachments --
create table if not exists public.loan_attachments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now()
);

create index if not exists loan_attachments_loan_id_idx
  on public.loan_attachments (loan_id);
create index if not exists loan_attachments_user_id_idx
  on public.loan_attachments (user_id);

-- --------------------------------------------------------------------- RLS --
alter table public.loans            enable row level security;
alter table public.loan_repayments  enable row level security;
alter table public.loan_attachments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'loans' and policyname = 'loans are self-service'
  ) then
    create policy "loans are self-service" on public.loans
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'loan_repayments' and policyname = 'loan repayments are self-service'
  ) then
    create policy "loan repayments are self-service" on public.loan_repayments
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check (
        (select auth.uid()) = user_id
        and exists (
          select 1 from public.loans l
          where l.id = loan_id and l.user_id = (select auth.uid())
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'loan_attachments' and policyname = 'loan attachments are self-service'
  ) then
    create policy "loan attachments are self-service" on public.loan_attachments
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check (
        (select auth.uid()) = user_id
        and exists (
          select 1 from public.loans l
          where l.id = loan_id and l.user_id = (select auth.uid())
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------- triggers --
do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'loans_touch_updated_at'
  ) then
    create trigger loans_touch_updated_at
      before update on public.loans
      for each row execute function public.touch_updated_at();
  end if;
end $$;

-- ----------------------------------------------------------------- storage --
insert into storage.buckets (id, name, public, file_size_limit)
values ('loan-attachments', 'loan-attachments', false, 10485760)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'own folder in loan-attachments'
  ) then
    create policy "own folder in loan-attachments" on storage.objects
      for all to authenticated
      using (bucket_id = 'loan-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
      with check (bucket_id = 'loan-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
end $$;

-- -------------------------------------------------------- settings default --
alter table public.settings
  alter column notifications set default '{
    "goalMilestones": {"inApp": true,  "email": false},
    "weeklySummary":  {"inApp": true,  "email": false},
    "monthlyReport":  {"inApp": true,  "email": true},
    "largeEntries":   {"inApp": true,  "email": false},
    "rateSync":       {"inApp": false, "email": false},
    "productNews":    {"inApp": false, "email": false},
    "loanReminders":  {"inApp": true,  "email": true}
  }'::jsonb;

update public.settings
set notifications = jsonb_set(
  notifications,
  '{loanReminders}',
  '{"inApp": true, "email": true}'::jsonb,
  true
)
where not (notifications ? 'loanReminders');

update public.settings
set notifications = jsonb_set(
  notifications,
  '{loanReminders,email}',
  'false'::jsonb,
  true
)
where user_id = 'd3300000-0000-4000-8000-000000000001';

-- --------------------------------------------------- monthly digest update --
CREATE OR REPLACE FUNCTION public.notification_digest(kind text)
 RETURNS TABLE(user_id uuid, email text, display_name text, entry_count bigint, net numeric, income numeric, outgoings numeric, period_start date, period_end date, detail jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with bounds as (
    select
      case kind
        when 'weekly'  then (current_date - interval '7 days')::date
        when 'monthly' then (date_trunc('month', current_date) - interval '1 month')::date
      end as starts,
      case kind
        when 'weekly'  then (current_date - interval '1 day')::date
        when 'monthly' then (date_trunc('month', current_date) - interval '1 day')::date
      end as ends
  ),
  pref_key as (
    select case kind
      when 'weekly'  then 'weeklySummary'
      when 'monthly' then 'monthlyReport'
    end as key
  ),
  wanted as (
    select s.user_id, p.email, p.name
    from public.settings s
    join public.profiles p on p.id = s.user_id
    cross join pref_key
    where coalesce(s.notifications -> pref_key.key ->> 'email', 'false') = 'true'
      and p.email <> ''
  ),
  rate as (select rates from public.fx_rates order by as_of desc limit 1),
  per as (
    select w.user_id, w.email, w.name, b.starts, b.ends, e.type, e.amount,
           e.category, e.p2p_direction
    from wanted w
    cross join bounds b
    join public.entries e
      on e.user_id = w.user_id
     and e.occurred_at >= b.starts
     and e.occurred_at < (b.ends + 1)
  ),
  totals as (
    select user_id,
      count(*) as entry_count,
      coalesce(sum(amount) filter (where type = 'profit'), 0) as income,
      coalesce(sum(amount) filter (where type in ('loss','fee','tax')), 0) as outgoings,
      count(*) filter (where type = 'profit')   as n_profit,
      count(*) filter (where type = 'loss')     as n_loss,
      count(*) filter (where type = 'fee')      as n_fee,
      count(*) filter (where type = 'tax')      as n_tax,
      count(*) filter (where type = 'transfer') as n_transfer,
      count(*) filter (where type = 'p2p')      as n_p2p,
      count(*) filter (where type = 'p2p' and p2p_direction = 'usd-to-cash') as n_cashout,
      coalesce(sum(amount) filter (where type = 'p2p' and p2p_direction = 'usd-to-cash'), 0) as cashed_out
    from per
    group by user_id
  ),
  top_income as (
    select distinct on (user_id) user_id, category, sum(amount) as amount
    from per where type = 'profit' and category is not null
    group by user_id, category
    order by user_id, sum(amount) desc
  ),
  top_loss as (
    select distinct on (user_id) user_id, category, sum(amount) as amount
    from per where type in ('loss','fee','tax') and category is not null
    group by user_id, category
    order by user_id, sum(amount) desc
  ),
  goal_pct as (
    select
      g.user_id, g.title,
      coalesce(g.end_date - g.start_date, 365) as span_days,
      g.target_amount / nullif(coalesce((select (rates ->> g.currency)::numeric from rate), 1), 0) as target_usd,
      greatest(coalesce((
        select sum(case
                 when g.track_category is not null then e.amount
                 when e.type = 'profit' then e.amount
                 when e.type in ('loss','fee','tax') then -e.amount
                 else 0 end)
        from public.entries e
        where e.user_id = g.user_id
          and (g.start_date is null or e.occurred_at >= g.start_date)
          and (g.end_date is null or e.occurred_at < (g.end_date + 1))
          and (g.track_category is null or e.category = g.track_category)
      ), 0), 0) as achieved_usd,
      greatest(coalesce((
        select sum(case
                 when g.track_category is not null then e.amount
                 when e.type = 'profit' then e.amount
                 when e.type in ('loss','fee','tax') then -e.amount
                 else 0 end)
        from public.entries e
        where e.user_id = g.user_id
          and e.occurred_at >= greatest(b.starts, coalesce(g.start_date, b.starts))
          and e.occurred_at < (least(b.ends, coalesce(g.end_date, b.ends)) + 1)
          and (g.track_category is null or e.category = g.track_category)
      ), 0), 0) as month_usd
    from public.goals g
    cross join bounds b
    where g.start_date <= b.ends and coalesce(g.end_date, b.ends) >= b.starts
  ),
  monthly_goal as (
    select distinct on (user_id) * from goal_pct
    where span_days <= 45 order by user_id, target_usd desc
  ),
  yearly_goal as (
    select distinct on (user_id) * from goal_pct
    where span_days > 45 order by user_id, target_usd desc
  ),
  open_loans as (
    select
      l.user_id,
      l.id,
      l.direction,
      l.counterparty_name,
      l.currency,
      l.principal,
      l.interest_type,
      l.interest_rate,
      l.interest_period,
      l.flat_interest_amount,
      l.start_date,
      l.due_date,
      l.term,
      l.purpose,
      coalesce((select sum(r.amount) from public.loan_repayments r where r.loan_id = l.id), 0) as paid_amount,
      case l.interest_type
        when 'none' then 0
        when 'flat' then l.flat_interest_amount
        when 'simple' then round(
          l.principal * (l.interest_rate / 100.0) * (
            greatest(current_date - l.start_date, 0)::numeric /
            case l.interest_period when 'monthly' then 30.0 else 365.0 end
          ), 2)
        when 'compound' then round(
          l.principal * (
            power(1 + (l.interest_rate / 100.0),
              greatest(current_date - l.start_date, 0)::numeric /
              case l.interest_period when 'monthly' then 30.0 else 365.0 end
            ) - 1
          ), 2)
        else 0
      end as accrued_interest,
      coalesce((select (rates ->> l.currency)::numeric from rate), case l.currency when 'USD' then 1 else 135 end) as fx_per_usd
    from public.loans l
    where l.status in ('active', 'partially_paid')
      and l.include_in_monthly_digest = true
  ),
  loan_enriched as (
    select
      ol.*,
      greatest(round(ol.principal + ol.accrued_interest - ol.paid_amount, 2), 0) as remaining_native,
      round(greatest(ol.principal + ol.accrued_interest - ol.paid_amount, 0) / nullif(ol.fx_per_usd, 0), 2) as remaining_usd,
      (ol.due_date is not null and ol.due_date < current_date) as is_overdue
    from open_loans ol
  ),
  loan_summary as (
    select
      le.user_id,
      count(*) as active_count,
      count(*) filter (where le.is_overdue) as overdue_count,
      coalesce(sum(le.remaining_usd) filter (where le.direction = 'lent'), 0) as lent_usd,
      coalesce(sum(le.remaining_usd) filter (where le.direction = 'borrowed'), 0) as borrowed_usd,
      (
        select jsonb_agg(item)
        from (
          select jsonb_build_object(
            'counterparty', sub.counterparty_name,
            'direction', sub.direction,
            'currency', sub.currency,
            'remaining', sub.remaining_native,
            'dueDate', sub.due_date,
            'overdue', sub.is_overdue,
            'purpose', sub.purpose
          ) as item
          from loan_enriched sub
          where sub.user_id = le.user_id
          order by sub.is_overdue desc, sub.due_date asc nulls last, sub.remaining_usd desc
          limit 5
        ) ranked
      ) as items
    from loan_enriched le
    group by le.user_id
  )
  select
    w.user_id,
    w.email,
    w.name,
    coalesce(t.entry_count, 0) as entry_count,
    coalesce(t.income, 0) - coalesce(t.outgoings, 0) as net,
    coalesce(t.income, 0) as income,
    coalesce(t.outgoings, 0) as outgoings,
    b.starts,
    b.ends,
    jsonb_strip_nulls(jsonb_build_object(
      'counts', case when coalesce(t.entry_count, 0) > 0 then jsonb_build_object(
        'profit', t.n_profit, 'loss', t.n_loss, 'fee', t.n_fee,
        'tax', t.n_tax, 'transfer', t.n_transfer, 'p2p', t.n_p2p,
        'cashout', t.n_cashout
      ) end,
      'cashedOut', case when coalesce(t.cashed_out, 0) > 0 then t.cashed_out end,
      'topIncome', case when ti.category is not null then jsonb_build_object(
        'category', ti.category,
        'amount', round(ti.amount, 2),
        'shareOfIncome', case when coalesce(t.income, 0) > 0
          then round(100 * ti.amount / t.income, 1) else 0 end
      ) end,
      'topLoss', case when tl.category is not null then jsonb_build_object(
        'category', tl.category,
        'amount', round(tl.amount, 2),
        'shareOfOutgoings', case when coalesce(t.outgoings, 0) > 0
          then round(100 * tl.amount / t.outgoings, 1) else 0 end
      ) end,
      'monthlyGoal', case when mg.title is not null and mg.target_usd > 0 then jsonb_build_object(
        'title', mg.title,
        'targetUsd', round(mg.target_usd, 2),
        'achievedUsd', round(mg.achieved_usd, 2),
        'monthUsd', round(mg.month_usd, 2),
        'percent', round(100 * mg.achieved_usd / mg.target_usd, 1),
        'monthPercent', round(100 * mg.month_usd / mg.target_usd, 1)
      ) end,
      'yearlyGoal', case when yg.title is not null and yg.target_usd > 0 then jsonb_build_object(
        'title', yg.title,
        'targetUsd', round(yg.target_usd, 2),
        'achievedUsd', round(yg.achieved_usd, 2),
        'monthUsd', round(yg.month_usd, 2),
        'percent', round(100 * yg.achieved_usd / yg.target_usd, 1),
        'monthPercent', round(100 * yg.month_usd / yg.target_usd, 1)
      ) end,
      'loans', case when kind = 'monthly' and coalesce(ls.active_count, 0) > 0 then jsonb_build_object(
        'activeCount', ls.active_count,
        'overdueCount', ls.overdue_count,
        'lentUsd', round(ls.lent_usd, 2),
        'borrowedUsd', round(ls.borrowed_usd, 2),
        'items', coalesce(ls.items, '[]'::jsonb)
      ) end
    )) as detail
  from wanted w
  cross join bounds b
  left join totals t on t.user_id = w.user_id
  left join top_income ti on ti.user_id = w.user_id
  left join top_loss tl on tl.user_id = w.user_id
  left join monthly_goal mg on mg.user_id = w.user_id
  left join yearly_goal yg on yg.user_id = w.user_id
  left join loan_summary ls on ls.user_id = w.user_id
  where coalesce(t.entry_count, 0) > 0
     or (kind = 'monthly' and coalesce(ls.active_count, 0) > 0);
$function$;

-- ------------------------------------------- daily / specific-day reminders --
CREATE OR REPLACE FUNCTION public.loan_reminder_digest()
 RETURNS TABLE(user_id uuid, email text, display_name text, loan_ids uuid[], items jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with eligible_users as (
    select s.user_id, p.email, p.name
    from public.settings s
    join public.profiles p on p.id = s.user_id
    where coalesce(s.notifications -> 'loanReminders' ->> 'email', 'true') = 'true'
      and p.email <> ''
      and s.user_id <> 'd3300000-0000-4000-8000-000000000001'
  ),
  matched as (
    select
      u.user_id,
      u.email,
      u.name,
      l.id as loan_id,
      l.direction,
      l.counterparty_name,
      l.counterparty_contact,
      l.term,
      l.purpose,
      l.currency,
      l.principal,
      l.interest_type,
      l.interest_rate,
      l.interest_period,
      l.flat_interest_amount,
      l.start_date,
      l.due_date,
      l.reminder_date,
      l.monthly_reminder_day,
      left(coalesce(l.agreement_text, ''), 220) as agreement_excerpt,
      coalesce((select sum(r.amount) from public.loan_repayments r where r.loan_id = l.id), 0) as paid_amount,
      case l.interest_type
        when 'none' then 0
        when 'flat' then l.flat_interest_amount
        when 'simple' then round(
          l.principal * (l.interest_rate / 100.0) * (
            greatest(current_date - l.start_date, 0)::numeric /
            case l.interest_period when 'monthly' then 30.0 else 365.0 end
          ), 2)
        when 'compound' then round(
          l.principal * (
            power(1 + (l.interest_rate / 100.0),
              greatest(current_date - l.start_date, 0)::numeric /
              case l.interest_period when 'monthly' then 30.0 else 365.0 end
            ) - 1
          ), 2)
        else 0
      end as accrued_interest,
      case
        when l.due_date is not null and current_date > l.due_date then 'overdue'
        when l.due_date = current_date then 'due_today'
        when l.reminder_date = current_date then 'scheduled_date'
        when l.monthly_reminder_day = extract(day from current_date)::int then 'monthly_day'
        else 'due_soon'
      end as reason
    from eligible_users u
    join public.loans l on l.user_id = u.user_id
    where l.status in ('active', 'partially_paid')
      and l.reminder_enabled = true
      and (l.last_reminded_on is null or l.last_reminded_on < current_date)
      and (
        l.reminder_date = current_date
        or l.monthly_reminder_day = extract(day from current_date)::int
        or l.due_date = current_date
        or (
          l.due_date is not null
          and l.reminder_days_before > 0
          and (l.due_date - current_date) = l.reminder_days_before
        )
        or (
          l.due_date is not null
          and current_date > l.due_date
          and ((current_date - l.due_date) = 1 or mod(current_date - l.due_date, 7) = 0)
        )
      )
  )
  select
    m.user_id,
    m.email,
    m.name as display_name,
    array_agg(m.loan_id order by m.due_date asc nulls last) as loan_ids,
    jsonb_agg(
      jsonb_build_object(
        'id', m.loan_id,
        'direction', m.direction,
        'counterparty', m.counterparty_name,
        'contact', m.counterparty_contact,
        'term', m.term,
        'purpose', m.purpose,
        'currency', m.currency,
        'principal', m.principal,
        'accruedInterest', m.accrued_interest,
        'paidAmount', m.paid_amount,
        'remaining', greatest(round(m.principal + m.accrued_interest - m.paid_amount, 2), 0),
        'interestType', m.interest_type,
        'interestRate', m.interest_rate,
        'interestPeriod', m.interest_period,
        'startDate', m.start_date,
        'dueDate', m.due_date,
        'reason', m.reason,
        'agreementExcerpt', nullif(m.agreement_excerpt, '')
      )
      order by
        case m.reason
          when 'overdue' then 1
          when 'due_today' then 2
          when 'scheduled_date' then 3
          when 'due_soon' then 4
          else 5
        end,
        m.due_date asc nulls last
    ) as items
  from matched m
  group by m.user_id, m.email, m.name;
$function$;

CREATE OR REPLACE FUNCTION public.mark_loans_reminded(target_ids uuid[])
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.loans
  set last_reminded_on = current_date
  where id = any(target_ids);
$function$;

revoke execute on function public.loan_reminder_digest() from public, anon, authenticated;
revoke execute on function public.mark_loans_reminded(uuid[]) from public, anon, authenticated;

-- ---------------------------------------------------------------- pg_cron --
do $$
begin
  if not exists (
    select 1 from cron.job where jobname = 'artha-loan-reminders'
  ) then
    perform cron.schedule(
      'artha-loan-reminders',
      '10 2 * * *',
      'select public.dispatch_notification_emails(''loans'')'
    );
  end if;
end $$;
