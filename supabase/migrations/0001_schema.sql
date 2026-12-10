-- DayFlow AI core schema.
-- Child rows reference parents with composite (id, user_id) keys. Foreign key
-- checks bypass RLS, so this is what stops a user from attaching their rows to
-- another user's records.

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '' check (char_length(name) <= 80),
  timezone text not null default 'UTC',
  language text not null default 'English',
  avatar text check (char_length(avatar) <= 200000),
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  work_days int[] not null default '{1,2,3,4,5}',
  work_start text not null default '09:00' check (work_start ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  work_end text not null default '17:00' check (work_end ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  wake_time text not null default '07:00' check (wake_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  sleep_time text not null default '23:00' check (sleep_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  focus_minutes int not null default 50 check (focus_minutes between 15 and 180),
  break_minutes int not null default 10 check (break_minutes between 0 and 60),
  planning_style text not null default 'balanced' check (planning_style in ('balanced', 'deadline', 'priority', 'quick-wins')),
  goals text not null default '' check (char_length(goals) <= 1000),
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  notify_tasks boolean not null default true,
  notify_overdue boolean not null default true,
  notify_events boolean not null default true,
  notify_habits boolean not null default true,
  notify_focus boolean not null default true,
  notify_schedule boolean not null default true,
  task_lead_minutes int not null default 60 check (task_lead_minutes between 0 and 10080)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  due_date date,
  due_time text check (due_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  priority int not null default 2 check (priority between 1 and 4),
  category text not null default '' check (char_length(category) <= 60),
  tags text[] not null default '{}',
  estimate_minutes int not null default 30 check (estimate_minutes between 5 and 1440),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  recurrence text check (recurrence in ('daily', 'weekdays', 'weekly', 'monthly')),
  completed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (due_time is null or due_date is not null)
);
create index tasks_user_due on public.tasks (user_id, due_date) where archived_at is null;
create index tasks_user_status on public.tasks (user_id, status);

create table public.subtasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  task_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  done boolean not null default false,
  position int not null default 0,
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index subtasks_task on public.subtasks (task_id);

create table public.task_dependencies (
  user_id uuid not null,
  task_id uuid not null,
  depends_on_id uuid not null,
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  foreign key (depends_on_id, user_id) references public.tasks (id, user_id) on delete cascade
);

create table public.task_history (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  task_id uuid not null,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index task_history_task on public.task_history (task_id, created_at desc);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  location text not null default '' check (char_length(location) <= 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  recurrence text check (recurrence in ('daily', 'weekdays', 'weekly', 'monthly')),
  recurrence_until date,
  reminder_minutes int check (reminder_minutes between 0 and 10080),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '7 days')
);
create index events_user_start on public.events (user_id, starts_at);

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  active boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
-- One active schedule per day; older versions are kept so changes can be undone.
create unique index schedules_one_active on public.schedules (user_id, day) where active;

create table public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  schedule_id uuid not null,
  task_id uuid,
  kind text not null check (kind in ('task', 'break')),
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  check (ends_at > starts_at),
  foreign key (schedule_id, user_id) references public.schedules (id, user_id) on delete cascade,
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index schedule_blocks_schedule on public.schedule_blocks (schedule_id);
create index schedule_blocks_time on public.schedule_blocks (user_id, starts_at);

create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid,
  kind text not null default 'focus' check (kind in ('focus', 'break')),
  planned_seconds int not null check (planned_seconds between 60 and 14400),
  status text not null default 'running' check (status in ('running', 'paused', 'completed', 'cancelled')),
  started_at timestamptz not null default now(),
  paused_at timestamptz,
  paused_seconds int not null default 0 check (paused_seconds >= 0),
  ended_at timestamptz,
  duration_seconds int check (duration_seconds >= 0),
  request_id uuid not null,
  unique (id, user_id),
  unique (user_id, request_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete set null (task_id)
);
create unique index focus_one_active on public.focus_sessions (user_id) where status in ('running', 'paused');
create index focus_user_start on public.focus_sessions (user_id, started_at desc);

create table public.focus_session_events (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  session_id uuid not null,
  type text not null check (type in ('start', 'pause', 'resume', 'complete', 'cancel', 'reset')),
  at timestamptz not null default now(),
  foreign key (session_id, user_id) references public.focus_sessions (id, user_id) on delete cascade
);

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly', 'custom')),
  days int[] not null default '{0,1,2,3,4,5,6}',
  weekly_target int not null default 1 check (weekly_target between 1 and 7),
  reminder_time text check (reminder_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.habit_logs (
  user_id uuid not null,
  habit_id uuid not null,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (habit_id, day),
  foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade
);
create index habit_logs_user_day on public.habit_logs (user_id, day);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  link text not null default '/dashboard',
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user on public.notifications (user_id, created_at desc);

create table public.blocked_websites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  domain text not null check (char_length(domain) <= 253),
  list_name text not null default 'Default' check (char_length(list_name) between 1 and 60),
  enabled boolean not null default true,
  unique (user_id, domain)
);

create table public.extension_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.ai_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  conversation_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, user_id) references public.ai_conversations (id, user_id) on delete cascade
);
create index ai_messages_conversation on public.ai_messages (conversation_id, id);

-- Changes proposed by the assistant. Nothing is applied until the user approves.
create table public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  conversation_id uuid not null,
  type text not null check (type in ('create_tasks', 'update_tasks', 'accept_schedule')),
  summary text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'applied', 'rejected')),
  created_at timestamptz not null default now(),
  foreign key (conversation_id, user_id) references public.ai_conversations (id, user_id) on delete cascade
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);

-- Server-only counters. No grants and no policies: the authenticated role cannot touch it.
create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null
);
