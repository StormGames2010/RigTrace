"use strict";
const $ = id => document.getElementById(id);
function el(tag, text, cls = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
const tabs = ["Findings", "Instances", "Groups", "Scripts", "Assets", "Changes"];
let report, selected, tab, baseline, changes, comparisonScope, findingDelta, page, entries, revision = 0;
let pendingImport, comparisonRevision = 0;
const newOnly = el("input", "");
newOnly.type = "checkbox";
newOnly.id = "new-only";
newOnly.onchange = filter;
const geometryOnly = el("input", "");
geometryOnly.type = "checkbox";
geometryOnly.id = "geometry-only";
geometryOnly.onchange = filter;
let geometry = new Map();
const pageSize = 100;
const canvas = $("canvas"), ctx = canvas.getContext("2d");
let zoom = 1, dx = 0, dy = 0, points = [], drag;

// Project the eight corners of a box around the selected center. Both outlines
// use this center so a translation cannot hide a change in size or rotation.
function box(size, rotation) {
  if (!size || !size.every(n => n>0) ||
      RigTrace.rotationDegrees(rotation, rotation) === null) return null;
  const half = [0,1,2].map(axis => size.reduce((sum,n,k) =>
    sum + n/2 * Math.abs(rotation[3*axis+k]), 0));
  return {size,rotation,half};
}
function outline(center, bounds, scale, u, v, earlier) {
  if (!center || !bounds) return false;
  const {size,rotation} = bounds;
  const corners = [];
  for (let i=0; i<8; i++) {
    const offset = axis => size.reduce((sum,n,k) =>
      sum + (i & (1<<k) ? 1 : -1)*n*rotation[3*axis+k], 0)*scale/2;
    corners.push([center[0]+offset(u),center[1]-offset(v)]);
  }
  ctx.save();
  ctx.strokeStyle = earlier ? "#ffc474" : "#65e8c1";
  ctx.lineWidth = 2;
  if (earlier) ctx.setLineDash([4,4]);
  ctx.beginPath();
  for (let i=0; i<8; i++) for (const bit of [1,2,4]) {
    if (i & bit) continue;
    ctx.moveTo(...corners[i]);
    ctx.lineTo(...corners[i|bit]);
  }
  ctx.stroke();
  ctx.restore();
  return true;
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio;
  canvas.width = w*dpr;
  canvas.height = h*dpr;
  ctx.scale(dpr,dpr);
  const [u,v] = [[0,1],[2,1],[0,2]][$("plane").selectedIndex];
  const parts = report.rows.filter(r => r.position);
  $("png").disabled = parts.length === 0;
  $("boxes").hidden = true;
  points = [];
  if (!parts.length) {
    $("caption").textContent = "NO PART POSITIONS IN EXPORT";
    return;
  }
  let x0=Infinity, x1=-Infinity, y0=Infinity, y1=-Infinity;
  // Fit both projected boxes, including rotations. Keep this frame stable
  // when moving the selection from one changed part to another.
  for (const {position:p,index} of parts) {
    const pair = geometry.get(index);
    const rx = Math.max(pair?.now?.half[u] || 0, pair?.then?.half[u] || 0);
    const ry = Math.max(pair?.now?.half[v] || 0, pair?.then?.half[v] || 0);
    x0 = Math.min(x0,p[u]-rx); x1 = Math.max(x1,p[u]+rx);
    y0 = Math.min(y0,p[v]-ry); y1 = Math.max(y1,p[v]+ry);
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
    if (active) {
      ctx.beginPath(); ctx.arc(x,y,15,0,Math.PI*2);
      ctx.strokeStyle = "#ffffff90"; ctx.lineWidth = 1.5; ctx.stroke();
    }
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
  const change = geometry.get(selected);
  if (change && points[selected]) {
    const now = outline(points[selected],change.now,scale,u,v,false);
    const then = outline(points[selected],change.then,scale,u,v,true);
    $("boxes").hidden = !(now || then);
    $("old-box").hidden = !then;
    $("new-box").hidden = !now;
  }
  if (points[selected]) dot(report.rows[selected],true);
  if (!$("guide").hidden) {
    const hand = parts.find(r => r.name === "RightHand");
    const elbow = parts.find(r => r.name === "RightElbow");
    if (hand && elbow && report.components[hand.component].members.length === 1) {
      const [x,y]=points[hand.index], [x0,y0]=points[elbow.index];
      ctx.save();
      ctx.setLineDash([4,6]);ctx.strokeStyle="#ff8995";ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x,y);ctx.stroke();ctx.restore();
      ctx.fillStyle="#ff8995";ctx.font="bold 12px monospace";ctx.textAlign="center";
      ctx.fillText("Part1 ?",Math.max(32,Math.min(w-32,x)),Math.min(h-15,y+Math.max(38,scale*.8+16)));
    }
  }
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
      r.anchored ? "Anchored" : "Unanchored");
    if (r.position) desc.push("Position " + r.position.map(x => +x.toFixed(3)).join(", "));
    if (r.size) desc.push("Size " + r.size.join(" × ") + " studs");
    const ends = r.link || r.constraint;
    if (ends) desc.push(r.enabled ? "Enabled" : "Disabled", ends.map(p => p || "Unresolved").join(" ↔ "));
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
    tab==="Findings" && newOnly.checked ? "No new findings since the earlier export." :
    tab==="Changes" && geometryOnly.checked ? "No size or rotation changes." :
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
  $("count").textContent = entries.length+(entries.length===1?" result":" results")+" · Page "+(page+1)+" / "+Math.max(1,Math.ceil(entries.length/pageSize));
}
function filter() {
  const q = $("filter").value.trim().toLowerCase(), level = $("level").value;
  entries = [];
  function add(label,r,detail,priority) {
    if ((!level || priority===level) &&
        (!q || [r.path,label,detail,priority,report.rows[r.index]?.type].join(" ").toLowerCase().includes(q)))
      entries.push({label, path:r.path, index:r.index, detail, level:priority});
  }
  if (tab==="Findings") {
    const findings = newOnly.checked ? findingDelta.new : report.findings;
    for (const f of findings) add(f.code,f,f.detail,f.level);
  }
  if (tab==="Instances") for (const r of report.rows) add(r.type,r,r.component==null?"":"Group "+(r.component+1));
  if (tab==="Scripts") for (const r of report.rows) if (r.script) add(r.type,r,r.script);
  if (tab==="Assets") for (const a of report.assets)
    add(a.property,a,"ID "+a.id+(a.version?" · version "+a.version:""));
  if (tab==="Groups") report.components.forEach((g,i) => {
    const members = g.members.map(j => report.rows[j].path);
    if (q && members.some(m => m.toLowerCase().includes(q))) {
      for (const j of g.members) add("Group "+(i+1),report.rows[j],g.members.length+" parts · "+g.anchors.length+" anchors");
    } else add("Group "+(i+1),report.rows[g.members[0]],g.members.length+" parts · "+g.anchors.length+" anchors");
  });
  if (tab==="Changes") for (const c of changes)
    if (!geometryOnly.checked || c.geometry) add(c.kind,c,c.detail,c.kind);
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
  if (findingDelta && (tab==="Findings" || tab==="Changes")) {
    const summary = el("div",findingDelta.new.length+" new · "+findingDelta.resolved.length+" resolved","bar");
    if (tab==="Findings") {
      const label = el("label"," New only");
      label.prepend(newOnly);
      summary.append(label);
      if (scoped) $("context").append(" · Comparing only "+scoped);
    } else {
      const label = el("label"," Size or rotation ("+geometry.size+")");
      label.prepend(geometryOnly);
      summary.append(label);
    }
    $("context").append(summary);
  }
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
  findingDelta = RigTrace.compareFindings(old, report, comparisonScope);
  newOnly.checked = geometryOnly.checked = false;
  const lookup = new Map(report.rows.map(r => [r.path,r.index]));
  changes = RigTrace.compare(old, report, comparisonScope).map(c => ({...c,
    index:lookup.get(RigTrace.currentPath(c.path,comparisonScope))}));
  geometry = new Map();
  for (const {index,geometry:delta} of changes) {
    if (!delta || index == null) continue;
    const current = report.rows[index];
    geometry.set(index, {
      now:box(current.size,current.rotation),
      then:box(delta.size ? delta.size.before : current.size,
        delta.rotation ? delta.rotation.before : current.rotation)
    });
  }
  baseline = name;
  switchTab("Changes");
  draw();
}
function load(current,name,demo=false) {
  $("guide").hidden = !demo;
  report=current; baseline=null; changes=[]; comparisonScope=null;
  findingDelta=null; newOnly.checked=geometryOnly.checked=false; geometry.clear();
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
function demo(repaired=false) {
  revision++;
  pendingImport = null;
  $("lesson").textContent = repaired ? "The hand is connected again." : "Why is the right hand loose?";
  $("hint").textContent = repaired ? "The wrist is connected and the extra script is gone. Open Changes to see the 90° turn and new size." :
    "Follow the dashed line to the missing wrist joint. Compare the hand outlines, then switch versions.";
  $("toggle-demo").textContent = repaired ? "Show broken rig" : "Show repaired rig";
  $("toggle-demo").onclick = () => demo(!repaired);
  load(RigTrace.parse(demoXML(repaired)),repaired?"Atlas-clean.rbxmx":"Atlas.rbxmx",true);
  compare(RigTrace.parse(demoXML(!repaired)),repaired?"Atlas.rbxmx":"Atlas-clean.rbxmx");
  switchTab("Findings");
  select(report.rows.find(r => r.name === "RightHand").index);
}
async function readCurrent(file,ticket) {
  try {
    const data = await RigTrace.read(file);
    if (revision !== ticket) return false;
    load(data,file.name);
    return true;
  } catch (e) {
    if (revision===ticket) $("status").textContent=file.name+" · "+e.message+" Previous report retained.";
    return false;
  }
}
async function openFile(file,asBaseline=false) {
  if (!file) return;
  $("status").textContent="Reading export…";
  if (!asBaseline) {
    const ticket = ++revision;
    pendingImport = readCurrent(file,ticket);
    await pendingImport;
    if (revision===ticket) pendingImport = null;
    return;
  }
  // A comparison belongs to the current import, even while that file is
  // still being read. Never fall back to an older model if the import fails.
  const ticket = revision, request = ++comparisonRevision;
  const active = () => revision===ticket && comparisonRevision===request;
  if (pendingImport && !(await pendingImport)) return;
  if (!active()) return;
  $("status").textContent="Reading export…";
  try {
    const data = await RigTrace.read(file);
    if (!active()) return;
    compare(data,file.name);
    $("status").textContent="";
  } catch (e) {
    if (active()) $("status").textContent=file.name+" · "+e.message+" Previous report retained.";
  }
}
$("demo").onclick=()=>demo();
$("open").onclick=()=>$("file").click();
$("baseline").onclick=()=>$("other").click();
for (const id of ["file","other"]) $(id).onchange=e=>{
  openFile(e.target.files[0],id==="other"); e.target.value="";
};
document.ondragover=e=>{e.preventDefault();document.body.classList.add("drop");};
document.ondragleave=e=>{if (!e.relatedTarget) document.body.classList.remove("drop");};
document.ondrop=e=>{e.preventDefault();document.body.classList.remove("drop");openFile(e.dataTransfer.files[0]);};
function download(blob,name) {
  if (!blob) { $("status").textContent="Download could not be created.";return; }
  const url=URL.createObjectURL(blob);
  const link=el("a","");
  link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const largeReport = "Report exceeds 32 MiB even without indentation. Export a smaller model for tools with a 32 MiB limit.";
$("export").onclick=()=>{
  const data = baseline ? {...report,changes,comparisonScope,findingDelta} : report;
  const blob = RigTrace.reportBlob(data);
  const status = $("status");
  if (blob.size > RigTrace.reportLimit) status.textContent = largeReport;
  else if (status.textContent === largeReport) status.textContent = "";
  download(blob,"rigtrace.json");
};
$("png").onclick=()=>{
  const out=document.createElement("canvas"), c=out.getContext("2d");
  const scale=canvas.width/canvas.clientWidth;
  out.width=canvas.width; out.height=canvas.height+Math.round(48*scale);
  c.fillStyle="#10141d";c.fillRect(0,0,out.width,out.height);
  c.drawImage(canvas,0,0);
  c.scale(scale,scale);
  c.fillStyle="#65e8c1";c.font="bold 13px monospace";
  c.fillText("RigTrace  /  "+$("plane").value+"  /  "+report.totals.parts+" parts",16,canvas.clientHeight+26);
  out.toBlob(blob=>download(blob,"rigtrace-map.png"));
};
demo();
new ResizeObserver(draw).observe(canvas);
