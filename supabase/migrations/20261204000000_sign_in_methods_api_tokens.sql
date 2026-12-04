-- Sign in with Google, GitHub or an emailed code, and API tokens for scripts and other apps.

-- ---------------------------------------------------------------- new accounts
-- Google and GitHub send the person's name, not a shop name: keep the name as the owner's, and
-- leave the shop as "My Shop" until the welcome page asks for it.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.merchants (owner_id, shop_name, owner_name, preferred_language)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'shop_name', ''), 'My Shop'),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'owner_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', '')
    ),
    coalesce((new.raw_user_meta_data ->> 'preferred_language')::public.language_code, 'hi')
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------- api tokens
-- A token is a JWT the app signs with its own secret (API_TOKEN_SECRET); this table holds only
-- what the owner sees about it, never the token. The JWT's jti is this row's id, so revoking the
-- row stops the token at once even before it expires.
create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- The last characters of the token, so the owner can tell tokens apart.
  hint text not null check (char_length(hint) between 4 and 12),
  scopes text[] not null default '{read}' check (scopes <@ array['read']::text[] and cardinality(scopes) > 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_tokens_merchant_idx on public.api_tokens (merchant_id, created_at desc);

alter table public.api_tokens enable row level security;
create policy "owner reads own api tokens" on public.api_tokens
  for select to authenticated using (public.owns_merchant(merchant_id));
create policy "owner creates api tokens" on public.api_tokens
  for insert to authenticated with check (public.owns_merchant(merchant_id) and revoked_at is null and last_used_at is null);
-- Revoking is the only change an owner makes; last_used_at is written by the server.
create policy "owner revokes api tokens" on public.api_tokens
  for update to authenticated using (public.owns_merchant(merchant_id)) with check (public.owns_merchant(merchant_id));
revoke update on public.api_tokens from authenticated;
grant update (revoked_at) on public.api_tokens to authenticated;
