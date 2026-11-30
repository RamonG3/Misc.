-- Player portraits (2026-11-30, ICONS_BRIEF.md): the outfits a player owns. Each is bought once ever, logged in
-- bank_log as ref 'look:<outfit>' (kind 'look' when bought from the bank, 100 GP; 'look-kept' when the player's own
-- progress already held it as their bank opened or was replaced). A reset keeps them. The `duel` function asks this
-- for the refs; web/packs.js knows the outfits.
create function public.bank_look_refs(p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(l.ref order by l.ref), '[]'::jsonb)
  from public.bank_log l
  where l.user_id = p_user and l.kind in ('look', 'look-kept') and l.ref like 'look:%'
$$;
revoke execute on function public.bank_look_refs(uuid) from public, anon, authenticated;
grant execute on function public.bank_look_refs(uuid) to service_role;
