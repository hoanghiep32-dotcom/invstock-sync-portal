import json, sys
B="MBB_FS_Q3_2026_HOSE_v001"
SHA="bd5b2bad6c4c0669f16e9673c9a076d100fa6eb51bc7085bf66db89053d618ce"
AR={"measurement_basis":"AS_REPORTED","consolidation_basis":"AS_REPORTED_PERIMETER"}
CM={"measurement_basis":"CALCULATED_MATCHED","consolidation_basis":"AS_REPORTED_PERIMETER"}
LBD="III.5 hợp nhất, cho vay khách hàng gộp cộng margin và ứng trước MBS. Bao gồm Việt Nam và nước ngoài."
LB={"loan_book_basis":"CUSTOMER_PLUS_MARGIN_ADVANCES","loan_book_definition":LBD}
rows=[]
vn=lambda n: f"{n:,}".replace(",",".")
def add(m,pt,v,unit,dims,loc,nature="REPORTED",scope="consolidated",lineage=None):
  ps={"POINT":None,"Q":"2026-07-01","YTD":"2026-01-01"}[pt]
  r={"ticker":"MBB","metric_id":m,"period_type":pt,"period_start":ps,"period_end":"2026-09-30","scope":scope,
     "value":v,"unit":unit,"dims":dims,"nature":nature,"origin":"issuer","status":"candidate","source_vintage":B,
     "source_disclosed_on":"2026-10-30","source_locator":f"BCTC hợp nhất Q3/2026 MB, bản HOSE tin 2510179, SHA-256 {SHA[:16]}…, {loc}"}
  if lineage: r["lineage"]=lineage
  rows.append(r)
t=lambda x: round(x/1000,3)  # triệu → tỷ
# Bảng cân đối 30/09/2026 (trang PDF 3-4, B02a)
add("BANK_ASSETS","POINT",t(1837857452),"tỷ VND",AR,"trang PDF 3, B02a, Tổng tài sản Có 1.837.857.452 triệu")
add("BANK_DEPOSITS","POINT",t(993988042),"tỷ VND",AR,"trang PDF 4, B02a, III.17 Tiền gửi của khách hàng 993.988.042 triệu")
add("BANK_INTERBANK","POINT",t(265848000),"tỷ VND",{**AR,"balance_side":"LIABILITY"},"trang PDF 4, B02a, III.16 Tiền gửi và vay các TCTD khác 265.848.000 triệu")
add("BANK_SECURITIES","POINT",t(302399200),"tỷ VND",{**AR,"balance_side":"LIABILITY"},"trang PDF 4, B02a, III.20 Phát hành giấy tờ có giá 302.399.200 triệu")
add("BANK_EQUITY","POINT",t(164141608),"tỷ VND",AR,"trang PDF 4, B02a, Tổng vốn chủ sở hữu 164.141.608 triệu")
add("BANK_NCI","POINT",t(7124845),"tỷ VND",AR,"trang PDF 4, B02a, Lợi ích của cổ đông không kiểm soát 7.124.845 triệu")
add("BANK_CHARTER_CAPITAL","POINT",t(100687499),"tỷ VND",{"measurement_basis":"AS_REPORTED"},"trang PDF 4, B02a, III.22 Vốn điều lệ 100.687.499 triệu",scope="issuer")
# Thuyết minh III.5, III.6 (trang PDF 31, 33, 34)
L=1288128443; G=[1249640585,17013532,7230947,4778315,9465064]; assert sum(G)==L
add("BANK_LOANS_RESEARCH","POINT",t(L),"tỷ VND",{**AR,**LB},"trang PDF 31, III.5, tổng cho vay khách hàng gồm margin và ứng trước MBS 1.288.128.443 triệu")
add("BANK_CUSTOMER_LOANS","POINT",t(1271432824),"tỷ VND",{**AR,"loan_book_basis":"GROSS_CUSTOMER_LOANS_EX_MARGIN"},"trang PDF 31, III.5, dư nợ cho vay không gồm margin và ứng trước MBS 1.271.432.824 triệu")
CB="Phân tích chất lượng nợ cho vay theo III.5 của MB"
for i,n in [(1,"Nợ cần chú ý"),(2,"Nợ dưới tiêu chuẩn"),(3,"Nợ nghi ngờ"),(4,"Nợ có khả năng mất vốn")]:
  add(f"BANK_GROUP{i+1}_AMT","POINT",t(G[i]),"tỷ VND",{**AR,**LB,"classification_basis":CB},f"trang PDF 31, III.5 chất lượng nợ, {n} {vn(G[i])} triệu")
LLR=18181887
add("BANK_LLR","POINT",t(LLR),"tỷ VND",{**AR,"loan_book_basis":"OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
   "provision_basis":"III.6 số dư dự phòng cho vay khách hàng chung và cụ thể trong và ngoài nước. Tách khỏi chi phí trong kỳ.",
   "loan_book_definition":"III.6 BCTC hợp nhất MB. Dự phòng cho vay khách hàng theo thuyết minh, không tự suy mức dự phòng đối với ký quỹ và ứng trước MBS."},
   "trang PDF 3 B02a và trang PDF 34 III.6, Dự phòng rủi ro cho vay khách hàng 18.181.887 triệu")
