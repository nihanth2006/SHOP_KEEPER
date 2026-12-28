-- Removes the replacement functions. The added columns are kept so that no replacement history is lost.
drop function if exists public.new_approve_return_replacement(text, text);
drop function if exists public.new_update_return_replacement(text, text, text, text);
