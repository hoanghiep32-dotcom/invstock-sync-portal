-- reg_24 (23/12/2026, lệnh Founder bước 4b mục 2): mỗi mã, chỉ tiêu, loại kỳ, kỳ, phạm vi chỉ có một dòng ưu tiên, bất kể dims_key.
-- Khóa cũ lib_observations_preferred_key có dims_key nên hai dòng khác nhãn chiều vẫn có thể cùng ưu tiên; khóa mới không có dims_key.
-- Thêm cả definition_version như khóa cũ (cùng định nghĩa). Không đổi giá trị, không đổi cờ ưu tiên nào; kiểm trước không có trùng.
do $$ begin
  if exists (select 1 from invstock.lib_observations where is_preferred and status <> 'rejected'
             group by ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'::date), period_end, scope, definition_version having count(*) > 1) then
    raise exception 'duplicate preferred rows exist'; end if;
end $$;
create unique index if not exists lib_observations_one_preferred_per_series on invstock.lib_observations
  (ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'::date), period_end, scope, definition_version)
  where is_preferred and status <> 'rejected';
