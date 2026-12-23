-- Hoàn tác reg_25: bỏ hàm và hai cột mới (không đụng cột cũ).
drop function if exists invstock.lib_fs_set_pages(bigint,text,int,text);
alter table invstock.lib_fs_documents drop column if exists pdf_pages, drop column if exists hose_news_id;
