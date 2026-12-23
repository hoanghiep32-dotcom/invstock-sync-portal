# Bước 6 (23/12/2026): lô TCB_FS_Q3_2026_HOSE_v001 từ BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924
# (kho fs-documents doc_id 6, 174 trang, bản quét). Đọc trực tiếp ảnh trang; số trang ghi theo trang PDF.
import json, sys
B="TCB_FS_Q3_2026_HOSE_v001"
SHA="fd82d64db310dbdbbbf8a60ae092025eeac42717fe9ad9ce26622103237b0199"
AR={"measurement_basis":"AS_REPORTED","consolidation_basis":"AS_REPORTED_PERIMETER"}
CM={"measurement_basis":"CALCULATED_MATCHED","consolidation_basis":"AS_REPORTED_PERIMETER"}
LBD="TM 9 hợp nhất TCB, cho vay khách hàng gộp gồm cho vay hoạt động ký quỹ và ứng trước tiền bán của khách hàng (54.739.638 triệu)."
LB={"loan_book_basis":"CUSTOMER_PLUS_MARGIN_ADVANCES","loan_book_definition":LBD}
rows=[]
vn=lambda n: f"{n:,}".replace(",",".")
def add(m,pt,v,unit,dims,loc,nature="REPORTED",scope="consolidated",lineage=None):
  ps={"POINT":None,"Q":"2026-07-01","YTD":"2026-01-01"}[pt]
  r={"ticker":"TCB","metric_id":m,"period_type":pt,"period_start":ps,"period_end":"2026-09-30","scope":scope,
     "value":v,"unit":unit,"dims":dims,"nature":nature,"origin":"issuer","status":"candidate","source_vintage":B,
     "source_disclosed_on":"2026-10-20","source_locator":f"BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 {SHA[:16]}…, {loc}"}
  if lineage: r["lineage"]=lineage
  rows.append(r)
t=lambda x: round(x/1000,3)  # triệu → tỷ
# Kiểm cộng bảng cân đối (trang PDF 7-8, B02a/TCTD-HN)
assert 3654739+89983337+116420534+115930+856641278+4955+178055011+3334952+12382143+57572257==1318165136
assert 52294+181660136+661390195+1733748+237047138+38957003==1120840514
assert 86752294+28653223+71681454+10237651==197324622 and 1120840514+197324622==1318165136
add("BANK_ASSETS","POINT",t(1318165136),"tỷ VND",AR,"trang PDF 7, B02a, Tổng tài sản 1.318.165.136 triệu")
add("BANK_DEPOSITS","POINT",t(661390195),"tỷ VND",AR,"trang PDF 8, B02a, TM 18 Tiền gửi của khách hàng 661.390.195 triệu")
add("BANK_INTERBANK","POINT",t(181660136),"tỷ VND",{**AR,"balance_side":"LIABILITY"},"trang PDF 8, B02a, TM 17 Tiền gửi và vay các tổ chức tài chính, các TCTD khác 181.660.136 triệu")
add("BANK_SECURITIES","POINT",t(237047138),"tỷ VND",{**AR,"balance_side":"LIABILITY"},"trang PDF 8, B02a, TM 20 Phát hành giấy tờ có giá 237.047.138 triệu")
add("BANK_EQUITY","POINT",t(197324622),"tỷ VND",AR,"trang PDF 8, B02a, Tổng vốn chủ sở hữu 197.324.622 triệu")
add("BANK_NCI","POINT",t(10237651),"tỷ VND",AR,"trang PDF 8, B02a, Lợi ích cổ đông không kiểm soát 10.237.651 triệu")
add("BANK_CHARTER_CAPITAL","POINT",t(70862404),"tỷ VND",{"measurement_basis":"AS_REPORTED"},"trang PDF 8, B02a, TM 23 Vốn điều lệ 70.862.404 triệu",scope="issuer")
# TM 9, 10 (trang PDF 47-49)
L=868473392; CL=813733754; MG=54739638; assert CL+MG==L
assert 801881801+11711263+97+138490+2103+MG==L
add("BANK_LOANS_RESEARCH","POINT",t(L),"tỷ VND",{**AR,**LB},"trang PDF 47, TM 9, tổng cho vay khách hàng gồm ký quỹ và ứng trước 868.473.392 triệu")
add("BANK_CUSTOMER_LOANS","POINT",t(CL),"tỷ VND",{**AR,"loan_book_basis":"GROSS_CUSTOMER_LOANS_EX_MARGIN"},"trang PDF 47, TM 9.1, dư nợ được phân loại không gồm ký quỹ và ứng trước 813.733.754 triệu")
LLR=11832114; assert 6062872+5763332+5910==LLR
add("BANK_LLR","POINT",t(LLR),"tỷ VND",{**AR,"loan_book_basis":"OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
   "provision_basis":"TM 10 số dư dự phòng rủi ro cho vay khách hàng: chung 6.062.872, cụ thể 5.763.332, cho vay ký quỹ và ứng trước 5.910 triệu. Tách khỏi chi phí trong kỳ.",
   "loan_book_definition":"TM 10 BCTC hợp nhất TCB. Dự phòng cho toàn bộ cho vay khách hàng theo TM 9, gồm phần dự phòng riêng cho ký quỹ và ứng trước."},
   "trang PDF 7 B02a và trang PDF 49 TM 10, Dự phòng rủi ro cho vay khách hàng 11.832.114 triệu")
