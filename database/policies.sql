alter table agency_users enable row level security;
alter table interviews enable row level security;
alter table invitations enable row level security;
alter table join_requests enable row level security;
alter table interview_participants enable row level security;
alter table recordings enable row level security;
alter table interview_events enable row level security;
alter table consent_records enable row level security;

create function is_agency() returns boolean
language sql security definer stable as $$
  select exists (
    select 1 from agency_users where id = auth.uid() and active = true
  );
$$;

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
