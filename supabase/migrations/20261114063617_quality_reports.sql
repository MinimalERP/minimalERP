-- Item inspection requirements and one-batch quality reports.
-- Drawings remain in item_cad_files (shared with MinimalCAD); reports keep the drawing name and timestamp they referenced.

create table public.item_dimensional_forms (
  company_id       uuid not null,
  item_id          uuid not null,
  characteristics  jsonb not null default '[]'::jsonb,
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  primary key (company_id, item_id),
  constraint item_dimensional_form_item_fk foreign key (company_id, item_id)
    references public.stock_items (company_id, id) on delete cascade,
  constraint item_dimensional_form_shape check (
    jsonb_typeof(characteristics) = 'array' and octet_length(characteristics::text) <= 100000
  )
);

alter table public.item_dimensional_forms enable row level security;
revoke all on public.item_dimensional_forms from public, anon, authenticated;
grant select on public.item_dimensional_forms to authenticated;
create policy item_dimensional_forms_select on public.item_dimensional_forms
  for select to authenticated using (private.has_permission(company_id, 'master.view'));

create table public.quality_report_counters (
  company_id         uuid not null references public.companies (id) on delete cascade,
  financial_year_id  uuid not null,
  next_value         bigint not null check (next_value > 0),
  primary key (company_id, financial_year_id),
  constraint quality_report_counter_fy_fk foreign key (company_id, financial_year_id)
    references public.financial_years (company_id, id) on delete cascade
);
alter table public.quality_report_counters enable row level security;
revoke all on public.quality_report_counters from public, anon, authenticated;

create table public.quality_reports (
  id                uuid not null default gen_random_uuid(),
  company_id        uuid not null references public.companies (id) on delete cascade,
  report_no         text not null,
  report_date       date not null,
  report_type       text not null check (report_type in ('pickling-passivation', 'electroplating', 'dimensional-inspection', 'test-certificate')),
  source_voucher_id uuid not null,
  source_kind       text not null check (source_kind in ('sales', 'deliveryChallan')),
  source_number     text not null,
  source_line_no    integer not null check (source_line_no > 0 and source_line_no <= 200),
  party_id          uuid not null,
  item_id           uuid,
  batch_no          text not null check (char_length(btrim(batch_no)) between 1 and 100),
  customer_name     text not null default '',
  customer_address  text not null default '',
  part_name         text not null default '',
  part_no           text not null default '',
  material          text not null default '',
  quantity          numeric(18, 4) not null check (quantity > 0),
  unit              text not null default '',
  heat_no           text not null default '',
  standard          text not null default '',
  process           text not null default '',
  details           jsonb not null default '[]'::jsonb check (jsonb_typeof(details) = 'array'),
  remarks           text not null default '',
  drawings          jsonb not null default '[]'::jsonb check (jsonb_typeof(drawings) = 'array'),
  status            text not null default 'draft' check (status in ('draft', 'issued')),
  created_at        timestamptz not null default now(),
  created_by        uuid,
  updated_at        timestamptz not null default now(),
  updated_by        uuid,
  issued_at         timestamptz,
  primary key (id),
  unique (company_id, id),
  unique (company_id, report_no),
  constraint quality_report_source_fk foreign key (company_id, source_voucher_id)
    references public.vouchers (company_id, id),
  constraint quality_report_party_fk foreign key (company_id, party_id)
    references public.parties (company_id, id),
  constraint quality_report_item_fk foreign key (company_id, item_id)
    references public.stock_items (company_id, id),
  constraint quality_report_payload_size check (
    char_length(customer_name) <= 120 and char_length(customer_address) <= 1000 and
    char_length(part_name) <= 200 and char_length(part_no) <= 120 and char_length(material) <= 120 and
    char_length(unit) <= 20 and char_length(heat_no) <= 100 and char_length(standard) <= 300 and
    char_length(process) <= 200 and char_length(remarks) <= 2000 and
    octet_length(details::text) <= 100000 and octet_length(drawings::text) <= 20000
  )
);

create index quality_reports_date_idx on public.quality_reports (company_id, report_date desc, report_no desc);
create index quality_reports_source_idx on public.quality_reports (company_id, source_voucher_id, source_line_no);
create index quality_reports_party_idx on public.quality_reports (company_id, party_id, report_date desc);
create index quality_reports_item_idx on public.quality_reports (company_id, item_id, batch_no);
create unique index quality_reports_batch_uidx on public.quality_reports (company_id, source_voucher_id, source_line_no, lower(btrim(batch_no)));