RE={"industry_basis":"REAL_ESTATE_BUSINESS_AS_CLASSIFIED","loan_book_definition":LBD}
add("BANK_RE_LOANS","POINT",t(179755906),"tỷ VND",{**AR,**RE},"trang PDF 33, III.5 theo ngành, Hoạt động kinh doanh Bất động sản 179.755.906 triệu")
add("BANK_RE_LOANS_SHARE","POINT",13.95,"%",{**AR,**RE},"trang PDF 33, III.5 theo ngành, Hoạt động kinh doanh Bất động sản 13,95%")
NPL=sum(G[2:])
def calc(m,v,inp,meth,den,dims,loc):
  add(m,"POINT",v,"%",dims,loc,nature="CALCULATED",lineage={"method":meth,"inputs":inp,"denominator":den})
inL={"loans_research_mn":L}
calc("BANK_NPL_RESEARCH",NPL/L*100,{"group3_mn":G[2],"group4_mn":G[3],"group5_mn":G[4],**inL},"(nhóm 3+4+5)/tổng cho vay III.5 ×100",L,{**CM,**LB},"trang PDF 31, III.5, (7.230.947+4.778.315+9.465.064)/1.288.128.443")
calc("BANK_GROUP2_RESEARCH",G[1]/L*100,{"group2_mn":G[1],**inL},"nhóm 2/tổng cho vay III.5 ×100",L,{**CM,**LB},"trang PDF 31, III.5, 17.013.532/1.288.128.443")
calc("BANK_COVERAGE_RESEARCH",LLR/NPL*100,{"llr_mn":LLR,"npl_mn":NPL},"dự phòng cho vay khách hàng/(nhóm 3+4+5) ×100",NPL,{**CM,**LB},"trang PDF 31 và 34, 18.181.887/21.474.326")
calc("BANK_LDR_PROXY",L/993988042*100,{**inL,"deposits_mn":993988042},"tổng cho vay III.5/tiền gửi khách hàng ×100",993988042,{**CM,**LB},"trang PDF 31 và 4, 1.288.128.443/993.988.042")
# Kết quả kinh doanh (trang PDF 6, B03a): quý III và lũy kế 9 tháng
IS={"BANK_NII":(17835974,49642745,"Thu nhập lãi thuần"),"BANK_FEE_INCOME":(1677762,5192181,"Lãi thuần từ hoạt động dịch vụ"),
    "BANK_OPEX":(5520053,15494414,"Tổng chi phí hoạt động (số dương)"),"BANK_PPOP":(15571390,43461549,"Lợi nhuận thuần trước chi phí dự phòng"),
    "BANK_PROVISION_EXP":(5241290,12943191,"Chi phí dự phòng rủi ro (số dương)"),"BANK_PBT":(10330100,30518358,"Tổng lợi nhuận trước thuế"),
    "BANK_NPAT_PARENT":(8039497,23784072,"Lợi nhuận sau thuế của ngân hàng")}
for m,(q,y,n) in IS.items():
  d=dict(AR)
  if m=="BANK_OPEX": d["expense_basis"]="NET_OPERATING_EXPENSE_POSITIVE"
  if m=="BANK_PROVISION_EXP": d["expense_basis"]="NET_CREDIT_PROVISION_EXPENSE_POSITIVE"
  add(m,"Q",t(q),"tỷ VND",d,f"trang PDF 6, B03a, quý III/2026, {n} {vn(q)} triệu")
  add(m,"YTD",t(y),"tỷ VND",d,f"trang PDF 6, B03a, lũy kế 9 tháng 2026, {n} {vn(y)} triệu")
TOI=(21091443,58955963); NII=(17835974,49642745); OPX=(5520053,15494414)
for k,pt in [(0,"Q"),(1,"YTD")]:
  lbl="quý III/2026" if k==0 else "lũy kế 9 tháng 2026"
  add("BANK_NONII",pt,t(TOI[k]-NII[k]),"tỷ VND",CM,f"trang PDF 6, B03a, {lbl}, tổng thu nhập hoạt động {vn(TOI[k])} trừ thu nhập lãi thuần {vn(NII[k])} triệu",nature="CALCULATED",
      lineage={"method":"tổng thu nhập hoạt động − thu nhập lãi thuần","inputs":{"toi_mn":TOI[k],"nii_mn":NII[k]}})
  add("BANK_CIR",pt,OPX[k]/TOI[k]*100,"%",{"measurement_basis":"CALCULATED_MATCHED"},f"trang PDF 6, B03a, {lbl}, chi phí hoạt động {vn(OPX[k])}/tổng thu nhập hoạt động {vn(TOI[k])} triệu",nature="CALCULATED",
      lineage={"method":"tổng chi phí hoạt động/tổng thu nhập hoạt động ×100","inputs":{"opex_mn":OPX[k],"toi_mn":TOI[k]},"denominator":TOI[k]})
add("BANK_PROVISION_USED","YTD",t(7877179),"tỷ VND",{"geography":"ALL"},"trang PDF 34, III.6 (i), 9 tháng 2026, Sử dụng quỹ tổng cộng 7.877.179 triệu")
for i,r in enumerate(rows,1): r["source_obs_id"]=f"{B}-{i:02d}"
json.dump(rows,open(sys.argv[1] if len(sys.argv)>1 else "rows.json","w"),ensure_ascii=False)
print(len(rows))
