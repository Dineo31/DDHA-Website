-- Since 30 Oct 2026 new Supabase tables are not granted to any API role automatically.
-- The backend connects as service_role, so it needs these grants (the browser roles get none).
grant usage on schema public to service_role;

grant select, insert, update, delete
  on all tables in schema public to service_role;

alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;
