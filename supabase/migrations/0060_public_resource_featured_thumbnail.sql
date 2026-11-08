-- Public website resources: staff choose the one featured resource that leads
-- the /resources page, and may upload a thumbnail image (stored in the public
-- `public-assets` bucket) for its card.
alter table public.presentation_resources
  add column if not exists is_featured boolean not null default false,
  add column if not exists thumbnail_path text;

-- At most one featured resource at a time.
create unique index if not exists presentation_resources_single_featured
  on public.presentation_resources ((is_featured))
  where is_featured;

-- Keep today's page looking the same: the club guide was the featured guide.
update public.presentation_resources
set is_featured = true
where id = (
  select id
  from public.presentation_resources
  where
    lower(title) = lower('The Ultimate Guide: How to Start an Esports Club')
    and category = 'resource'
  order by created_at
  limit 1
)
and not exists (
  select 1 from public.presentation_resources where is_featured
);
