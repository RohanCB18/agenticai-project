-- Run with `npx supabase test db`. Recall finds a shop's facts by meaning and by the customers a
-- message names, never another shop's, and owners can correct what Munshi learned.
begin;
select plan(5);

create temporary table t as
  select m.id as merchant_id, c.id as ramesh_id
    from public.merchants m
    join public.customers c on c.merchant_id = m.id
   where m.owner_id = '11111111-1111-1111-1111-111111111111' and c.name ilike 'ramesh%'
   limit 1;
grant select on t to authenticated;

-- Three facts with simple vectors: two near "east", one about Ramesh pointing elsewhere.
create temporary table v as select
  ('[' || array_to_string(array[1::float] || array_fill(0::float, array[383]), ',') || ']')::extensions.vector(384) as east,
  ('[' || array_to_string(array[0.98::float, 0.2] || array_fill(0::float, array[382]), ',') || ']')::extensions.vector(384) as near_east,
  ('[' || array_to_string(array[0::float, 1] || array_fill(0::float, array[382]), ',') || ']')::extensions.vector(384) as north;
grant select on v to authenticated;

insert into public.memories (id, merchant_id, customer_id, fact, source, origin, embedding) values
  ('aaaaaaaa-0000-0000-0000-000000000001', (select merchant_id from t), null, 'The shop is closed on Sundays.', 'telegram', 'learned', (select east from v)),
  ('aaaaaaaa-0000-0000-0000-000000000002', (select merchant_id from t), null, 'The owner likes to be called Akka.', 'telegram', 'told', (select north from v)),
  ('aaaaaaaa-0000-0000-0000-000000000003', (select merchant_id from t), (select ramesh_id from t), 'Ramesh prefers WhatsApp reminders.', 'telegram', 'learned', (select north from v));

select is(
  (select array_agg(fact order by similarity desc) from public.match_memories((select merchant_id from t), (select near_east from v), '{}', 8, 0.9)),
  array['The shop is closed on Sundays.'], 'facts close in meaning are recalled, others are not');
select is(
  (select fact from public.match_memories((select merchant_id from t), (select near_east from v), array[(select ramesh_id from t)], 8, 0.9) limit 1),
  'Ramesh prefers WhatsApp reminders.', 'facts about a customer the message names come first, whatever their meaning');
select is(
  (select count(*)::int from public.match_memories(gen_random_uuid(), (select east from v), '{}', 8, 0)),
  0, 'another shop recalls nothing of this one');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select is(
  (select count(*)::int from public.match_memories((select merchant_id from t), (select east from v), '{}', 8, 0.9)),
  1, 'an owner recalls their own facts');
update public.memories set fact = 'The shop is closed on Sunday afternoons.' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select fact from public.memories where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'The shop is closed on Sunday afternoons.', 'an owner can correct what Munshi learned');

select * from finish();
rollback;
