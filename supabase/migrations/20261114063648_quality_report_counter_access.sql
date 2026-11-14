-- RLS is enabled on the numbering counter, but no direct API role may read or change it.
-- The security-definer RPCs run as service_role and maintain this table transactionally.
create policy quality_report_counters_deny_all on public.quality_report_counters
  for all to authenticated using (false) with check (false);
