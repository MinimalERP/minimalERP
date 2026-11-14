alter table public.quality_reports
  alter column party_id drop not null;

alter table public.quality_reports
  drop constraint quality_reports_source_kind_check,
  add constraint quality_reports_source_kind_check
    check (source_kind in ('sales', 'deliveryChallan', 'stockJournal'));

create or replace function private.guard_quality_report() returns trigger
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
  if not found or v_status <> 'posted' or v_base_kind not in ('sales', 'deliveryChallan', 'stockJournal') then
    perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'Choose a posted customer document or Stock Journal');
  end if;

  if v_base_kind = 'stockJournal' then
    if new.party_id is not null or coalesce(new.customer_name, '') <> '' or coalesce(new.customer_address, '') <> '' then
      perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'A Stock Journal report cannot have a customer');
    end if;
    v_line := v_content -> 'entries' -> (new.source_line_no - 1);
    if v_line is null or v_line ->> 'direction' is distinct from 'in' then
      perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'Choose an inward item line from the Stock Journal');
    end if;
  else
    if new.party_id is null or v_content ->> 'partyId' is distinct from new.party_id::text then
      perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'The customer must match the linked source document');
    end if;
    v_line := v_content -> 'lines' -> (new.source_line_no - 1);
    if v_line is null then
      perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'The selected line is no longer on the source document');
    end if;
  end if;

  v_line_item := nullif(v_line ->> 'itemId', '')::uuid;
  if v_base_kind = 'stockJournal' and v_line_item is null then
    perform private.raise_issue('QUALITY_REPORT_SOURCE_INVALID', 'The inward Stock Journal line must have an item');
  end if;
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

create or replace function public.quality_report_save(p_actor uuid, p_company uuid, p_report jsonb) returns jsonb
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
  v_party uuid := nullif(p_report ->> 'partyId', '')::uuid;
  v_source_kind text := case p_report ->> 'sourceKind'
    when 'stockJournal' then 'stockJournal'
    when 'deliveryChallan' then 'deliveryChallan'
    else 'sales'
  end;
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
      party_id = v_party,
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
      (p_report ->> 'sourceVoucherId')::uuid, v_source_kind, '', (p_report ->> 'sourceLineNo')::integer,
      v_party, v_item, btrim(p_report ->> 'batchNo'),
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
