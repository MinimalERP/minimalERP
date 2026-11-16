-- Vendor quotations are read as line item proposals for a customer quotation.
alter table public.inbox_items drop constraint if exists inbox_items_kind_check;
alter table public.inbox_items
  add constraint inbox_items_kind_check
  check (kind in ('salesOrder', 'sales', 'purchase', 'receipt', 'payment', 'quotation'));
