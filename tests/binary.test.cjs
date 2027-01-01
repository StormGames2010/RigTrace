const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const {analyze, compare} = require("../src/analyze.js").RigTrace;
const {decode, unlz4, unzstd} = require("../src/binary.js");
const atlas = require("./fixtures.js");
const bytes = name => new Uint8Array(Buffer.from(atlas[name], "base64"));

// Write a minimal uncompressed file. Arrays are big-endian with interleaved bytes.
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const text = s => Buffer.concat([u32(Buffer.byteLength(s)), Buffer.from(s)]);
const words = list => Buffer.from([24,16,8,0].flatMap(shift => list.map(n => n >>> shift & 255)));
const refs = list => words(list.map((n, i) => n - (i ? list[i-1] : 0)).map(n => n << 1 ^ n >> 31));
const floats = list => words(list.map(n => {
  const b = Buffer.alloc(4);
  b.writeFloatBE(n);
  const word = b.readUInt32BE();
  return (word << 1 | word >>> 31) >>> 0;
}));
const chunk = (name, ...body) => {
  const data = Buffer.concat(body);
  return Buffer.concat([Buffer.from(name), u32(0), u32(data.length), u32(0), data]);
};
const inst = (id, type, list) => chunk("INST", u32(id), text(type), Buffer.from([0]), u32(list.length), refs(list));
const prop = (id, name, type, ...body) => chunk("PROP", u32(id), text(name), Buffer.from([type]), ...body);
const prnt = (children, parents) => chunk("PRNT", Buffer.from([0]), u32(children.length), refs(children), refs(parents));
const file = (...chunks) => new Uint8Array(Buffer.concat([
  Buffer.from("<roblox!\x89\xff\r\n\x1a\n\0\0", "latin1"), Buffer.alloc(16), ...chunks, chunk("END\0", Buffer.from("</roblox>"))]));

test("length-prefixed names and script text preserve a leading U+FEFF", () => {
  const script = (name, source) => analyze(decode(file(inst(0, "Script", [1]),
    prop(0, "Name", 1, text(name)), prop(0, "Source", 1, text(source)), prnt([1], [-1]))));
  const name = "\uFEFFController";
  const saved = script(name, "-- demo");
  assert.equal(saved.rows[0].name, name);
  assert.deepEqual(compare(saved, analyze([{type:"Script", name, parent:-1, source:"-- demo"}])), []);
  const changes = compare(saved, script(name, "\uFEFF-- demo"));
  assert.equal(changes.length, 1);
  assert.match(changes[0].detail, /Source text/);
  assert.ok(!JSON.stringify(changes).includes("-- demo"));
});

test("a UTF-8 asset URL can occupy more bytes than its character count", () => {
  const url = "https://www.roblox.com/asset/?id=123#";
  const saved = suffix => decode(file(inst(0, "Decal", [1]), prop(0, "Texture", 1, text(url + suffix)),
    prnt([1], [-1])))[0].assets;
  assert.deepEqual(saved("雪".repeat(8192-url.length)), [{property:"Texture", id:"123"}]);
  assert.deepEqual(saved("雪".repeat(8193-url.length)), []);
});

