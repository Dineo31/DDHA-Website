alter table agency_users enable row level security;
alter table interviews enable row level security;
alter table invitations enable row level security;
alter table join_requests enable row level security;
alter table interview_participants enable row level security;
alter table recordings enable row level security;
alter table interview_events enable row level security;
alter table consent_records enable row level security;

create or replace function is_agency() returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from public.agency_users where id = auth.uid() and active = true
  );
$$;

-- only signed-in users ever evaluate this (anonymous visitors have no table access at all)
revoke execute on function is_agency() from public, anon;
grant execute on function is_agency() to authenticated, service_role;

create policy "agency full access" on interviews
  for all to authenticated using (is_agency()) with check (is_agency());
create policy "agency full access" on invitations
  for all to authenticated using (is_agency()) with check (is_agency());
create policy "agency full access" on join_requests
  for all to authenticated using (is_agency()) with check (is_agency());
create policy "agency full access" on interview_participants
  for all to authenticated using (is_agency()) with check (is_agency());
create policy "agency full access" on recordings
  for all to authenticated using (is_agency()) with check (is_agency());
create policy "agency full access" on interview_events
  for all to authenticated using (is_agency()) with check (is_agency());
create policy "agency full access" on consent_records
  for all to authenticated using (is_agency()) with check (is_agency());
create policy "agency read self" on agency_users
  for select to authenticated using (id = auth.uid() or is_agency());
