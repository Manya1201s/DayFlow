-- Row Level Security: every user-owned table only exposes the caller's rows.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'preferences', 'tasks', 'subtasks', 'task_dependencies', 'task_history',
    'events', 'schedules', 'schedule_blocks', 'focus_sessions', 'focus_session_events',
    'habits', 'habit_logs', 'notifications', 'blocked_websites', 'extension_tokens',
    'ai_conversations', 'ai_messages', 'ai_actions', 'audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy owner_only on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- History and audit records are append-only for users.
revoke update, delete on public.task_history from authenticated;
revoke update, delete on public.audit_logs from authenticated;
revoke update, delete on public.focus_session_events from authenticated;

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

grant usage on schema public to authenticated;
