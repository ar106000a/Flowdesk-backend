-- TEST ONLY. Reconstructed from how the code uses these tables, because the
-- real definitions are not in the repo. Do not run this against a real database.

create role anon;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  username text,
  full_name text
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  owner_id uuid not null references users(id),
  client_name text,
  client_email text,
  status text not null default 'active',
  color text not null default '#ff6600',
  budget numeric not null default 0,
  portal_token text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references users(id),
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  unique (project_id, user_id)
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'todo',
  priority text not null default 'medium',
  assignee_id uuid references users(id),
  due_date date,
  position integer not null default 0,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  file_url text not null,
  file_name text not null,
  file_size integer,
  uploaded_by uuid references users(id),
  uploaded_at timestamptz not null default now()
);

create table comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  user_id uuid not null references users(id),
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table time_logs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references users(id),
  minutes integer not null,
  description text,
  logged_at date not null default current_date,
  billable boolean not null default true,
  created_at timestamptz not null default now()
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  owner_id uuid not null references users(id),
  invoice_number text not null unique,
  client_name text not null,
  client_email text not null,
  status text not null default 'draft',
  subtotal numeric not null default 0,
  tax_rate numeric not null default 0,
  tax_amount numeric not null default 0,
  total numeric not null default 0,
  currency text not null default 'USD',
  due_date date,
  paid_at timestamptz,
  notes text,
  pdf_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table invoice_line_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  description text not null,
  quantity numeric not null,
  unit_price numeric not null,
  amount numeric not null,
  time_log_ids uuid[],
  position integer not null default 0
);

create sequence invoice_number_seq;
create function next_invoice_number() returns bigint
  language sql as $$ select nextval('invoice_number_seq') $$;

grant usage on schema public to anon;
grant all on all tables in schema public to anon;
grant all on all sequences in schema public to anon;
