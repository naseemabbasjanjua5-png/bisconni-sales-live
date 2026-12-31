(function () {
async function loadSheetJS() { return window.XLSX; }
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
function headerMap(headers){
  const map={};
  headers.forEach((h,i)=>{ const k=String(h==null?"":h).trim().toLowerCase().replace(/\s+/g," ");
    if(k && !(k in map)) map[k]=i; });
  return map;
}
function colIdx(map,names){ for(const n of names){ const k=n.toLowerCase();
  if(k in map) return map[k]; } return -1; }
const cell=(row,i)=> i<0||row[i]==null ? "" : row[i];
function toISODate(v){
  if(v==null||v==="") return "";
  if(v instanceof Date && !isNaN(v)) return v.getFullYear()+"-"+String(v.getMonth()+1).padStart(2,"0")+"-"+String(v.getDate()).padStart(2,"0");
  if(typeof v==="number" && v>20000 && v<80000){ const d=new Date(Date.UTC(1899,11,30)+Math.floor(v)*864e5);
    return d.toISOString().slice(0,10); }
  const s=String(v).trim();
  let m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if(m) return m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");
  m=s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if(m){ let y=m[3]; if(y.length===2)y="20"+y; return y+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0"); }
  const d=new Date(s); return isNaN(d)?"":toISODate(d);
}
function cleanCode(s){ const v=String(s==null?"":s).trim().toUpperCase();
  return (v===""||v==="NAN"||v==="NONE") ? "" : v; }
function num(v){ if(typeof v==="number") return isFinite(v)?v:0;
  const n=parseFloat(String(v==null?"":v).replace(/[^0-9.\-]/g,"")); return isFinite(n)?n:0; }
function parseHours(v){
  const s=String(v==null?"":v).trim();
  const m=s.match(/^(\d{1,2}):(\d{2})/); if(m) return Number(m[1])+Number(m[2])/60;
  return num(s);
}
function fixUniverseRow(r){
  if(!r[0] && String(r[6]||"").trim().toUpperCase()==="KHANQAH DOGRA"){
    const c=[...r]; c[0]="D0499OB1"; c[1]="M NADEEM"; return c;
  }
  return r;
}
function stdDump(headers,rows){
  const m=headerMap(headers);
  const ix={date:colIdx(m,["Date"]),dsr:colIdx(m,["Order Booker Code"]),
    name:colIdx(m,["Order Booker Name"]),shop:colIdx(m,["Outlet Code"]),
    shopName:colIdx(m,["Outlet Name"]),inv:colIdx(m,["Invoice Number"]),
    pjp:colIdx(m,["PJP Name"]),ch:colIdx(m,["Channel"]),brand:colIdx(m,["Brand"]),
    sku:colIdx(m,["SKU Name","Master SKU"]),ctn:colIdx(m,["Sales CTN"]),
    val:colIdx(m,["Net Sales","Net Amount"]),sp:colIdx(m,["Store Perfect"]),
    dist:colIdx(m,["Distributor Name"])};
  const out=[];
  for(const r of rows){
    const shop=String(cell(r,ix.shop)).trim(), date=toISODate(cell(r,ix.date));
    if(!shop||!date) continue;
    out.push([date,cleanCode(cell(r,ix.dsr)),String(cell(r,ix.name)).trim(),shop,
      String(cell(r,ix.shopName)).trim(),String(cell(r,ix.inv)).trim(),
      String(cell(r,ix.pjp)).trim(),String(cell(r,ix.ch)).trim(),
      canonBrand(cell(r,ix.brand)),String(cell(r,ix.sku)).trim(),
      num(cell(r,ix.ctn)),num(cell(r,ix.val)),String(cell(r,ix.sp)).trim(),
      String(cell(r,ix.dist)).trim()]);
  }
  return out;
}
function stdUniverse(headers,rows){
  const m=headerMap(headers);
  const ix={dsr:colIdx(m,["Order Booker Code"]),name:colIdx(m,["Order Booker Name"]),
    shop:colIdx(m,["Store Code"]),shopName:colIdx(m,["Store Name"]),
    pjp:colIdx(m,["PJP Name"]),ch:colIdx(m,["Channel Name","Channel Type"]),
    town:colIdx(m,["TOWN","Town Name"]),status:colIdx(m,["Status"]),
    chType:colIdx(m,["Channel Type"]),dist:colIdx(m,["Distributor Name"])};
  const seen=new Set(), out=[];
  for(const r of rows){
    const shop=String(cell(r,ix.shop)).trim(); if(!shop||seen.has(shop)) continue;
    if(/in-?active/i.test(String(cell(r,ix.status)))) continue;
    seen.add(shop);
    out.push(fixUniverseRow([cleanCode(cell(r,ix.dsr)),String(cell(r,ix.name)).trim(),shop,
      String(cell(r,ix.shopName)).trim(),String(cell(r,ix.pjp)).trim(),
      String(cell(r,ix.ch)).trim(),String(cell(r,ix.town)).trim(),
      String(cell(r,ix.chType)).trim(),String(cell(r,ix.dist)).trim()]));
  }
  return out;
}
function stdTarget(headers,rows){
  const m=headerMap(headers);
  let tb=colIdx(m,["Total Businuess TB","Total Business TB","TB"]);
  if(tb<0) tb=headers.findIndex(h=>String(h||"").trim().toUpperCase().endsWith("TB"));
  const chCol=(names,suffix)=>{ let i=colIdx(m,names);
    if(i<0) i=headers.findIndex(h=>String(h||"").trim().toUpperCase().endsWith(suffix)); return i; };
  const ix={name:colIdx(m,["DSR Name"]),tsm:colIdx(m,["TSM Name"]),
    brand:colIdx(m,["Brands","Brand"]),
    rt:chCol(["Retail RT"],"RT"),ps:chCol(["Perfect Store PS"],"PS"),
    ws:chCol(["Wholesale WS"],"WS")};
  const agg=new Map();
  for(const r of rows){
    const name=String(cell(r,ix.name)).trim(), key=normName(name); if(!key) continue;
    const brand=canonBrand(cell(r,ix.brand)), tsm=String(cell(r,ix.tsm)).trim();
    const k=key+"|"+brand+"|"+tsm;
    if(!agg.has(k)) agg.set(k,[key,name,tsm,brand,0,0,0,0]);
    const a=agg.get(k);
    a[4]+= tb<0?0:num(r[tb]);
    a[5]+= ix.rt<0?0:num(r[ix.rt]); a[6]+= ix.ps<0?0:num(r[ix.ps]);
    a[7]+= ix.ws<0?0:num(r[ix.ws]);
  }
  return [...agg.values()];
}
function stdPenetration(rows){
  const out=[];
  for(const r of rows){
    if(r.length<24 || !/^\d+$/.test(String(r[0]).trim())) continue;
    const nameCell=String(r[3]||""), mm=nameCell.match(/\[([^\]]+)\]/);
    out.push([cleanCode(mm?mm[1]:""),
      nameCell.replace(/\s*\[[^\]]*\]\s*$/,"").trim(), num(r[4]), num(r[5])]);
  }
  return out;
}
function stdKpi(rows){
  const out=[];
  for(const r of rows){
    if(r.length<16 || !/^D\d+OB\d+$/i.test(String(r[1]).trim())) continue;
    out.push([cleanCode(r[1]),String(r[0]||"").trim(),num(r[10]),num(r[11])]);
  }
  return out;
}
function stdFieldtime(headers,rows){
  const m=headerMap(headers);
  let ix={dsr:colIdx(m,["Order-Booker Code","Order Booker Code","AppUser Code","DSR Code","User Code","Code"]),
    name:colIdx(m,["Order-Booker Name","Order Booker Name","AppUser Name","DSR Name","User Name","Name"]),
    hrs:colIdx(m,["Infield Time","In Field Time","Field Time"]),
    date:colIdx(m,["Visit Date","Date"])};
  if(ix.hrs<0) headers.forEach((h,i)=>{ if(ix.hrs<0 && /infield|field time/i.test(String(h||""))) ix.hrs=i; });
  const out=[];
  for(const r of rows){
    let code=cleanCode(cell(r,ix.dsr)), name=String(cell(r,ix.name)).trim();
    if(!/^D\d+OB\d+$/.test(code)){           // code may sit inside a name cell
      const mm=r.map(c=>String(c||"")).join(" ").match(/D\d+OB\d+/i);
      if(mm) code=cleanCode(mm[0]);
    }
    const hrs=ix.hrs<0?0:parseHours(r[ix.hrs]);
    if((code||name) && hrs>0) out.push([code,name,hrs,toISODate(cell(r,ix.date))]);
  }
  return out;
}
function standardise(key,parsed){
  if(key==="dump") return stdDump(parsed.headers,parsed.rows);
  if(key==="universe") return stdUniverse(parsed.headers,parsed.rows);
  if(key==="target") return stdTarget(parsed.headers,parsed.rows);
  if(key==="penetration") return stdPenetration(parsed.rows);
  if(key==="kpi") return stdKpi(parsed.rows);
  if(key==="fieldtime") return stdFieldtime(parsed.headers,parsed.rows);
  return [];
}
function parseHtmlTables(text){
  const doc=new DOMParser().parseFromString(text,"text/html");
  const tables=[...doc.querySelectorAll("table")].map(t=>{
    const rows=[...t.querySelectorAll("tr")].map(tr=>
      [...tr.querySelectorAll("th,td")].map(c=>c.textContent.trim()));
    const thead=t.querySelector("thead");
    const headers=thead?[...thead.querySelectorAll("th,td")].map(c=>c.textContent.trim()):[];
    return {rows,headers,score:rows.length*(rows[0]?rows[0].length:0)};
  }).filter(t=>t.rows.length);
  if(!tables.length) throw new Error("No table found in this file.");
  return tables.sort((a,b)=>b.score-a.score)[0];
}
async function readUpload(file){
  const ext=(file.name.split(".").pop()||"").toLowerCase();
  if(ext==="xls"){
    const text=await file.text();
    if(/<table/i.test(text)) return parseHtmlTables(text);
  }
  if(!(await loadSheetJS().catch(()=>false)))
    throw new Error("Excel reader could not load. Check internet and try again.");
  const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true});
  let sheets=wb.SheetNames.filter(s=>s.trim().toLowerCase()!=="filters");
  if(!sheets.length) sheets=wb.SheetNames;
  const named=sheets.find(s=>/dump|universe|sheet/i.test(s));
  const ws=wb.Sheets[named||sheets[0]];
  const rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:""});
  // Some FMO files carry a label row above the real header (HR_Target_Dec-26).
  const known=["dsr name","order booker code","outlet code","store code","date"];
  for(let i=0;i<Math.min(5,rows.length);i++){
    const cells=rows[i].map(c=>String(c||"").trim().toLowerCase());
    if(cells.some(c=>known.includes(c)))
      return {headers:rows[i].map(c=>String(c||"").trim()),rows:rows.slice(i+1)};
  }
  return {headers:rows[0]||[],rows:rows.slice(1)};
}
window.Uploads = {standardise, readUpload};
})();
