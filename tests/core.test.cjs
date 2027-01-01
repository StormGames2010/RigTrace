const test = require("node:test");
const assert = require("node:assert/strict");
const {analyze, compare, compareFindings, matchScope, currentPath, rotationDegrees} = require("../src/analyze.js").RigTrace;
const item = (type,name,parent=-1,props={}) => ({type,name,id:name,parent,...props});
const a=item("Part","A"), b=item("MeshPart","B");
const joint=(p,q,opts={})=>item("Motor6D","Joint",-1,{refs:{Part0:p,Part1:q},...opts});
const codes=r=>r.findings.map(f=>f.code);

test("report downloads compact only above the UTF-8 byte limit and never discard data",async()=>{
  const {reportBlob} = require("../src/analyze.js").RigTrace;
  const report = analyze([item("Script","Übung",-1,{source:"-- private"})]);
  const formatted = JSON.stringify(report,null,2);
  const size = Buffer.byteLength(formatted);
  assert.ok(formatted.length < size);
  const atLimit = reportBlob(report,size);
  assert.equal(atLimit.type,"application/json");
  assert.equal(await atLimit.text(),formatted);
  for (const limit of [size-1,1]) {
    const blob = reportBlob(report,limit);
    const text = await blob.text();
    assert.equal(text,JSON.stringify(report));
    assert.ok(!text.includes("-- private"));
  }
});

test("asset version changes are distinct from ID changes and missing pins",()=>{
  const sound=version=>analyze([item("Sound","Bell",-1,{assets:[
    {property:"SoundId",id:"9007199254740993",...(version ? {version} : {})}
  ]})]);
  const v2=sound("2"),v3=sound("3");
  assert.deepEqual(compare(v2,sound("2")),[]);
  assert.match(compare(v2,v3)[0].detail,/assets .*version 2.*version 3/);
  assert.match(compare(v2,sound())[0].detail,/version 2/);
  assert.match(compare(sound(),v3)[0].detail,/version 3/);
  assert.equal(v3.totals.assetIds,1);
});