for (const name of ["lz4", "zstd"]) test("Atlas opens from an independent " + name + " binary", () => {
  const report = analyze(decode(bytes(name)));
  assert.deepEqual(report.totals, {instances:35, parts:16, links:14, groups:2, scripts:1, assetIds:1});
  assert.equal(report.findings[0].code, "BROKEN_LINK");
  assert.equal(report.findings[0].path, "/Atlas/RightHandJoint");
  const hand = report.rows.find(r => r.name === "RightHand");
  assert.deepEqual(hand.size, [1.6,0.6,0.4]);
  assert.deepEqual(hand.position, [3,-0.3,1]);
  assert.deepEqual(hand.rotation, [0,-1,0,1,0,0,0,0,1]);
});
test("damaged and truncated files fail with a readable error", () => {
  for (const name of ["lz4", "zstd"]) {
    const good = bytes(name);
    for (let i = 0; i < good.length; i += 3) {
      const flipped = good.slice();
      flipped[i] ^= 255;
      for (const data of [good.slice(0, i), flipped]) {
        // Some bytes hold names or numbers, so a changed file can remain valid.
        try { decode(data); }
        catch (e) { assert.match(e.message, /^(Damaged|Duplicate property|Limit of|This export|File expands)/); }
      }
    }
    assert.throws(() => decode(good.slice(0, -10)), /Damaged/);
  }
});
test("LZ4 repeats overlapping matches and rejects bad offsets", () => {
  assert.equal(Buffer.from(unlz4(Uint8Array.from([0x22,97,98,2,0,0x10,99]), 9)).toString(), "ababababc");
  assert.throws(() => unlz4(Uint8Array.from([0x22,97,98,3,0,0x10,99]), 9), /Damaged/);
  assert.throws(() => unlz4(Uint8Array.from([0x10,97]), 2), /Damaged/);
});
test("Zstandard matches Node's encoder across block types and levels",
  {skip: !zlib.zstdCompressSync && "This Node.js version has no Zstandard encoder"}, () => {
  let seed = 1;
  const random = n => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0) % 65521 % n;
  const inputs = [Buffer.from("x"), Buffer.alloc(300000, 7),
    Buffer.from(Array.from({length: 5000}, () => random(256))),
    Buffer.from(Array.from({length: 200000}, () => 65 + random(5))),
    Buffer.from(Array.from({length: 200000}, (_, i) => i % 4 ? i >> 9 & 255 : random(40)))];
  for (const input of inputs) for (const level of [-5,1,9,19]) for (const checksum of [0,1]) {
    const packed = zlib.zstdCompressSync(input, {params: {
      [zlib.constants.ZSTD_c_compressionLevel]: level, [zlib.constants.ZSTD_c_checksumFlag]: checksum}});
    assert.ok(input.equals(unzstd(new Uint8Array(packed), input.length)));
    assert.throws(() => unzstd(new Uint8Array(packed), input.length + 1), /Damaged/);
  }
});
test("properties, sibling order and references survive the columnar layout", () => {
  const records = decode(file(inst(0, "Model", [7]), inst(1, "Part", [3,1]), inst(2, "Weld", [5]),
    inst(3, "Script", [9]),
    prop(1, "Name", 1, text("Zed"), text("Ünit")), prop(1, "Anchored", 2, Buffer.from([1,0])),
    prop(1, "size", 14, floats([1.2,2]), floats([-3,NaN]), floats([0.1,1])),
    prop(1, "CFrame", 16, Buffer.from([2,10]), floats([1,2]), floats([3,4]), floats([5,6])),
    prop(2, "Part0", 19, refs([3])), prop(2, "Part1", 19, refs([-1])), prop(2, "Enabled", 2, Buffer.from([0])),
    prop(3, "Source", 1, text("a\r\nb")), prop(3, "Disabled", 2, Buffer.from([1])),
    prop(3, "Unknown", 99, Buffer.from([1,2,3])),
    prnt([1,3,5,9,7], [7,7,7,3,-1])));
  assert.deepEqual(records.map(r => [r.type, r.name, r.parent]),
    [["Model","Model",-1],["Part","Ünit",0],["Part","Zed",0],["Script","Script",2],["Weld","Weld",0]]);
  assert.equal(records[3].source, "a\nb");
  const {rows} = analyze(records);
  assert.deepEqual(rows[2].size, [1.2,-3,0.1]);
  assert.equal(rows[1].size, null);
  assert.deepEqual(rows[2].rotation, [1,0,0,0,1,0,0,0,1]);
  assert.deepEqual(rows[1].rotation, [0,-1,0,1,0,0,0,0,1]);
  assert.deepEqual(rows[4].link, ["/Model/Zed", null]);
  assert.equal(rows[4].enabled, false);
  assert.equal(rows[3].script, "disabled");
});
test("content properties keep only recognized asset IDs", () => {
  const kinds = words([2,0,2]); // URI, none, URI, as zigzag integers.
  const records = decode(file(inst(0, "Decal", [0,1,2]),
    prop(0, "ColorMapContent", 34, kinds, u32(2), text("rbxassetid://12"), text("rbxasset://a.png"), u32(0), u32(0)),
    prnt([0,1,2], [-1,-1,-1])));
  assert.deepEqual(records.map(r => r.assets), [[{property:"ColorMapContent", id:"12"}],[],[]]);
});
test("binary files follow the XML rules for versions, fonts and duplicates", () => {
  const one = inst(0, "TextLabel", [0]), tree = prnt([0], [-1]);
  const face = Buffer.concat([text("rbxassetid://044"), Buffer.from([0x90,1,0]), text("")]);
  const [label] = decode(file(one, prop(0, "FontFace", 32, face),
    prop(0, "Image", 1, text("rbxassetid://42&version=02")),
    prop(0, "Text", 1, text("https://www.roblox.com/users/?id=42")), tree));
  assert.deepEqual(label.assets, [{property:"FontFace.Family", id:"44"}, {property:"Image", id:"42", version:"2"}]);
  const size = name => prop(0, name, 14, floats([1]), floats([1]), floats([1]));
  assert.throws(() => decode(file(one, size("Size"), size("size"), tree)), /Duplicate property/);
});
test("broken hierarchies are rejected", () => {
  const two = inst(0, "Folder", [1,2]);
  for (const links of [prnt([1,2],[2,1]), prnt([1,1],[-1,-1]), prnt([1,2],[-1,8]), prnt([1],[-1]),
    Buffer.concat([prnt([1,2],[-1,1]), prnt([1,2],[-1,1])]), Buffer.alloc(0)])
    assert.throws(() => decode(file(two, links)), /Damaged/);
  assert.throws(() => decode(file(two, inst(1, "Part", [2]))), /repeated referent/);
  assert.throws(() => decode(file()), /no instances/);
  const chain = n => file(inst(0, "Folder", Array.from({length:n}, (_, i) => i)),
    prnt(Array.from({length:n}, (_, i) => i), Array.from({length:n}, (_, i) => i - 1)));
  assert.equal(decode(chain(128)).length, 128);
  assert.throws(() => decode(chain(129)), /128 levels/);
});
test("claimed sizes cannot exhaust memory", () => {
  const huge = Buffer.concat([Buffer.from("PROP"), u32(4), u32(0xffffffff), u32(0), Buffer.alloc(4)]);
  assert.throws(() => decode(file(huge)), /256 MiB/);
  assert.throws(() => decode(file(chunk("INST", u32(0), text("Part"), Buffer.from([0]), u32(0xffffffff)))), /50,000/);
});
test("number formatting and renamed asset properties do not count as changes", () => {
  const part = (x, assets) => analyze([{type:"MeshPart", name:"A", parent:-1, size:[x,1,1], assets}]);
  const old = part(1.20000005, [{property:"MeshId",id:"1"},{property:"TextureID",id:"2"}]);
  const next = part(1.2, [{property:"MeshId",id:"1"},{property:"MeshContent",id:"1"},{property:"TextureContent",id:"2"}]);
  assert.deepEqual(old.rows[0].size, [1.2,1,1]);
  assert.deepEqual(compare(old, next), []);
  const [change] = compare(old, part(1.2, [{property:"MeshContent",id:"3"},{property:"TextureContent",id:"2"}]));
  const pin = version => part(1.2, [{property:"MeshId",id:"1",version}]);
  assert.deepEqual(compare(pin("2"), part(1.2, [{property:"MeshContent",id:"1",version:"2"}])), []);
  assert.match(compare(pin("2"), pin("3"))[0].detail, /version 2.*version 3/);
  assert.equal(change.detail, 'assets ["MeshId=1","TextureID=2"] → ["MeshContent=3","TextureContent=2"]');
});
