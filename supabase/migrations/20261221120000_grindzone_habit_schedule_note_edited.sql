-- Habits: which weekdays a habit is on, as a list of plans [{ "from": "YYYY-MM-DD" | "", "days": [0..6] }]
-- (0 = Monday; no days = paused; an empty list = every day). A new plan only applies from its date on.
alter table public.habits add column if not exists schedule jsonb not null default '[]'::jsonb;

-- Notes: when the text last changed. (`updated_at` moves on any change, pinning included.)
alter table public.notes add column if not exists edited_at timestamptz;