test("valid joints connect parts across sibling containers",()=>{
  const report=analyze([a,b,joint("A","B")]);
  assert.equal(report.totals.groups,1);
  assert.deepEqual(report.edges,[[0,1,2]]);
  assert.deepEqual(codes(report),[]);
});
test("disabled links leave islands",()=>{
  const report=analyze([a,b,joint("A","B",{disabled:true})]);
  assert.equal(report.totals.groups,2);
  assert.deepEqual(codes(report),["LOOSE_PART","LOOSE_PART"]);
});
test("missing and self references never join parts",()=>{
  assert.equal(codes(analyze([a,b,joint("A","null")]))[0],"BROKEN_LINK");
  assert.equal(codes(analyze([a,b,joint("A","A")]))[0],"SELF_LINK");
});
test("ambiguous IDs never silently resolve",()=>{
  const r=analyze([a,b,{...b,name:"C"},joint("A","B")]);
  assert.equal(r.totals.links,0);
  assert.deepEqual(codes(r).slice(0,2),["DUPLICATE_ID","BROKEN_LINK"]);
});
test("cycles and multiple anchors",()=>{
  const r=analyze([{...a,anchored:true},{...b,anchored:true},joint("A","B"),
    {...joint("B","A"),name:"Extra",id:"J2"}]);
  assert.deepEqual(codes(r),["MULTIPLE_ANCHORS"]);
});
test("anchor findings keep the same anchor when sibling order changes",()=>{
  const first={...a,anchored:true}, second={...b,anchored:true};
  const free=item("Part","0");
  const links=[joint("A","B"),joint("0","B",{name:"Other",id:"Other"})];
  const before=analyze([free,second,first,...links]);
  const after=analyze([first,second,free,...links]);
  assert.equal(before.findings[0].path,"/A");
  assert.equal(before.findings[0].index,2);
  assert.deepEqual(compareFindings(before,after),{new:[],resolved:[]});
});
test("attachment constraints follow bones to owning parts",()=>{
  const r=analyze([a,b,item("Bone","Palm",0),item("Attachment","Grip",2),
    item("Attachment","Handle",1),item("RigidConstraint","Hold",-1,
      {refs:{Attachment0:"Grip",Attachment1:"Handle"}})]);
  assert.deepEqual(r.edges,[[0,1,5]]);
});
test("moving constraints explain a loose part without joining groups",()=>{
  const wheel=(props={},end="Hub")=>analyze([{...a,anchored:true},b,item("Attachment","Axle",0),
    item("Attachment","Hub",1),item("HingeConstraint","Hinge",-1,{refs:{Attachment0:"Axle",Attachment1:end},...props})]);
  const held=wheel();
  assert.equal(held.totals.groups,2);
  assert.equal(held.totals.links,0);
  assert.deepEqual(held.findings.map(f=>[f.code,f.level,f.path]),[["LOOSE_PART","note","/B"]]);
  assert.match(held.findings[0].detail,/HingeConstraint/);
  for (const r of [wheel({disabled:true}),wheel({},"null"),wheel({},"Axle")])
    assert.deepEqual(r.findings.map(f=>[f.code,f.level]),[["LOOSE_PART","review"]]);
  assert.deepEqual(compare(held,wheel({},"null")).map(c=>c.path),["/Hinge"]);
});
test("sibling suffixes cannot collide with literal names",()=>{
  const r=analyze([a,{...a,id:"2"},item("Part","A#2"),item("Part","A/B")]);
  assert.equal(new Set(r.rows.map(x=>x.path)).size,4);
  assert.ok(codes(r).includes("DUPLICATE_NAME"));
});
test("renumbering referents produces no diff",()=>{
  assert.deepEqual(compare(analyze([a,b,joint("A","B")]),
    analyze([{...a,id:"4"},{...b,id:"8"},joint("4","8")])),[]);
});
test("changes include links, anchor state, and content IDs",()=>{
  const old=analyze([a,b,joint("A","B")]);
  const next=analyze([{...a,anchored:true,assets:[{property:"MeshId",id:"24"}]},b,joint("B","A")]);
  assert.equal(compare(old,next).length,2);
  assert.equal(next.totals.assetIds,1);
});
test("resizing a mesh without moving it reports only size",()=>{
  const mesh=size=>analyze([{...b,position:[1,2,3],size}]);
  const before=mesh([2,4,6]);
  assert.deepEqual(compare(before,mesh([2,4,6])),[]);
  assert.deepEqual(compare(before,mesh([2,5,6])),[
    {kind:"changed",path:"/B",detail:"Size 2 × 4 × 6 studs → 2 × 5 × 6 studs",
      geometry:{size:{before:[2,4,6],after:[2,5,6]}}}
  ]);
});
test("rotating a part in place reports only rotation",()=>{
  const part=rotation=>analyze([{...a,position:[0,0,0],size:[2,2,2],rotation}]);
  const before=part([1,0,0,0,1,0,0,0,1]);
  const after=part([0,-1,0,1,0,0,0,0,1]);
  assert.deepEqual(compare(before,after),[
    {kind:"changed",path:"/A",detail:"Rotation 90°",
      geometry:{rotation:{before:[1,0,0,0,1,0,0,0,1],after:[0,-1,0,1,0,0,0,0,1]}}}
  ]);
});
const identity=[1,0,0,0,1,0,0,0,1];
test("rotationDegrees measures relative rotation, including turns about different axes",()=>{
  const z90=[0,-1,0,1,0,0,0,0,1], x90=[1,0,0,0,0,-1,0,1,0];
  assert.equal(rotationDegrees(z90,[...z90]),0);
  assert.equal(rotationDegrees(identity,z90),90);
  assert.equal(rotationDegrees(identity,[-1,0,0,0,-1,0,0,0,1]),180);
  assert.ok(Math.abs(rotationDegrees(z90,x90)-120)<1e-9);
  const c=0.7071068;
  assert.ok(Math.abs(rotationDegrees(identity,[c,-c,0,c,c,0,0,0,1])-45)<1e-4);
});
test("rotationDegrees rejects missing, incomplete, non-finite, reflected and sheared frames",()=>{
  for(const invalid of [null,undefined,identity.slice(0,8),[NaN,...identity.slice(1)],
    [Infinity,...identity.slice(1)],[-1,0,0,0,1,0,0,0,1],[1,0.2,0,0,1,0,0,0,1]]){
    assert.equal(rotationDegrees(identity,invalid),null);
    assert.equal(rotationDegrees(invalid,identity),null);
  }
});
test("source edits are reported without serializing source",()=>{
  const script=item("ModuleScript","M");
  const old=analyze([{...script,source:"private_one"}]);
  const next=analyze([{...script,source:"private_two"}]);
  const diff=compare(old,next);
  assert.match(diff[0].detail,/Source/);
  assert.ok(!JSON.stringify({old,next,diff}).includes("private_"));
});
test("model to place matching keeps both comparison directions symmetric",()=>{
  const model=item("Model","Robot"), workspace=item("Workspace","Scene");
  const one=analyze([model,{...a,parent:0},{...b,parent:0},{...joint("A","B"),parent:0}]);
  const place=analyze([workspace,{...model,parent:0},{...a,parent:1},{...b,parent:1},
    {...joint("A","B"),parent:1},item("Part","Floor",0)]);
  assert.deepEqual(compare(one,place),[]);
  assert.deepEqual(compare(place,one),[]);
  const many=analyze([workspace,{...model,parent:0},{...model,parent:0,id:"copy"}]);
  assert.equal(matchScope(one,many).after,undefined);
});
function assertScopedEqual(model,place) {
  for (const [before,after] of [[model,place],[place,model]]) {
    assert.deepEqual(compare(before,after),[]);
    assert.deepEqual(compareFindings(before,after),{new:[],resolved:[]});
  }
}
test("a floor outside a single-part model cannot create a loose-part delta",()=>{
  const model=item("Model","Robot"), workspace=item("Workspace","Scene");
  const one=analyze([model,{...a,parent:0}]);
  const place=analyze([workspace,{...model,parent:0},{...a,parent:1},item("Part","Floor",0,{anchored:true})]);
  assert.deepEqual(codes(place),["LOOSE_PART"]);
  assertScopedEqual(one,place);
  assert.deepEqual(codes(place),["LOOSE_PART"]);
});
test("external joints and anchors do not merge groups inside the matched model",()=>{
  const model=item("Model","Robot"), workspace=item("Workspace","Scene");
  const one=analyze([model,{...a,parent:0,anchored:true},{...b,parent:0}]);
  const place=analyze([workspace,{...model,parent:0},{...a,parent:1,anchored:true},{...b,parent:1},
    item("Part","Floor",0,{anchored:true}),joint("A","Floor",{parent:0}),
    joint("A","B",{parent:0,name:"Bridge",id:"Bridge"})]);
  assert.deepEqual(codes(place),["MULTIPLE_ANCHORS"]);
  assertScopedEqual(one,place);
  const fixed=analyze([model,{...a,parent:0,anchored:true},{...b,parent:0},joint("A","B",{parent:0})]);
  const delta=compareFindings(fixed,place);
  assert.deepEqual(delta.new.map(f=>[f.code,f.index,f.path]),[["LOOSE_PART",3,"/Scene/Robot/B"]]);
  assert.deepEqual(delta.resolved,[]);
  assert.equal(place.rows[3].component,place.rows[2].component);
  assert.equal(place.components.length,1);
});
test("a joint referencing a part outside the matched model compares as unresolved",()=>{
  const model=item("Model","Robot"), workspace=item("Workspace","Scene");
  const one=analyze([model,{...a,parent:0},joint("A","null",{parent:0})]);
  const place=analyze([workspace,{...model,parent:0},{...a,parent:1},
    joint("A","Floor",{parent:1}),item("Part","Floor",0,{anchored:true})]);
  assertScopedEqual(one,place);
  assert.deepEqual(place.rows[3].link,["/Scene/Robot/A","/Scene/Floor"]);
  assert.deepEqual(place.findings,[]);
});
test("same-named Folder and Model retain selectable paths and escaped sibling names",()=>{
  const model=item("Model","Unit/#2"), workspace=item("Workspace","Scene");
  const folder=item("Folder",model.name,0,{id:"Other"});
  const children=parent=>[{...a,parent},{...b,parent},joint("A","B",{parent}),
    item("Script","Run",parent),item("Script","Run",parent,{id:"copy"})];
  const one=analyze([model,...children(0)]);
  const place=analyze([workspace,folder,{...model,parent:0},...children(2)]);
  assertScopedEqual(one,place);
  assertScopedEqual(one,analyze([workspace,{...model,parent:0},...children(1),folder]));
  const scope=matchScope(one,place);
  assert.equal(scope.after,"/Scene/Unit%2F%232#2");
  assert.equal(currentPath("/Unit%2F%232",scope),scope.after);
  const path="/Unit%2F%232/Run#2";
  assert.equal(currentPath(path,scope),"/Scene/Unit%2F%232#2/Run#2");
  assert.equal(currentPath(path,matchScope(place,one)),path);
  const changed=children(2);
  changed.at(-1).disabled=true;
  const next=analyze([workspace,folder,{...model,parent:0},...changed]);
  assert.deepEqual(compare(one,next).map(c=>c.path),[path]);
  const [added]=compareFindings(one,next).new;
  assert.equal(added.path,currentPath(path,scope));
  assert.equal(next.rows[added.index].path,added.path);
});
test("large chain produces one component",()=>{
  const data=[];
  for(let i=0;i<5000;i++){
    data.push(item("Part","p"+i));
    if(i) data.push({...joint("p"+(i-1),"p"+i),name:"j"+i,id:"j"+i});
  }
  assert.equal(analyze(data).components[0].members.length,5000);
});
test("new findings preserve selection indices and resolved findings omit stale indices",()=>{
  const intact=analyze([a,b,joint("A","B")]);
  const broken=analyze([a,b,joint("A","null")]);
  const delta=compareFindings(intact,broken);
  assert.deepEqual(delta.new.map(f=>f.code),["BROKEN_LINK","LOOSE_PART","LOOSE_PART"]);
  for (const f of delta.new) assert.equal(broken.rows[f.index].path,f.path);
  assert.deepEqual(delta.resolved,[]);
  const fixed=compareFindings(broken,intact);
  assert.deepEqual(fixed.new,[]);
  assert.deepEqual(fixed.resolved,delta.new.map(({index,...rest})=>rest));
});
test("baseline matching ignores ID and row order changes, but catches newly enabled scripts",()=>{
  const script=item("Script","Run",-1,{disabled:true,source:"private_one"});
  const old=analyze([a,script]);
  const current=analyze([{...script,id:"other",source:"private_two"},a]);
  assert.deepEqual(compareFindings(old,current),{new:[],resolved:[]});
  const delta=compareFindings(old,analyze([{...script,disabled:false},a]));
  assert.equal(delta.new[0].level,"review");
  assert.equal(delta.resolved[0].level,"note");
  assert.ok(!JSON.stringify(delta).includes("private_"));
});
test("scoped findings ignore outside scripts and match escaped model names both ways",()=>{
  const model=item("Model","Atlas/#1"), workspace=item("Workspace","Scene");
  const one=analyze([model,item("Script","Run",0)]);
  const place=analyze([workspace,{...model,parent:0},item("Script","Run",1),
    item("Script","Guest",0),item("ModuleScript","Library",1)]);
  const delta=compareFindings(one,place);
  assert.deepEqual(delta.new.map(f=>f.path),["/Scene/Atlas%2F%231/Library"]);
  assert.deepEqual(delta.resolved,[]);
  const inverse=compareFindings(place,one);
  assert.deepEqual(inverse.new,[]);
  assert.deepEqual(inverse.resolved.map(f=>f.path),["/Scene/Atlas%2F%231/Library"]);
});
test("an existing broken joint with a newly missing endpoint is flagged again",()=>{
  const delta=compareFindings(analyze([a,b,joint("A","null")]),analyze([a,b,joint("null","B")]));
  assert.deepEqual(delta.new.map(f=>f.code),["BROKEN_LINK"]);
  assert.match(delta.new[0].detail,/Part0/);
  assert.match(delta.resolved[0].detail,/Part1/);
});
