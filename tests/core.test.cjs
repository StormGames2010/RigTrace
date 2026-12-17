const test = require("node:test");
const assert = require("node:assert/strict");
const {analyze, compare, compareFindings, matchScope} = require("../src/analyze.js").RigTrace;
const item = (type,name,parent=-1,props={}) => ({type,name,id:name,parent,...props});
const a=item("Part","A"), b=item("MeshPart","B");
const joint=(p,q,opts={})=>item("Motor6D","Joint",-1,{refs:{Part0:p,Part1:q},...opts});
const codes=r=>r.findings.map(f=>f.code);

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
test("attachment constraints follow bones to owning parts",()=>{
  const r=analyze([a,b,item("Bone","Palm",0),item("Attachment","Grip",2),
    item("Attachment","Handle",1),item("RigidConstraint","Hold",-1,
      {refs:{Attachment0:"Grip",Attachment1:"Handle"}})]);
  assert.deepEqual(r.edges,[[0,1,5]]);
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
