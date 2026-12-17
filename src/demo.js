// An original articulated mannequin, with a loose part and a broken wrist.
function demoXML(fixed = false) {
  const part = (name, x, y, z = 0) => {
    const hand = name.endsWith("Hand");
    const turned = name === "RightHand" && !fixed;
    const size = hand ? '<Vector3 name="size"><X>' + (turned ? 1.6 : 1.1) +
      '</X><Y>0.6</Y><Z>0.4</Z></Vector3>' : '';
    const rotation = turned ? [0,-1,0,1,0,0,0,0,1] : [1,0,0,0,1,0,0,0,1];
    return '<Item class="Part" referent="' + name +
    '"><Properties><string name="Name">' + name + '</string><bool name="Anchored">' +
    (name === "Root") + '</bool>' + size + '<CoordinateFrame name="CFrame"><X>' + x + '</X><Y>' +
    y + '</Y><Z>' + z + '</Z>' + rotation.map((value,i) => {
      const key = "R" + Math.floor(i/3) + i%3;
      return "<"+key+">"+value+"</"+key+">";
    }).join("") + '</CoordinateFrame></Properties></Item>';
  };
  const joint = (a, b) => '<Item class="Motor6D"><Properties><string name="Name">' + b +
    'Joint</string><Ref name="Part0">' + a + '</Ref><Ref name="Part1">' +
    (!fixed && b === "RightHand" ? "null" : b) + '</Ref></Properties></Item>';
  let xml = '<roblox version="4"><Item class="Model"><Properties><string name="Name">Atlas</string></Properties>' +
    part("Root",0,0) + part("Chest",0,2) + part("Neck",0,3) + part("Head",0,4,.3) +
    joint("Root","Chest") + joint("Chest","Neck") + joint("Neck","Head");
  for (const [s,d] of [["Left",-1],["Right",1]]) {
    xml += part(s+"Shoulder",1.5*d,2) + part(s+"Elbow",2.5*d,1,.3) +
      part(s+"Hand",3*d,-.3,1) + part(s+"Hip",.8*d,-.4) +
      part(s+"Knee",1.1*d,-2,.2) + part(s+"Foot",1.2*d,-4,.8) +
      joint("Chest",s+"Shoulder") + joint(s+"Shoulder",s+"Elbow") + joint(s+"Elbow",s+"Hand") +
      joint("Root",s+"Hip") + joint(s+"Hip",s+"Knee") + joint(s+"Knee",s+"Foot");
  }
  if (!fixed) xml += '<Item class="ParticleEmitter"><Properties><string name="Name">Glow</string></Properties>' +
    '<Item class="Script"><Properties><string name="Name">OnSpawn</string></Properties></Item></Item>';
  return xml + '<Item class="Sound"><Properties><string name="Name">Step</string>' +
    '<Content name="SoundId"><url>rbxassetid://123456</url></Content></Properties></Item></Item></roblox>';
}
