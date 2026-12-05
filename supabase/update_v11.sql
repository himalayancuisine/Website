-- Update v11: staff clock in / clock out and twice-monthly timesheets.
-- Run once in Supabase > SQL Editor (safe to run again). Needs update_v8.sql and update_v9.sql first.

-- Employees. The PIN is never stored, only a one-way code made from it.
create table if not exists staff (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  pin_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- Two people who are working here can never have the same PIN.
create unique index if not exists staff_pin_active_idx on staff (pin_hash) where active;

-- One row per shift: clock in, and clock out (empty while working, or when someone forgot to clock out).
create table if not exists time_punches (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  clock_in timestamptz not null,
  clock_out timestamptz,
  edited boolean not null default false, -- added or changed in the dashboard
  created_at timestamptz not null default now(),
  constraint time_punches_order check (clock_out is null or clock_out > clock_in)
);
create index if not exists time_punches_in_idx on time_punches (clock_in);
create index if not exists time_punches_staff_idx on time_punches (staff_id, clock_in);
create index if not exists time_punches_open_idx on time_punches (clock_in) where clock_out is null;

-- Timesheets for the tablet to print. "auto" = the twice-monthly one (only one per pay period);
-- the others come from the dashboard's "Print timesheet" button.
create table if not exists timesheet_prints (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  period_end date not null,
  auto boolean not null default false,
  forced boolean not null default false, -- printed with missing punches left blank to fill in by hand
  printed_at timestamptz,
  reprint boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists timesheet_prints_auto_idx on timesheet_prints (period_start) where auto;
create index if not exists timesheet_prints_waiting_idx on timesheet_prints (created_at) where printed_at is null;

-- Clock screen lock: when on, only devices approved in the dashboard can clock people in and out.
alter table private_settings add column if not exists clock_lock boolean not null default false;
alter table private_settings add column if not exists clock_device_key text not null default '';
-- Paid-time rules: clock-in rounds down and clock-out rounds up to this many minutes (0 = exact),
-- and a clock-in this many minutes after :00, :15, :30 or :45 counts from that time (0 = off).
alter table private_settings add column if not exists round_minutes int not null default 5 check (round_minutes between 0 and 15);
alter table private_settings add column if not exists grace_minutes int not null default 5 check (grace_minutes between 0 and 10);
insert into private_settings (id) values (1) on conflict (id) do nothing;

-- Only signed-in admins can see or change any of this. The clock screen works through the website's server.
alter table staff enable row level security;
alter table time_punches enable row level security;
alter table timesheet_prints enable row level security;
drop policy if exists "admin all staff" on staff;
drop policy if exists "admin all time punches" on time_punches;
drop policy if exists "admin all timesheet prints" on timesheet_prints;
create policy "admin all staff" on staff for all using (is_admin()) with check (is_admin());
create policy "admin all time punches" on time_punches for all using (is_admin()) with check (is_admin());
create policy "admin all timesheet prints" on timesheet_prints for all using (is_admin()) with check (is_admin());
