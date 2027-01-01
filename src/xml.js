/* Parse XML as data only. Do not mount model nodes in the document. */
(function (api) {
  "use strict";
  const {analyze, assetRef, decode, isBinary} = api;
  const MAX = 32 * 1024 * 1024;
  const axes = ["X", "Y", "Z"];
  const matrix = ["R00", "R01", "R02", "R10", "R11", "R12", "R20", "R21", "R22"];
  // Keep the position even when a partial export omits the rotation.
  function numbers(fields, keys) {
    const values = keys.map(key => fields[key]);
    return values.every(Number.isFinite) ? values : null;
  }
  function readGeometry(p, obj, frame) {
    const fields = Object.create(null);
    for (const child of p.children) {
      const key = child.tagName;
      const value = child.textContent.trim();
      fields[key] = value && !child.childElementCount && !(key in fields) ? Number(value) : NaN;
    }
    if (frame) {
      obj.position = numbers(fields, axes);
      obj.rotation = numbers(fields, matrix);
    } else {
      obj.size = numbers(fields, axes);
    }
  }
  // Scan once before DOMParser. DTD-like text in code samples, comments
  // and processing instructions is inert. Skip to each literal terminator.
  function checkDeclarations(xml) {
    const markers = /<!--|<!\[CDATA\[|<\?|<!(?:DOCTYPE|ENTITY)/gi;
    for (let match; (match = markers.exec(xml));) {
      const end = match[0] === "<!--" ? "-->" : match[0] === "<![CDATA[" ? "]]>" :
        match[0] === "<?" ? "?>" : null;
      if (!end) throw Error("DTD and entity declarations are unsupported.");
      const close = xml.indexOf(end, markers.lastIndex);
      if (close < 0) throw Error("Unclosed XML comment, CDATA section or processing instruction.");
      markers.lastIndex = close + end.length;
    }
  }
  function fieldRef(field, property) {
    if (field.childElementCount) {
      if (field.childElementCount !== 1 || field.firstElementChild.childElementCount ||
          !["url","uri"].includes(field.firstElementChild.tagName)) return;
      field = field.firstElementChild;
    }
    return assetRef(field.textContent, property);
  }
  function parse(xml) {
    if (xml.length > MAX || new TextEncoder().encode(xml).length > MAX) throw Error("File exceeds 32 MiB.");
    if (xml.includes("\0")) throw Error("Expected UTF-8 Roblox XML or a Roblox binary file.");
    checkDeclarations(xml);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const root = doc.documentElement;
    if (root.tagName !== "roblox" || doc.doctype || doc.querySelector("parsererror"))
      throw Error("Expected well-formed Roblox XML (.rbxmx, .rbxlx) or a Roblox binary file (.rbxm, .rbxl).");
    const records = [];
    function walk(node, parent, depth) {
      if (depth > 128 || records.length >= 50000) throw Error("Limit of 50,000 instances or 128 levels exceeded.");
      const type = node.getAttribute("class");
      if (!type) throw Error("Item is missing its class.");
      const obj = {parent, type, id: node.getAttribute("referent"), name: type,
        refs: Object.create(null), assets: []};
      const index = records.push(obj) - 1;
      let properties = false;
      const seen = new Set();
      for (const child of node.children) {
        if (child.tagName !== "Properties") continue;
        if (properties) throw Error("Duplicate Properties block. Re-export the model.");
        properties = true;
        for (const p of child.children) {
          const key = p.getAttribute("name");
          if (!key) continue;
          const field = key === "size" && p.tagName === "Vector3" ? "Size" : key;
          if (seen.has(field)) throw Error("Duplicate property. Re-export the model.");
          seen.add(field);
          if (key === "Source") {
            obj.source = p.textContent;
            continue;
          }
          if (key === "Name") obj.name = p.textContent;
          if (p.tagName === "Ref") obj.refs[key] = p.textContent.trim();
          if (key === "Anchored" || key === "Disabled" || key === "Enabled") {
            const value = p.textContent.trim().toLowerCase();
            if (key === "Anchored") obj.anchored = value === "true";
            if ((key === "Disabled" && value === "true") ||
                (key === "Enabled" && value === "false")) obj.disabled = true;
          }
          if (key === "CFrame") readGeometry(p, obj, true);
          if (p.tagName === "Vector3" && (key === "size" || key === "Size"))
            readGeometry(p, obj, false);
          if (p.tagName === "Font") {
            const families = Array.from(p.children).filter(f => f.tagName === "Family");
            if (families.length > 1) throw Error("Duplicate font family. Re-export the model.");
            const ref = families.length && fieldRef(families[0],key + ".Family");
            if (ref) obj.assets.push(ref);
          } else if (["Content", "ContentId", "string"].includes(p.tagName) && key !== "Name") {
            const ref = fieldRef(p,key);
            if (ref) obj.assets.push(ref);
          }
        }
      }
      for (const child of node.children)
        if (child.tagName === "Item") walk(child, index, depth + 1);
    }
    for (const item of root.children) if (item.tagName === "Item") walk(item, -1, 1);
    if (!records.length) throw Error("This export contains no instances.");
    return analyze(records);
  }
  // Detect the format from the content, not from the file name.
  function parseBytes(bytes) {
    if (isBinary(bytes)) return analyze(decode(bytes));
    let xml;
    try { xml = new TextDecoder("utf-8",{fatal:true}).decode(bytes); }
    catch { throw Error("Invalid UTF-8. Export the model again from Studio."); }
    return parse(xml);
  }
  async function read(file) {
    if (file.size > MAX) throw Error("File exceeds 32 MiB.");
    return parseBytes(new Uint8Array(await file.arrayBuffer()));
  }
  Object.assign(globalThis.RigTrace, {parse, parseBytes, read});
})(globalThis.RigTrace);
