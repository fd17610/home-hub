-- Alerte du frigo : chaque foyer choisit l'heure et l'avance. Par défaut, la veille à 18 h.
alter table public.households
  add column alert_hour int default 18 check (alert_hour between 0 and 23), -- null = pas d'alerte
  add column alert_days int not null default 1 check (alert_days between 0 and 14),
  add column time_zone text not null default 'Europe/Paris' check (length(time_zone) <= 64);
grant update (alert_hour, alert_days, time_zone) on public.households to authenticated;
-- Le fuseau est déjà connu pour les foyers qui ont créé un widget.
update public.households h set time_zone = t.time_zone from public.widget_tokens t where t.household_id = h.id;

select cron.unschedule('produits-a-finir');
drop function public.notify_expiring(date);

-- Appelée chaque heure : une seule notification par foyer, à l'heure choisie, pour ce qui se périme le jour visé.
create function public.notify_expiring(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = '' as $$
declare h public.households; here timestamp; nb int; names text; n int := 0;
begin
  for h in select * from public.households where alert_hour is not null loop
    begin
      here := p_now at time zone h.time_zone;
    exception when invalid_parameter_value then
      here := p_now at time zone 'Europe/Paris'; -- un fuseau inconnu ne bloque pas les autres foyers
    end;
    continue when extract(hour from here) <> h.alert_hour;
    select count(*), string_agg(s.name, ', ' order by s.name) into nb, names from public.stock_items s
      where s.household_id = h.id and s.expires = here::date + h.alert_days and s.place <> 'congelateur';
    continue when nb = 0;
    perform public.send_push(jsonb_build_object('household', h.id, 'tag', 'frigo',
      'title', case when nb = 1 then 'Un produit à finir ' else nb || ' produits à finir ' end
        || case h.alert_days when 0 then 'aujourd''hui' when 1 then 'demain' else 'dans ' || h.alert_days || ' jours' end,
      'body', left(names, 300)));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.notify_expiring(timestamptz) from public, anon, authenticated;

select cron.schedule('produits-a-finir', '0 * * * *', 'select public.notify_expiring()');
