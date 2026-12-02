-- Security, indexing, and data-integrity fixes.
-- Non-destructive throughout: only adds an index, replaces functions in place,
-- and tightens EXECUTE privileges.

-- ---------------------------------------------------------- messages index --
-- Accelerates the per-hour rate-limit queries in the send-message edge function.
create index if not exists messages_created_at_idx
  on public.messages (created_at desc);

-- ------------------------------------------------------ sync_profile_email --
-- Avoids writing to public.profiles on every auth.users update (such as
-- last_sign_in_at updates on login) when the email address did not change.
create or replace function public.sync_profile_email()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = coalesce(new.email, '')
    where id = new.id;
  end if;
  return new;
end;
$function$;

revoke execute on function public.sync_profile_email() from public, anon, authenticated;

-- ----------------------------------------------------- notification_digest --
-- Preserves all weekly/monthly ledger + Borrow & Lend digest sections while:
-- 1. Including goals whose start_date is null (open start window).
-- 2. Matching lib/use-goal-progress.ts category math (net when the tracked
--    category records profit/loss in the goal window; gross non-transfer
--    volume otherwise).
-- 3. Falling back cleanly for all six supported currencies if fx_rates is empty.
create or replace function public.notification_digest(kind text)
 returns table(user_id uuid, email text, display_name text, entry_count bigint, net numeric, income numeric, outgoings numeric, period_start date, period_end date, detail jsonb)
 language sql
 security definer
 set search_path to ''
as $function$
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
  goal_base as (
    select
      g.user_id,
      g.title,
      g.target_amount,
      g.currency,
      g.start_date,
      g.end_date,
      g.track_category,
      (
        g.track_category is null
        or exists (
          select 1
          from public.entries e2
          where e2.user_id = g.user_id
            and e2.category = g.track_category
            and (g.start_date is null or e2.occurred_at >= g.start_date)
            and (g.end_date is null or e2.occurred_at < (g.end_date + 1))
            and e2.type in ('profit', 'loss')
        )
      ) as tracks_net
    from public.goals g
    cross join bounds b
    where coalesce(g.start_date, b.starts) <= b.ends
      and coalesce(g.end_date, b.ends) >= b.starts
  ),
  goal_pct as (
    select
      g.user_id,
      g.title,
      coalesce(g.end_date - g.start_date, 365) as span_days,
      g.target_amount / nullif(
        coalesce(
          (select (rates ->> g.currency)::numeric from rate),
          case g.currency
            when 'USD' then 1
            when 'NPR' then 135
            when 'INR' then 85
            when 'EUR' then 0.92
            when 'GBP' then 0.79
            when 'AED' then 3.67
            else 1
          end
        ),
        0
      ) as target_usd,
      greatest(coalesce((
        select sum(
          case
            when g.tracks_net then
              case
                when e.type = 'profit' then e.amount
                when e.type in ('loss', 'fee', 'tax') then -e.amount
                else 0
              end
            else
              case
                when e.type = 'transfer' then 0
                else e.amount
              end
          end
        )
        from public.entries e
        where e.user_id = g.user_id
          and (g.start_date is null or e.occurred_at >= g.start_date)
          and (g.end_date is null or e.occurred_at < (g.end_date + 1))
          and (g.track_category is null or e.category = g.track_category)
      ), 0), 0) as achieved_usd,
      greatest(coalesce((
        select sum(
          case
            when g.tracks_net then
              case
                when e.type = 'profit' then e.amount
                when e.type in ('loss', 'fee', 'tax') then -e.amount
                else 0
              end
            else
              case
                when e.type = 'transfer' then 0
                else e.amount
              end
          end
        )
        from public.entries e
        where e.user_id = g.user_id
          and e.occurred_at >= greatest(b.starts, coalesce(g.start_date, b.starts))
          and e.occurred_at < (least(b.ends, coalesce(g.end_date, b.ends)) + 1)
          and (g.track_category is null or e.category = g.track_category)
      ), 0), 0) as month_usd
    from goal_base g
    cross join bounds b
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
      coalesce(
        (select (rates ->> l.currency)::numeric from rate),
        case l.currency
          when 'USD' then 1
          when 'NPR' then 135
          when 'INR' then 85
          when 'EUR' then 0.92
          when 'GBP' then 0.79
          when 'AED' then 3.67
          else 1
        end
      ) as fx_per_usd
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

-- Close RLS bypass: only service_role (and database owners) may invoke the
-- cross-user notification_digest security-definer RPC.
revoke execute on function public.notification_digest(text) from public, anon, authenticated;
grant execute on function public.notification_digest(text) to service_role;
