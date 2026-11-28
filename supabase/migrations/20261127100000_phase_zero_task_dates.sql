-- Keep task dates within the range accepted by the task editor and calendar.

update public.program_tasks
set due_date = null
where due_date is not null
  and (due_date < date '2020-01-01' or due_date > date '2100-12-31');

update public.program_tasks
set start_date = null
where start_date is not null
  and (start_date < date '2020-01-01' or start_date > date '2100-12-31');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.program_tasks'::regclass
      and conname = 'program_tasks_due_date_range'
  ) then
    alter table public.program_tasks
      add constraint program_tasks_due_date_range
      check (due_date is null or due_date between date '2020-01-01' and date '2100-12-31');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.program_tasks'::regclass
      and conname = 'program_tasks_start_date_range'
  ) then
    alter table public.program_tasks
      add constraint program_tasks_start_date_range
      check (start_date is null or start_date between date '2020-01-01' and date '2100-12-31');
  end if;
end;
$$;
