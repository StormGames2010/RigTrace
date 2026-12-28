/* Parse XML as data only. Do not mount model nodes in the document. */
(function (api) {
  "use strict";
  const {analyze} = api;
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
  function parse(xml) {
    if (xml.length > MAX) throw Error("File exceeds 32 MiB.");
    if (xml.includes("\0") || xml.slice(0, 64).trimStart().startsWith("<roblox!"))
      throw Error("Binary input. Export .rbxmx or .rbxlx as XML from Studio.");
    checkDeclarations(xml);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const root = doc.documentElement;
    if (root.tagName !== "roblox" || doc.doctype || doc.querySelector("parsererror"))
      throw Error("Expected well-formed Roblox XML (.rbxmx or .rbxlx).");
    const records = [];
    function walk(node, parent, depth) {
      if (depth > 128 || records.length >= 50000) throw Error("Limit of 50,000 instances or 128 levels exceeded.");
      const type = node.getAttribute("class");
      if (!type) throw Error("Item is missing its class.");
      const obj = {parent, type, id: node.getAttribute("referent"), name: type,
        refs: Object.create(null), assets: []};
      const index = records.push(obj) - 1;
      for (const child of node.children) {
        if (child.tagName !== "Properties") continue;
        for (const p of child.children) {
          const key = p.getAttribute("name");
          if (!key) continue;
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
          if (["Content", "ContentId", "string"].includes(p.tagName) && key !== "Name") {
            const match = p.textContent.trim().match(/^(?:rbxassetid:\/\/|https?:\/\/(?:[\w.-]+\.)?roblox\.com\/[^?#]*\?(?:[^#]*&)?id=)(\d+)(?:[&#].*)?$/i);
            if (match) obj.assets.push({property: key, id: match[1]});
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
  async function read(file) {
    if (file.size > MAX) throw Error("File exceeds 32 MiB.");
    return parse(await file.text());
  }
  Object.assign(globalThis.RigTrace, {parse, read});
})(globalThis.RigTrace);