alter table public.quality_reports enable row level security;
revoke all on public.quality_reports from public, anon, authenticated;
grant select on public.quality_reports to authenticated;
create policy quality_reports_select on public.quality_reports
  for select to authenticated using (private.has_permission(company_id, 'report.view'));

create function private.guard_quality_report() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_base_kind text;
  v_number text;
  v_status text;
  v_content jsonb;
  v_line jsonb;
  v_line_item uuid;
  v_line_quantity numeric;
  v_reported_quantity numeric;
begin
  if tg_op = 'DELETE' then
    if old.status = 'issued' then
      perform private.raise_issue('QUALITY_REPORT_ISSUED', 'An issued quality report is permanent and cannot be deleted');
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.status = 'issued' then
    perform private.raise_issue('QUALITY_REPORT_ISSUED', 'An issued report is locked. Create a new report for any correction.');
  end if;
  if tg_op = 'UPDATE' and new.report_date is distinct from old.report_date then
    perform private.raise_issue('QUALITY_REPORT_DATE_LOCKED', 'The report date is fixed when its financial-year report number is assigned');
  end if;

  select t.base_kind, v.number, v.status, v.content
    into v_base_kind, v_number, v_status, v_content
    from public.vouchers v
    join public.voucher_types t on t.company_id = v.company_id and t.id = v.voucher_type_id
   where v.company_id = new.company_id and v.id = new.source_voucher_id;
  if not found or v_status <> 'posted' or v_base_kind not in ('sales', 'deliveryChallan') then
    perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'Choose a posted sales invoice or delivery challan');
  end if;
  if v_content ->> 'partyId' is distinct from new.party_id::text then
    perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'The customer must match the linked source document');
  end if;
  v_line := v_content -> 'lines' -> (new.source_line_no - 1);
  if v_line is null then
    perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'The selected line is no longer on the source document');
  end if;
  v_line_item := nullif(v_line ->> 'itemId', '')::uuid;
  if v_line_item is distinct from new.item_id then
    perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'The item must match the selected source-document line');
  end if;
  v_line_quantity := coalesce(nullif(v_line ->> 'qty', '')::numeric, 0);
  if v_line_quantity <= 0 then
    perform private.raise_issue('QUALITY_REPORT_QUANTITY_INVALID', 'The linked source line has no valid quantity');
  end if;
  if exists (
    select 1 from public.quality_reports r
     where r.company_id = new.company_id and r.source_voucher_id = new.source_voucher_id
       and r.source_line_no = new.source_line_no and lower(btrim(r.batch_no)) = lower(btrim(new.batch_no))
       and r.id <> new.id
  ) then
    perform private.raise_issue('QUALITY_REPORT_BATCH_DUPLICATE', 'This source line already has a report for that batch');
  end if;
  select coalesce(sum(r.quantity), 0) into v_reported_quantity
    from public.quality_reports r
   where r.company_id = new.company_id and r.source_voucher_id = new.source_voucher_id
     and r.source_line_no = new.source_line_no and r.id <> new.id;
  if new.quantity <= 0 or v_reported_quantity + new.quantity > v_line_quantity then
    perform private.raise_issue('QUALITY_REPORT_QUANTITY_INVALID', 'Batch quantities across reports cannot exceed the linked source line quantity');
  end if;
  if jsonb_typeof(new.details) <> 'array' or jsonb_typeof(new.drawings) <> 'array' then
    perform private.raise_issue('SCHEMA_INVALID', 'Inspection details and drawings must be lists');
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.drawings) as entries(value)
     where new.item_id is null or not exists (
       select 1 from public.item_cad_files f
        where f.company_id = new.company_id and f.item_id = new.item_id and f.id::text = (entries.value ->> 'id')
     )
  ) then
    perform private.raise_issue('QUALITY_REPORT_DRAWING_INVALID', 'A linked drawing is no longer attached to this item');
  end if;
  new.source_kind := v_base_kind;
  new.source_number := v_number;
  new.updated_at := now();
  return new;
end
$$;
create trigger quality_reports_guard before insert or update or delete on public.quality_reports
  for each row execute function private.guard_quality_report();

