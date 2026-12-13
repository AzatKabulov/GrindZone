-- Habits: an optional habit (gym on the days you go, say) is left out of every percentage in the app;
-- doing it still counts as a bonus. Run this before using the version of the app that sends the field.
alter table public.habits add column if not exists optional boolean not null default false;
