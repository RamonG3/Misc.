-- Colour themes (2026-11-30, THEMES_BRIEF.md): bought once ever like the portraits' outfits, logged in bank_log as
-- ref 'theme:<id>' (kind 'theme' when bought from the bank, 100 GP; 'theme-kept' when the player's own progress already
-- held it as their bank opened or was replaced). A reset keeps them. Rather than one function per kind of thing a
-- player can own, this one lists the refs of any kind: bank_kind_refs(user, 'theme') -> ["theme:zaros", ...]. The `duel`
-- function asks it; web/packs.js knows the themes.
create function public.bank_kind_refs(p_user uuid, p_kind text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(l.ref order by l.ref), '[]'::jsonb)
  from public.bank_log l
  where l.user_id = p_user and l.kind in (p_kind, p_kind || '-kept') and l.ref like p_kind || ':%'
$$;
revoke execute on function public.bank_kind_refs(uuid, text) from public, anon, authenticated;
grant execute on function public.bank_kind_refs(uuid, text) to service_role;