create function public.quality_item_dimensions_save(p_actor uuid, p_company uuid, p_item uuid, p_characteristics jsonb)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not private.actor_has_permission(p_actor, p_company, 'master.write') then
    perform private.raise_issue('PERMISSION_DENIED', 'Not permitted to change masters');
  end if;
  if p_characteristics is null or jsonb_typeof(p_characteristics) <> 'array' then
    perform private.raise_issue('SCHEMA_INVALID', 'The item dimensional form must be a list');
  end if;
  if octet_length(p_characteristics::text) > 100000 or jsonb_array_length(p_characteristics) > 100 then
    perform private.raise_issue('SCHEMA_INVALID', 'Keep the item dimensional form to 100 rows and 100 KB');
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_characteristics) r
     where jsonb_typeof(r) <> 'object'
        or char_length(btrim(coalesce(r ->> 'name', ''))) not between 1 and 120
        or char_length(coalesce(r ->> 'nominal', '')) > 60
        or char_length(coalesce(r ->> 'tolerancePlus', '')) > 40
        or char_length(coalesce(r ->> 'toleranceMinus', '')) > 40
        or char_length(coalesce(r ->> 'unit', '')) > 20
  ) then
    perform private.raise_issue('SCHEMA_INVALID', 'Each dimensional row needs a name and short values for size, tolerance and unit');
  end if;
  if not exists (select 1 from public.stock_items where company_id = p_company and id = p_item) then
    perform private.raise_issue('MASTER_NOT_FOUND', 'That stock item no longer exists');
  end if;
  insert into public.item_dimensional_forms (company_id, item_id, characteristics, updated_by)
  values (p_company, p_item, p_characteristics, p_actor)
  on conflict (company_id, item_id) do update
    set characteristics = excluded.characteristics, updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('item_id', p_item);
end
$$;

