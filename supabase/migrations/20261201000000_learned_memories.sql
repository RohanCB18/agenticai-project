-- Memory that learns, Mem0-style, kept in the shop's own database. Until now a fact was stored
-- only when the owner said "yaad rakhna" (or the model chose to call remember), and Munshi saw the
-- last dozen shop facts whatever the message was about. Now Munshi also learns lasting facts from
-- the conversation by itself (who a customer is, how they like to be reached, how the owner likes
-- things), updates or drops them when they change, and before each reply recalls the ones that
-- matter to the message, by meaning (gte-small, as the GST search) and by the customers it names.
-- Amounts and balances are never memories: the ledger owns them.

alter table public.memories
  add column embedding extensions.vector(384), -- gte-small, of fact
  add column origin text not null default 'told' check (origin in ('told', 'learned')),
  add column evidence text check (evidence is null or char_length(evidence) <= 300), -- the owner's words it came from
  add column updated_at timestamptz not null default now();

-- Owners correct what Munshi learned ("nahi, Ramesh Lakshmi ka bhai hai"): updates go through the server.
create policy "owner updates memories" on public.memories
  for update to authenticated using (public.owns_merchant(merchant_id)) with check (public.owns_merchant(merchant_id));

-- The facts that matter to one message: the closest by meaning, plus every fact about a customer
-- the message names. Runs as the caller, so an owner's client sees only their own shop.
create or replace function public.match_memories(
  p_merchant_id uuid,
  p_embedding extensions.vector(384),
  p_customer_ids uuid[] default '{}',
  p_limit int default 8,
  p_min_similarity float default 0.78
)
returns table (id uuid, fact text, customer_id uuid, origin text, similarity float)
language sql
stable
set search_path = ''
as $$
  select m.id, m.fact, m.customer_id, m.origin,
         case when m.embedding is null then 0 else 1 - (m.embedding operator(extensions.<=>) p_embedding) end as similarity
    from public.memories m
   where m.merchant_id = p_merchant_id
     and (
       m.customer_id = any (coalesce(p_customer_ids, '{}'))
       or (m.embedding is not null and 1 - (m.embedding operator(extensions.<=>) p_embedding) >= p_min_similarity)
     )
   -- coalesce: a shop-wide fact has no customer, and a null sorts first in descending order.
   order by coalesce(m.customer_id = any (coalesce(p_customer_ids, '{}')), false) desc, similarity desc
   limit greatest(1, least(p_limit, 20));
$$;

grant execute on function public.match_memories(uuid, extensions.vector, uuid[], int, float) to authenticated, service_role;
