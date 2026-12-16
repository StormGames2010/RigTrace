"use strict";
const $ = id => document.getElementById(id);
function el(tag, text, cls = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
const tabs = ["Findings", "Instances", "Groups", "Scripts", "Assets", "Changes"];
let report, selected, tab, baseline, changes, comparisonScope, page, entries, revision = 0;
const pageSize = 100;
const canvas = $("canvas"), ctx = canvas.getContext("2d");
let zoom = 1, dx = 0, dy = 0, points = [], drag;

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio;
  canvas.width = w*dpr;
  canvas.height = h*dpr;
  ctx.scale(dpr,dpr);
  const [u,v] = [[0,1],[2,1],[0,2]][$("plane").selectedIndex];
  const parts = report.rows.filter(r => r.position);
  points = [];
  if (!parts.length) {
    $("caption").textContent = "NO PART POSITIONS IN EXPORT";
    return;
  }
  let x0=Infinity, x1=-Infinity, y0=Infinity, y1=-Infinity;
  for (const {position:p} of parts) {
    x0 = Math.min(x0,p[u]); x1 = Math.max(x1,p[u]);
    y0 = Math.min(y0,p[v]); y1 = Math.max(y1,p[v]);
  }
  const scale = zoom * Math.min((w-74)/(x1-x0 || 1), (h-78)/(y1-y0 || 1));
  for (const r of parts) points[r.index] = [
    w/2 + dx + (r.position[u]-(x0+x1)/2)*scale,
    h/2 + dy - (r.position[v]-(y0+y1)/2)*scale
  ];
  ctx.lineWidth = parts.length > 200 ? 1 : 3;
  for (const [a,b,j] of report.edges) {
    if (!points[a] || !points[b]) continue;
    ctx.strokeStyle = [a,b,j].includes(selected) ? "#fff" : "#477971";
    ctx.beginPath(); ctx.moveTo(...points[a]); ctx.lineTo(...points[b]); ctx.stroke();
  }
  function dot(r, active) {
    const [x,y] = points[r.index], isolated = report.components[r.component].members.length === 1;
    const radius = active ? 8 : parts.length > 200 ? 2 : 6;
    ctx.beginPath(); ctx.arc(x,y,radius,0,Math.PI*2);
    ctx.fillStyle = active ? "white" : r.anchored ? "#8eb7ff" : isolated ? "#ffc474" : "#65e8c1";
    ctx.fill();
    if (active || parts.length < 200) {
      ctx.strokeStyle = active ? "#ffffff66" : "#111924";
      ctx.lineWidth = active ? 5 : 2;
      ctx.stroke();
    }
  }
  for (const r of parts) dot(r,false);
  if (points[selected]) dot(report.rows[selected],true);
  $("caption").textContent = parts.length + " POSITIONS · DRAG / SCROLL TO ZOOM";
}
function fit() { zoom = 1; dx = dy = 0; draw(); }
$("fit").onclick = $("plane").onchange = fit;
canvas.onwheel = e => {
  e.preventDefault();
  const next = Math.max(.25, Math.min(256,zoom*Math.exp(-e.deltaY*.001)));
  const x = e.offsetX-canvas.clientWidth/2, y = e.offsetY-canvas.clientHeight/2;
  dx = x-(x-dx)*next/zoom; dy = y-(y-dy)*next/zoom;
  zoom = next; draw();
};
canvas.onpointerdown = e => {
  canvas.setPointerCapture(e.pointerId);
  drag = {x:e.clientX, y:e.clientY, dx, dy};
};
canvas.onpointermove = e => {
  if (!drag) return;
  dx = drag.dx+e.clientX-drag.x; dy = drag.dy+e.clientY-drag.y; draw();
};
canvas.onpointercancel = () => {drag = null;};
canvas.onpointerup = e => {
  if (drag && Math.hypot(dx-drag.dx,dy-drag.dy)<4) {
    let pick, distance=16;
    points.forEach(([x,y],i) => {
      const d = Math.hypot(e.offsetX-x,e.offsetY-y);
      if (d < distance) {distance=d; pick=i;}
    });
    if (pick !== undefined) select(pick);
  }
  drag = null;
};
function select(i) {
  selected = i;
  const r = report.rows[i];
  $("focus").textContent = r?.path || "Select an instance";
  const desc = [];
  if (r) {
    desc.push(r.type);
    if (r.component !== undefined) desc.push("Group " + (r.component+1),
      r.anchored ? "Anchored" : "Unanchored", r.position?.map(x => +x.toFixed(3)).join(", "));
    if (r.link) desc.push(r.enabled ? "Enabled" : "Disabled", r.link.map(p => p || "Unresolved").join(" ↔ "));
    if (r.script) desc.push(r.script);
  }
  $("details").textContent = desc.filter(Boolean).join(" · ");
  for (const row of $("results").children) row.classList.toggle("active",row.dataset.index === String(i));
  draw();
}
function showPage() {
  const list = $("results");
  list.replaceChildren();
  if (!entries.length) list.append(el("div",
    tab==="Changes" && !baseline ? "Choose an earlier export with Compare with…" :
    $("filter").value || $("level").value ? "No matches for this filter." :
    tab==="Findings" ? "No findings from these checks." : "No " + tab.toLowerCase() + " found.", "empty"));
  for (const e of entries.slice(page*pageSize,(page+1)*pageSize)) {
    const row = el(e.index == null ? "div" : "button", "", "row");
    row.append(el("span",e.label,"badge "+(e.level||"")),el("b",e.path));
    if (e.detail) row.append(el("div",e.detail));
    if (e.index != null) {
      row.dataset.index = e.index;
      row.classList.toggle("active",selected===e.index);
      row.onclick = () => select(e.index);
    }
    list.append(row);
  }
  list.scrollTop = 0;
  $("prev").disabled = page===0;
  $("next").disabled = (page+1)*pageSize>=entries.length;
  $("count").textContent = entries.length+" results · Page "+(page+1)+" / "+Math.max(1,Math.ceil(entries.length/pageSize));
}
function filter() {
  const q = $("filter").value.trim().toLowerCase(), level = $("level").value;
  entries = [];
  function add(label,r,detail,priority) {
    if ((!level || priority===level) &&
        (!q || [r.path,label,detail,priority,report.rows[r.index]?.type].join(" ").toLowerCase().includes(q)))
      entries.push({label, path:r.path, index:r.index, detail, level:priority});
  }
  if (tab==="Findings") for (const f of report.findings) add(f.code,f,f.detail,f.level);
  if (tab==="Instances") for (const r of report.rows) add(r.type,r,r.component==null?"":"Group "+(r.component+1));
  if (tab==="Scripts") for (const r of report.rows) if (r.script) add(r.type,r,r.script);
  if (tab==="Assets") for (const a of report.assets) add(a.property,a,"ID "+a.id);
  if (tab==="Groups") report.components.forEach((g,i) => {
    const members = g.members.map(j => report.rows[j].path);
    if (q && members.some(m => m.toLowerCase().includes(q))) {
      for (const j of g.members) add("Group "+(i+1),report.rows[j],g.members.length+" parts · "+g.anchors.length+" anchors");
    } else add("Group "+(i+1),report.rows[g.members[0]],g.members.length+" parts · "+g.anchors.length+" anchors");
  });
  if (tab==="Changes") for (const c of changes) add(c.kind,c,c.detail,c.kind);
  page=0;
  showPage();
}
function switchTab(name) {
  tab = name;
  for (const b of $("tabs").children) b.setAttribute("aria-pressed",b.textContent===name);
  $("level").hidden = tab!=="Findings";
  $("level").value = $("filter").value = "";
  const scoped = comparisonScope?.before || comparisonScope?.after;
  const errorCount = report.findings.filter(f => f.level==="error").length;
  const noteCount = report.findings.filter(f => f.level==="note").length;
  $("context").textContent = tab==="Changes" && baseline ? "Earlier file · "+baseline+" → current file"+
    (scoped ? " · Comparing only "+scoped : " · Full paths") :
    tab==="Groups" ? "One representative per group. Search by path to find individual members." :
    tab==="Findings" ? errorCount+(errorCount===1?" error":" errors")+" · "+
    report.findings.filter(f => f.level==="review").length+" to review · "+noteCount+(noteCount===1?" note":" notes") : "";
  filter();
}
for (const name of tabs) {
  const button = el("button",name);
  button.onclick = () => switchTab(name);
  $("tabs").append(button);
}
$("filter").oninput = $("level").onchange = filter;
$("prev").onclick = () => {page--;showPage();};
$("next").onclick = () => {page++;showPage();};

