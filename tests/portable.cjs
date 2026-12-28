// Make a test-only copy of the exact portable build. Keep the product file intact.
// A microtask-based test can be run with Chrome's headless --dump-dom, offline.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const dist = path.resolve(__dirname, "../dist");
const source = fs.readFileSync(path.join(dist, "RigTrace.html"), "utf8");

async function exercise() {
  const byId = id => document.getElementById(id);
  const check = (condition, label) => { if (!condition) throw Error(label); };
  const make = (name, width) => RigTrace.parse('<roblox><Item class="Part"><Properties>' +
    '<string name="Name">' + name + '</string>' +
    '<Vector3 name="size"><X>' + width + '</X><Y>' + width + '</Y><Z>1</Z></Vector3>' +
    '<CoordinateFrame name="CFrame"><X>0</X><Y>0</Y><Z>0</Z>' +
    '<R00>1</R00><R01>0</R01><R02>0</R02><R10>0</R10><R11>1</R11><R12>0</R12>' +
    '<R20>0</R20><R21>0</R21><R22>1</R22></CoordinateFrame></Properties></Item></roblox>');
  const before = make("Plate",4), after = make("Plate",6);
  let resolveCurrent, reads = 0;
  RigTrace.read = file => {
    reads++;
    return file.name === "new.xml" ? new Promise(resolve => { resolveCurrent = resolve; }) : before;
  };
  const current = openFile({name:"new.xml"});
  const earlier = openFile({name:"old.xml"},true);
  check(reads === 1,"queued comparison read too early");
  resolveCurrent(after);
  await Promise.all([current,earlier]);
  check(reads === 2 && byId("filename").textContent === "new.xml","current file");
  check(byId("context").textContent.includes("old.xml"),"earlier file");
  check(byId("results").textContent.includes("Size 4 × 4 × 1 studs → 6 × 6 × 1 studs"),"size change");
  byId("fit").click();
  const map = byId("canvas");
  const rgba = map.getContext("2d").getImageData(0,0,map.width,map.height).data;
  let mint = 0, amber = 0;
  for (let i=0; i<rgba.length; i+=4) {
    if (rgba[i]===101 && rgba[i+1]===232 && rgba[i+2]===193) mint++;
    if (rgba[i]===255 && rgba[i+1]===196 && rgba[i+2]===116) amber++;
  }
  check(mint>20 && amber>20,"missing box outlines after Fit");
  let png;
  HTMLCanvasElement.prototype.toBlob = function() { png = this.toDataURL(); };
  byId("png").click();
  check(png?.startsWith("data:image/png;base64,") && png.length>1000,"PNG data");
  const pending = openFile({name:"new.xml"});
  const queued = openFile({name:"ignored.xml"},true);
  byId("demo").click();
  resolveCurrent(after);
  await Promise.all([pending,queued]);
  check(reads===3 && byId("filename").textContent==="Atlas.rbxmx","demo cancels pending files");
  document.body.dataset.test = "pass";
}
if (!source.includes("</body>")) throw Error("Missing portable app body");
const test = "<script>(" + exercise.toString() +
  ")().catch(error => document.body.textContent = error.message);</script>";
fs.writeFileSync(path.join(dist,"portable-test.html"),source.replace("</body>",()=>test+"</body>"));
