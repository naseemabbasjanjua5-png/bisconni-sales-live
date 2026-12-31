(function () {
let LAST_MONTH_SKU_BILL = {dsr: {}, tsm: {}, area: {}};
function normName(s){
  let key = String(s==null?"":s).toUpperCase().replace(/[^A-Z0-9]/g,"");
  for(const p of ["MUHAMMAD","MOHAMMAD","MOHAMMED","MD"])
    if(key.startsWith(p) && key.length>p.length) return key.slice(p.length);
  if(key.startsWith("M") && key.length>1) return key.slice(1);
  return key;
}
const BRAND_ALIASES = {"FLO Cake":"FLO","Chai Wala Cake":"CW Plain Cake",
  "Chai Wala Biskut":"CW Plain Cake",
  "Lotus Cake":"Lotus","Zeera":"Zeera Cookies",
  "Classic Chocolate Chip Cake":"Chocolate Chip Cake"};
const canonBrand = s => BRAND_ALIASES[String(s||"").trim()] || String(s||"").trim();
function fmt(v,dec){ return Number(v||0).toLocaleString("en-US",{minimumFractionDigits:dec,maximumFractionDigits:dec}); }
const PRIORITY_BRANDS=[
  {brand:"Cake Rusk",display:"Cake Rusk",upDsr:{RT:50,PS:80},upTeam:45},
  {brand:"Day Dream",display:"Day Dream",upDsr:{RT:30,PS:80},upTeam:30},
  {brand:"Cocomo",display:"Cocomo",upDsr:{RT:90,PS:95},upTeam:90},
  {brand:"CW Plain Cake",display:"Chai Wala Cake",upDsr:{RT:30,PS:50},upTeam:30}];
function channelGroup(row){
  if(String(row[7]||"").trim().toLowerCase()==="wholesale") return "WS";
  const sp=String(row[12]||"").trim().toLowerCase();
  if(sp && !sp.includes("non-ps")) return "PS";
  return "RT";
}
function incentiveStats(data,directory,codes,day){
  const codeSet=new Set(codes);
  const names=new Set(directory.filter(r=>codeSet.has(r.dsr)).map(r=>normName(r.name)));
  const ym=day.slice(0,7);
  const mtd=data.dump.filter(r=>codeSet.has(r[1]) && r[0].slice(0,7)===ym && r[0]<=day);
  const tgt=data.target.filter(r=>names.has(r[0]));
  const uni=data.universe.filter(r=>codeSet.has(r[0]));
  const kpi=data.kpi.filter(r=>codeSet.has(r[0]));
  const chTarget={RT:0,PS:0,WS:0,TB:0};
  tgt.forEach(r=>{ chTarget.TB+=r[4]||0; chTarget.RT+=r[5]||0;
    chTarget.PS+=r[6]||0; chTarget.WS+=r[7]||0; });
  const achBy=(maxDay)=>{ const a={RT:0,PS:0,WS:0,TB:0};
    mtd.forEach(r=>{ if(r[0]<=maxDay){ const g=channelGroup(r);
      a[g]+=r[10]||0; a.TB+=r[10]||0; } }); return a; };
  const brandTarget={},brandAch={};
  tgt.forEach(r=>{ const b=canonBrand(r[3]); brandTarget[b]=(brandTarget[b]||0)+(r[4]||0); });
  mtd.forEach(r=>{ const b=canonBrand(r[8]); brandAch[b]=(brandAch[b]||0)+(r[10]||0); });
  const totalCall=kpi.reduce((a,r)=>a+(r[2]||0),0);
  const cp=totalCall?100*kpi.reduce((a,r)=>a+(r[3]||0),0)/totalCall:null;
  // SKU/Bill per channel group
  const skuBill={};
  for(const g of ["RT","PS","WS","ALL"]){
    const rows=g==="ALL"?mtd:mtd.filter(r=>channelGroup(r)===g);
    const inv=new Set(rows.map(r=>r[5])), lines=new Set(rows.map(r=>r[5]+"|"+r[9]));
    skuBill[g]=inv.size?lines.size/inv.size:null;
  }
  // Universe denominators
  const uniRT=new Set(),uniWS=new Set();
  uni.forEach(r=>{ const t=String(r[7]||"").trim().toLowerCase();
    const ch=String(r[5]||"").trim().toLowerCase();
    if(t==="wholesale"||(!t&&ch==="wholesale")) uniWS.add(r[2]); else uniRT.add(r[2]); });
  const psShops=new Set(mtd.filter(r=>channelGroup(r)==="PS").map(r=>r[3]));
  const uniDenom={RT:uniRT.size,WS:uniWS.size,PS:psShops.size,RTPS:uniRT.size};
  const upPct=(brand,group)=>{
    const shops=new Set();
    mtd.forEach(r=>{ if(canonBrand(r[8])!==canonBrand(brand)) return; const g=channelGroup(r);
      if(group==="RTPS"?(g==="RT"||g==="PS"):g===group) shops.add(r[3]); });
    const den=uniDenom[group];
    return {shops:shops.size,denom:den,pct:den?100*shops.size/den:null};
  };
  return {mtd,tgt,uni,chTarget,achBy,brandTarget,brandAch,cp,skuBill,uniDenom,upPct,day};
}
const rs=v=>"Rs "+fmt(v,0);
function pctTxt(v){ return v==null?"n/a":fmt(v,1)+"%"; }
function monthEndStatus(met,day){
  if(met) return "YES";
  const [y,m,d]=day.split("-").map(Number);
  return d>=new Date(y,m,0).getDate()?"NO":"In-progress";
}
function dsrIncentive(data,directory,code,day){
  const s=incentiveStats(data,directory,[code],day);
  const dNum=Number(day.slice(8,10)), ym=day.slice(0,7);
  const items=[];
  const week=(label,cut,req,amt)=>{
    const ach=s.achBy(ym+"-"+String(cut).padStart(2,"0"));
    const parts=[],checks=[];
    for(const g of ["RT","WS","PS"]){
      if(!s.chTarget[g]){ parts.push(g+" n/a (no target)"); continue; }
      const p=100*ach[g]/s.chTarget[g];
      parts.push(g+" "+fmt(p,1)+"%"); checks.push(p>=req[g]);
    }
    const met=checks.length>0 && checks.every(Boolean);
    const status=met?"YES":(dNum>=cut?"NO":"In-progress");
    items.push({item:label,criteria:"RT ≥"+req.RT+"%, WS ≥"+req.WS+"%, PS ≥"+req.PS+"% of channel target",
      current:parts.join(" · "),required:"by "+cut+"th",status,amount:amt,earned:met?amt:0});
  };
  week("Week 1 Incentive",8,{RT:25,WS:20,PS:15},3000);
  week("Week 2 Incentive",15,{RT:50,WS:50,PS:45},3000);
  const cpMet=s.cp!=null && s.cp>=70;
  items.push({item:"Call Productivity",criteria:"CP ≥70% (Retail & PS)",
    current:"CP (KPI % Prod Call) "+pctTxt(s.cp),required:"70%",
    status:monthEndStatus(cpMet,day),amount:5000,earned:cpMet?5000:0});
  // SKU/Bill
  const base=(typeof LAST_MONTH_SKU_BILL!=="undefined"&&LAST_MONTH_SKU_BILL.dsr[code])||{};
  const mins={RT:4.50,PS:8.00,WS:5.00},parts=[],checks=[];let noBase=false;
  for(const g of ["RT","PS","WS"]){
    if(!s.chTarget[g]){ parts.push(g+" n/a (no target)"); continue; }
    if(base[g]==null){ parts.push(g+" "+(s.skuBill[g]==null?"—":fmt(s.skuBill[g],2))+" (no baseline)"); noBase=true; continue; }
    const req=Math.max(mins[g],base[g]*1.03);
    parts.push(g+" "+(s.skuBill[g]==null?"—":fmt(s.skuBill[g],2))+" / req "+fmt(req,2));
    checks.push(s.skuBill[g]!=null && s.skuBill[g]>=req);
  }
  const skuMet=!noBase && checks.length>0 && checks.every(Boolean);
  items.push({item:"SKU/Bill",criteria:"+3% vs last month (Nov 1–9) & min RT 4.50 / PS 8.00 / WS 5.00",
    current:parts.join(" · "),required:"all applicable channels",
    status:noBase?"No baseline":monthEndStatus(skuMet,day),amount:5000,earned:skuMet?5000:0});
  for(const pb of PRIORITY_BRANDS.slice(0,3)){
    const t=s.brandTarget[pb.brand]||0,a=s.brandAch[pb.brand]||0;
    const p=t?100*a/t:null,met=p!=null&&p>=100;
    items.push({item:pb.display+" TGT vs ACH",criteria:"100% of brand target",
      current:fmt(a,1)+" / "+fmt(t,1)+" CTN ("+pctTxt(p)+")",required:"100%",
      status:monthEndStatus(met,day),amount:2000,earned:met?2000:0});
  }
  for(const pb of PRIORITY_BRANDS){
    const rt=s.upPct(pb.brand,"RT"),ps=s.upPct(pb.brand,"PS");
    const checks=[];
    if(s.chTarget.RT) checks.push(rt.pct!=null&&rt.pct>=pb.upDsr.RT);
    if(s.chTarget.PS) checks.push(ps.pct!=null&&ps.pct>=pb.upDsr.PS);
    const met=checks.length>0&&checks.every(Boolean);
    items.push({item:pb.display+" UP%",criteria:"RT ≥"+pb.upDsr.RT+"% & PS ≥"+pb.upDsr.PS+"%",
      current:"RT "+pctTxt(rt.pct)+" ("+rt.shops+"/"+rt.denom+") · PS "+pctTxt(ps.pct)+" ("+ps.shops+"/"+ps.denom+")",
      required:"RT "+pb.upDsr.RT+"% · PS "+pb.upDsr.PS+"%",
      status:monthEndStatus(met,day),amount:2000,earned:met?2000:0});
  }
  return {items,total:items.reduce((a,i)=>a+i.earned,0),stats:s};
}
function teamIncentive(data,directory,codes,day,baseline,amounts){
  // amounts: {numeric95,numeric100,cp,sku,brand,up}
  const s=incentiveStats(data,directory,codes,day);
  const items=[];
  const achPct=s.chTarget.TB?100*s.achBy(day).TB/s.chTarget.TB:null;
  const numAmt=achPct!=null&&achPct>=100?amounts.numeric100:
               achPct!=null&&achPct>=95?amounts.numeric95:0;
  items.push({item:"Numeric Increase",criteria:"95% TGT vs ACH = "+rs(amounts.numeric95)+" · 100% = "+rs(amounts.numeric100),
    current:fmt(s.achBy(day).TB,1)+" / "+fmt(s.chTarget.TB,1)+" CTN ("+pctTxt(achPct)+")",
    required:"95% / 100%",status:monthEndStatus(numAmt>0,day),
    amount:amounts.numeric100,earned:numAmt});
  const cpMet=s.cp!=null&&s.cp>=70;
  items.push({item:"Call Productivity",criteria:"CP ≥70% (Retail+PS)",
    current:"CP (KPI % Prod Call) "+pctTxt(s.cp),required:"70%",
    status:monthEndStatus(cpMet,day),amount:amounts.cp,earned:cpMet?amounts.cp:0});
  const base=baseline||{};
  const req=base.ALL==null?null:Math.max(5.00,base.ALL*1.03);
  const skuMet=req!=null&&s.skuBill.ALL!=null&&s.skuBill.ALL>=req;
  items.push({item:"SKU/Bill",criteria:"+3% vs last month (Nov 1–9) & min 5.00 (all channels)",
    current:"SKU/Bill "+(s.skuBill.ALL==null?"—":fmt(s.skuBill.ALL,2))+
      (base.ALL==null?" (no baseline)":" · last month "+fmt(base.ALL,2)),
    required:req==null?"no baseline":fmt(req,2),
    status:base.ALL==null?"No baseline":monthEndStatus(skuMet,day),
    amount:amounts.sku,earned:skuMet?amounts.sku:0});
  for(const pb of PRIORITY_BRANDS.slice(0,3)){
    const t=s.brandTarget[pb.brand]||0,a=s.brandAch[pb.brand]||0;
    const p=t?100*a/t:null,met=p!=null&&p>=100;
    items.push({item:pb.display+" TGT vs ACH",criteria:"100% of brand target",
      current:fmt(a,1)+" / "+fmt(t,1)+" CTN ("+pctTxt(p)+")",required:"100%",
      status:monthEndStatus(met,day),amount:amounts.brand,earned:met?amounts.brand:0});
  }
  for(const pb of PRIORITY_BRANDS){
    const up=s.upPct(pb.brand,"RTPS");
    const met=up.pct!=null&&up.pct>=pb.upTeam;
    items.push({item:pb.display+" UP%",criteria:"UP% (RT+PS) ≥"+pb.upTeam+"%",
      current:pctTxt(up.pct)+" ("+up.shops+"/"+up.denom+")",required:pb.upTeam+"%",
      status:monthEndStatus(met,day),amount:amounts.up,earned:met?amounts.up:0});
  }
  return {items,total:items.reduce((a,i)=>a+i.earned,0),stats:s};
}
const TSM_AMOUNTS={numeric95:3000,numeric100:5000,cp:5000,sku:5000,brand:2500,up:2500};
const ASM_AMOUNTS={numeric95:4000,numeric100:6000,cp:6000,sku:5000,brand:3000,up:3000};
window.Incentive = {setBaseline: b => { LAST_MONTH_SKU_BILL = b; }, dsr: dsrIncentive, team: teamIncentive, TSM_AMOUNTS, ASM_AMOUNTS};
})();