create function public.quality_report_save(p_actor uuid, p_company uuid, p_report jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_id uuid := (p_report ->> 'id')::uuid;
  v_report public.quality_reports;
  v_fy uuid;
  v_start date;
  v_end date;
  v_seq bigint;
  v_no text;
  v_item uuid := nullif(p_report ->> 'itemId', '')::uuid;
begin
  if not private.actor_has_permission(p_actor, p_company, 'master.write') then
    perform private.raise_issue('PERMISSION_DENIED', 'Not permitted to create or change quality reports');
  end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object' then
    perform private.raise_issue('SCHEMA_INVALID', 'The quality report is incomplete');
  end if;
  if (p_report ->> 'reportType') not in ('pickling-passivation', 'electroplating', 'dimensional-inspection', 'test-certificate') then
    perform private.raise_issue('SCHEMA_INVALID', 'Choose a report type');
  end if;
  if char_length(btrim(coalesce(p_report ->> 'batchNo', ''))) not between 1 and 100 then
    perform private.raise_issue('SCHEMA_INVALID', 'Enter the batch number');
  end if;
  if coalesce((p_report ->> 'sourceLineNo')::integer, 0) < 1 or (p_report ->> 'sourceLineNo')::integer > 200 then
    perform private.raise_issue('SCHEMA_INVALID', 'Choose one line from the source document');
  end if;
  if coalesce((p_report ->> 'quantity')::numeric, 0) <= 0 then
    perform private.raise_issue('SCHEMA_INVALID', 'Enter the quantity for this batch');
  end if;
  if jsonb_typeof(coalesce(p_report -> 'details', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_report -> 'drawings', '[]'::jsonb)) <> 'array' then
    perform private.raise_issue('SCHEMA_INVALID', 'Inspection details or linked drawings have an invalid format');
  end if;

  select id, start_date, end_date into v_fy, v_start, v_end
    from public.financial_years
   where company_id = p_company and (p_report ->> 'reportDate')::date between start_date and end_date;
  if not found then
    perform private.raise_issue('FINANCIAL_YEAR_NOT_FOUND', 'The report date is outside the company financial years');
  end if;

  select * into v_report from public.quality_reports where company_id = p_company and id = v_id for update;
  if found then
    if v_report.status <> 'draft' then
      perform private.raise_issue('QUALITY_REPORT_ISSUED', 'An issued report is read-only. Create a new report for a correction.');
    end if;
    update public.quality_reports set
      report_date = (p_report ->> 'reportDate')::date,
      report_type = p_report ->> 'reportType',
      source_voucher_id = (p_report ->> 'sourceVoucherId')::uuid,
      source_line_no = (p_report ->> 'sourceLineNo')::integer,
      party_id = (p_report ->> 'partyId')::uuid,
      item_id = v_item,
      batch_no = btrim(p_report ->> 'batchNo'),
      customer_name = coalesce(p_report ->> 'customerName', ''),
      customer_address = coalesce(p_report ->> 'customerAddress', ''),
      part_name = coalesce(p_report ->> 'partName', ''),
      part_no = coalesce(p_report ->> 'partNo', ''),
      material = coalesce(p_report ->> 'material', ''),
      quantity = (p_report ->> 'quantity')::numeric,
      unit = coalesce(p_report ->> 'unit', ''),
      heat_no = coalesce(p_report ->> 'heatNo', ''),
      standard = coalesce(p_report ->> 'standard', ''),
      process = coalesce(p_report ->> 'process', ''),
      details = coalesce(p_report -> 'details', '[]'::jsonb),
      remarks = coalesce(p_report ->> 'remarks', ''),
      drawings = coalesce(p_report -> 'drawings', '[]'::jsonb),
      updated_by = p_actor
     where company_id = p_company and id = v_id returning * into v_report;
  else
    insert into public.quality_report_counters (company_id, financial_year_id, next_value)
    values (p_company, v_fy, 2)
    on conflict (company_id, financial_year_id) do update
      set next_value = public.quality_report_counters.next_value + 1
    returning next_value - 1 into v_seq;
    v_no := 'MC/TR/' || right(to_char(v_start, 'YYYY'), 2) || '-' || right(to_char(v_end, 'YYYY'), 2) || '/' || lpad(v_seq::text, 3, '0');
    insert into public.quality_reports (
      id, company_id, report_no, report_date, report_type, source_voucher_id, source_kind, source_number, source_line_no,
      party_id, item_id, batch_no, customer_name, customer_address, part_name, part_no, material, quantity, unit,
      heat_no, standard, process, details, remarks, drawings, created_by, updated_by
    ) values (
      v_id, p_company, v_no, (p_report ->> 'reportDate')::date, p_report ->> 'reportType',
      (p_report ->> 'sourceVoucherId')::uuid, 'sales', '', (p_report ->> 'sourceLineNo')::integer,
      (p_report ->> 'partyId')::uuid, v_item, btrim(p_report ->> 'batchNo'),
      coalesce(p_report ->> 'customerName', ''), coalesce(p_report ->> 'customerAddress', ''),
      coalesce(p_report ->> 'partName', ''), coalesce(p_report ->> 'partNo', ''), coalesce(p_report ->> 'material', ''),
      (p_report ->> 'quantity')::numeric, coalesce(p_report ->> 'unit', ''), coalesce(p_report ->> 'heatNo', ''),
      coalesce(p_report ->> 'standard', ''), coalesce(p_report ->> 'process', ''), coalesce(p_report -> 'details', '[]'::jsonb),
      coalesce(p_report ->> 'remarks', ''), coalesce(p_report -> 'drawings', '[]'::jsonb), p_actor, p_actor
    ) returning * into v_report;
  end if;
  return to_jsonb(v_report);
end
$$;

create function public.quality_report_issue(p_actor uuid, p_company uuid, p_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare v_report public.quality_reports;
begin
  if not private.actor_has_permission(p_actor, p_company, 'master.write') then
    perform private.raise_issue('PERMISSION_DENIED', 'Not permitted to issue quality reports');
  end if;
  update public.quality_reports set status = 'issued', issued_at = now(), updated_at = now(), updated_by = p_actor
   where company_id = p_company and id = p_id and status = 'draft'
   returning * into v_report;
  if not found then
    perform private.raise_issue('QUALITY_REPORT_ISSUED', 'That draft was not found or has already been issued');
  end if;
  return to_jsonb(v_report);
end
$$;

revoke execute on function public.quality_item_dimensions_save(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.quality_report_save(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.quality_report_issue(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.quality_item_dimensions_save(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.quality_report_save(uuid, uuid, jsonb) to service_role;
grant execute on function public.quality_report_issue(uuid, uuid, uuid) to service_role;
