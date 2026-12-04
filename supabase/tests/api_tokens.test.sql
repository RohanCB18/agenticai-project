-- Run with `npx supabase test db`. Owners see and revoke only their own API tokens, and a
-- Google sign-up keeps the person's name as the owner's.
begin;
select plan(8);

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-000000000000', '44444444-4444-4444-4444-444444444444',
        'authenticated', 'authenticated', 'google@munshi.test', '{"full_name":"Lakshmi Rao","provider":"google"}');

select is((select shop_name from public.merchants where owner_id = '44444444-4444-4444-4444-444444444444'), 'My Shop',
  'a Google sign-up starts as My Shop');
select is((select owner_name from public.merchants where owner_id = '44444444-4444-4444-4444-444444444444'), 'Lakshmi Rao',
  'and keeps the Google name as the owner''s');

-- The demo shop already has a token.
insert into public.api_tokens (merchant_id, name, hint)
select id, 'Demo sync', 'abc123' from public.merchants where owner_id = '11111111-1111-1111-1111-111111111111';

set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}';

select is((select count(*)::int from public.api_tokens), 0, 'cannot see another shop''s tokens');
select lives_ok(
  $$ insert into public.api_tokens (merchant_id, name, hint) values ((select id from public.merchants limit 1), 'My script', 'xyz789') $$,
  'can make a token for own shop');
select throws_ok(
  $$ insert into public.api_tokens (merchant_id, name, hint)
     values ((select id from public.merchants m where m.owner_id = '11111111-1111-1111-1111-111111111111'), 'Sneaky', 'zzzzzz') $$,
  '42501', null, 'cannot make a token for another shop');
select throws_ok(
  $$ update public.api_tokens set scopes = '{read}', last_used_at = now() $$,
  '42501', null, 'cannot change anything but revoked_at');
update public.api_tokens set revoked_at = now();
select is((select count(*)::int from public.api_tokens where revoked_at is not null), 1, 'can revoke own token');

set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select is((select count(*)::int from public.api_tokens where revoked_at is null), 1, 'the other shop''s token is untouched');

select * from finish();
rollback;
