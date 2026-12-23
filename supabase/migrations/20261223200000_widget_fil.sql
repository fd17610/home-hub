-- Le fil dans le widget : derniers échanges, et envoi d'un message.
create or replace function public.widget_form(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o record;
begin
  select * into o from public.widget_owner(p_token);
  return jsonb_build_object('me', o.member,
    'people', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by id <> o.member, created_at, id)
      from public.members where household_id = o.household and (left_month is null or left_month > o.day)),
    -- Libellés les plus fréquents des trois derniers mois.
    'labels', (select coalesce(jsonb_agg(s order by n desc, s), '[]') from (
      select (array_agg(trim(description) order by created_at desc))[1] s, count(*) n from public.expenses
        where household_id = o.household and date > o.day - 92 and length(trim(description)) between 1 and 18
        group by lower(trim(description)) order by n desc, 1 limit 4) x),
    -- Messages et dépenses mêlés, du plus ancien au plus récent.
    'feed', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'at', floor(extract(epoch from f.at) * 1000), 'by', f.by,
        'name', m.name, 'color', m.color, 'text', f.text, 'amount', f.amount) order by f.at, f.id), '[]') from (
      (select id, created_at at, author by, body text, null::numeric amount from public.messages
        where household_id = o.household order by created_at desc limit 30)
      union all
      (select id, created_at, paid_by, coalesce(nullif(description, ''), category), amount from public.expenses
        where household_id = o.household order by created_at desc limit 30)
      order by 2 desc, 1 limit 30) f left join public.members m on m.id = f.by));
end $$;

create function public.widget_send_message(p_token text, p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  select * into o from public.widget_owner(p_token);
  if length(trim(coalesce(p_body, ''))) not between 1 and 1000 then raise exception 'Message vide ou trop long' using errcode = 'P0001'; end if;
  perform set_config('homehub.actor', o.account::text, true);
  insert into public.messages (id, household_id, author, body) values (p_id, o.household, o.member, trim(p_body))
    on conflict (id) do nothing;
end $$;

create or replace function public.notify_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.send_push(jsonb_build_object('household', new.household_id,
    'except', coalesce(auth.uid(), nullif(current_setting('homehub.actor', true), '')::uuid), 'tag', new.id,
    'title', (select name from public.members where id = new.author), 'body', left(new.body, 300)));
  return null;
end $$;

revoke execute on function public.widget_send_message(text, uuid, text) from public;
grant execute on function public.widget_send_message(text, uuid, text) to anon, authenticated;
