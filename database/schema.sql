-- DDHA Interview Platform: database schema
-- Run order when rebuilding from scratch: schema.sql, then grants.sql, then policies.sql

create table agency_users (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null default 'staff' check (role in ('admin','staff')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table interviews (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  scheduled_start timestamptz not null,
  scheduled_end timestamptz not null,
  max_participants integer not null default 5 check (max_participants >= 2),
  host_user_id uuid references agency_users(id),
  livekit_room_name text unique,
  status text not null default 'scheduled'
    check (status in ('scheduled','open','live','ended','cancelled')),
  created_by uuid references agency_users(id),
  created_at timestamptz not null default now(),
  host_left_at timestamptz,
  recording_waived boolean not null default false
);

create table invitations (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references interviews(id) on delete cascade,
  invitee_name text not null,
  invitee_role text not null check (invitee_role in ('employer','candidate')),
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending','opened','accepted','revoked','expired')),
  expires_at timestamptz not null,
  created_by uuid references agency_users(id),
  created_at timestamptz not null default now()
);

create table join_requests (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references interviews(id) on delete cascade,
  invitation_id uuid not null references invitations(id),
  display_name text not null,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled')),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references agency_users(id),
  reviewed_at timestamptz
);

-- one active request per invitation (INV-05)
create unique index one_active_request_per_invitation
  on join_requests(invitation_id)
  where status in ('pending','approved');

create table interview_participants (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references interviews(id) on delete cascade,
  join_request_id uuid not null unique references join_requests(id),
  display_name text not null,
  participant_identity text not null unique,
  joined_at timestamptz,
  left_at timestamptz,
  admitted_at timestamptz,
  status text not null default 'approved'
    check (status in ('approved','waiting','connected','disconnected','removed'))
);

create table recordings (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references interviews(id) on delete cascade,
  livekit_egress_id text,
  storage_path text,
  format text default 'ogg',
  status text not null default 'starting'
    check (status in ('starting','recording','processing','completed','failed')),
  duration_seconds integer,
  size_bytes bigint,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  deleted_at timestamptz
);

-- only one active recording per interview
create unique index one_active_recording
  on recordings(interview_id)
  where status in ('starting','recording');

create unique index recordings_egress_unique
  on recordings(livekit_egress_id)
  where livekit_egress_id is not null;

create table interview_events (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid references interviews(id) on delete set null,
  actor_type text not null check (actor_type in ('agency','participant','system')),
  actor_id uuid,
  event_type text not null,
  event_data jsonb,
  created_at timestamptz not null default now()
);

create table consent_records (
  id uuid primary key default gen_random_uuid(),
  join_request_id uuid not null references join_requests(id),
  policy_version text not null,
  accepted boolean not null,
  accepted_at timestamptz not null default now(),
  withdrawn_at timestamptz
);

create index on invitations(interview_id);
create index on join_requests(interview_id);
create index on interview_participants(interview_id);
create index on recordings(interview_id);
create index on interview_events(interview_id, created_at);