function compare(old, name) {
  comparisonScope = RigTrace.matchScope(old, report);
  const prefix = comparisonScope.after;
  const lookup = new Map(report.rows.map(r => [r.path,r.index]));
  changes = RigTrace.compare(old, report, comparisonScope).map(c => ({...c,
    index:lookup.get(prefix ? prefix.slice(0,prefix.lastIndexOf("/"))+c.path : c.path)}));
  baseline = name;
  switchTab("Changes");
}
function load(current,name,demo=false) {
  report=current; baseline=null; changes=[]; comparisonScope=null;
  $("status").textContent="";
  $("filename").textContent=name;
  $("source").textContent=demo?"DEMO MODEL":"LOCAL EXPORT";
  $("stats").replaceChildren();
  for (const [key,label] of Object.entries({instances:"Instances",parts:"Parts",links:"Links",groups:"Groups",scripts:"Scripts",assetIds:"Asset IDs"})) {
    const box = el("div",label);
    box.prepend(el("b",report.totals[key].toLocaleString()));
    $("stats").append(box);
  }
  selected=undefined;
  switchTab("Findings");
  fit();
  select(report.rows.find(r => r.position && !r.anchored && report.components[r.component].members.length===1)?.index ??
    report.rows.find(r => r.position)?.index ?? 0);
}
function demo() {
  revision++;
  load(RigTrace.parse(demoXML()),"Atlas.rbxmx",true);
  compare(RigTrace.parse(demoXML(true)),"Atlas-clean.rbxmx");
  switchTab("Findings");
}
async function openFile(file,asBaseline=false) {
  if (!file) return;
  const ticket = ++revision;
  $("status").textContent="Reading export…";
  try {
    const data = await RigTrace.read(file);
    if (revision !== ticket) return;
    $("status").textContent="";
    if (asBaseline) compare(data,file.name);
    else load(data,file.name);
  } catch (e) {
    if (revision===ticket) $("status").textContent=file.name+" · "+e.message+" Previous report retained.";
  }
}
$("demo").onclick=demo;
$("open").onclick=()=>$("file").click();
$("baseline").onclick=()=>$("other").click();
for (const id of ["file","other"]) $(id).onchange=e=>{
  openFile(e.target.files[0],id==="other"); e.target.value="";
};
document.ondragover=e=>{e.preventDefault();document.body.classList.add("drop");};
document.ondragleave=e=>{if (!e.relatedTarget) document.body.classList.remove("drop");};
document.ondrop=e=>{e.preventDefault();document.body.classList.remove("drop");openFile(e.dataTransfer.files[0]);};
$("export").onclick=()=>{
  const data = baseline ? {...report,changes,comparisonScope} : report;
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  const link=el("a","");
  link.href=url; link.download="rigtrace.json"; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
};
demo();
new ResizeObserver(draw).observe(canvas);