RE={"industry_basis":"REAL_ESTATE_BUSINESS_AS_CLASSIFIED","loan_book_definition":"TM 9.3 TCB, dòng Hoạt động kinh doanh bất động sản thuộc Cho vay các tổ chức kinh tế; không gồm cho vay cá nhân. Tỷ trọng công bố tính trên dư nợ được phân loại 813.733.754 triệu, không gồm ký quỹ và ứng trước."}
add("BANK_RE_LOANS","POINT",t(204383644),"tỷ VND",{**AR,**RE},"trang PDF 48, TM 9.3, Hoạt động kinh doanh bất động sản 204.383.644 triệu")
add("BANK_RE_LOANS_SHARE","POINT",25.12,"%",{**AR,**RE},"trang PDF 48, TM 9.3, Hoạt động kinh doanh bất động sản 25,12%")
add("BANK_LDR_PROXY","POINT",L/661390195*100,"%",{**CM,**LB},"trang PDF 47 và 8, 868.473.392/661.390.195",nature="CALCULATED",
    lineage={"method":"tổng cho vay TM 9/tiền gửi khách hàng ×100","inputs":{"loans_research_mn":L,"deposits_mn":661390195},"denominator":661390195})
# Kết quả kinh doanh (trang PDF 10, B03a/TCTD-HN)
IS={"BANK_NII":(11700026,31985081,"Thu nhập lãi thuần"),"BANK_FEE_INCOME":(3614720,10425375,"Lãi thuần từ hoạt động dịch vụ"),
    "BANK_OPEX":(5295242,13784381,"Chi phí hoạt động (số dương)"),"BANK_PPOP":(11292473,31419389,"Lợi nhuận thuần từ hoạt động kinh doanh trước chi phí dự phòng rủi ro tín dụng"),
    "BANK_PROVISION_EXP":(917105,2504035,"Chi phí dự phòng rủi ro tín dụng (số dương)"),"BANK_PBT":(10375368,28915354,"Tổng lợi nhuận trước thuế"),
    "BANK_NPAT_PARENT":(7942932,21964072,"Lợi nhuận thuần của cổ đông của Ngân hàng")}
TOI=(16587715,45203770)
assert 23014208-1050136==21964072 and 8337286-394354==7942932
for k in (0,1): assert TOI[k]-IS["BANK_OPEX"][k]==IS["BANK_PPOP"][k] and IS["BANK_PPOP"][k]-IS["BANK_PROVISION_EXP"][k]==IS["BANK_PBT"][k]
for m,(q,y,n) in IS.items():
  d=dict(AR)
  if m=="BANK_OPEX": d["expense_basis"]="NET_OPERATING_EXPENSE_POSITIVE"
  if m=="BANK_PROVISION_EXP": d["expense_basis"]="NET_CREDIT_PROVISION_EXPENSE_POSITIVE"
  add(m,"Q",t(q),"tỷ VND",d,f"trang PDF 10, B03a, quý III/2026, {n} {vn(q)} triệu")
  add(m,"YTD",t(y),"tỷ VND",d,f"trang PDF 10, B03a, kỳ chín tháng kết thúc 30/9/2026, {n} {vn(y)} triệu")
NII=(11700026,31985081); OPX=(5295242,13784381)
for k,pt in [(0,"Q"),(1,"YTD")]:
  lbl="quý III/2026" if k==0 else "kỳ chín tháng kết thúc 30/9/2026"
  add("BANK_NONII",pt,t(TOI[k]-NII[k]),"tỷ VND",CM,f"trang PDF 10, B03a, {lbl}, Tổng thu nhập hoạt động {vn(TOI[k])} trừ Thu nhập lãi thuần {vn(NII[k])} triệu",nature="CALCULATED",
      lineage={"method":"tổng thu nhập hoạt động − thu nhập lãi thuần","inputs":{"toi_mn":TOI[k],"nii_mn":NII[k]}})
  add("BANK_CIR",pt,OPX[k]/TOI[k]*100,"%",{"measurement_basis":"CALCULATED_MATCHED"},f"trang PDF 10, B03a, {lbl}, Chi phí hoạt động {vn(OPX[k])}/Tổng thu nhập hoạt động {vn(TOI[k])} triệu",nature="CALCULATED",
      lineage={"method":"chi phí hoạt động/tổng thu nhập hoạt động ×100","inputs":{"opex_mn":OPX[k],"toi_mn":TOI[k]},"denominator":TOI[k]})
add("BANK_PROVISION_USED","YTD",t(1170823),"tỷ VND",{"geography":"ALL"},"trang PDF 49, TM 10, kỳ chín tháng 2026, Sử dụng dự phòng trong kỳ 1.170.823 triệu")
for i,r in enumerate(rows,1): r["source_obs_id"]=f"{B}-{i:02d}"
json.dump(rows,open(sys.argv[1] if len(sys.argv)>1 else "rows.json","w"),ensure_ascii=False,indent=1)
print(len(rows))
