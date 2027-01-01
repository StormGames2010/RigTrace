/* Data in this module is independent of the UI and of the XML DOM. */
(function (scope) {
  "use strict";
  const parts = new Set(("Part WedgePart CornerWedgePart MeshPart UnionOperation NegateOperation " +
    "TrussPart SpawnLocation Seat VehicleSeat PartOperation IntersectOperation " +
    "SkateboardPlatform FlagStand").split(" "));
  const joints = new Set(["Motor6D", "Motor", "Weld", "ManualWeld", "WeldConstraint",
    "Snap", "Glue", "RigidConstraint", "AnimationConstraint"]);
  // These hold two parts together but let them move. They never form a group.
  const moving = new Set(["HingeConstraint", "PrismaticConstraint", "CylindricalConstraint",
    "BallSocketConstraint", "UniversalConstraint", "RopeConstraint", "RodConstraint", "SpringConstraint"]);
  const scripts = new Set(["Script", "LocalScript", "ModuleScript"]);
  // Keep source text out of serializable reports and change descriptions.
  const sources = new WeakMap();
  const attachment = obj => obj && ["Attachment", "Bone"].includes(obj.type);
  const esc = s => s.replaceAll("%", "%25").replaceAll("/", "%2F").replaceAll("#", "%23");
  const inScope = (path, prefix) => !prefix || path === prefix || path?.startsWith(prefix+"/");
  const viaAttachments = type => type === "RigidConstraint" || type === "AnimationConstraint";
  const linkKeys = type => viaAttachments(type) ? ["Attachment0", "Attachment1"] : ["Part0", "Part1"];
  // Keep decimal identifiers as strings, including values above 2^53.
  function decimal(raw) {
    return typeof raw === "string" && /^\d+$/.test(raw) ? raw.replace(/^0+/, "") : "";
  }
  // Return a direct reference to a numeric asset, or nothing for other text.
  function assetRef(text, property) {
    const value = text.trim();
    if (value.length > 8192 || /[\x00-\x1f\x7f]/.test(value)) return;
    const direct = /^rbxassetid:\/\/(\d+)(?:&version=(\d+))?$/i.exec(value);
    let rawId, rawVersion;
    if (direct) {
      [,rawId,rawVersion] = direct;
    } else {
      const url = /^https?:\/\/(?:(?:www\.)?roblox\.com\/asset|assetdelivery\.roblox\.com\/v1\/asset)\/?\?([^#]+)(?:#.*)?$/i.exec(value);
      if (!url) return;
      for (const [k,v] of new URLSearchParams(url[1])) {
        const key = k.toLowerCase();
        if (key === "id") {
          if (rawId !== undefined) return;
          rawId = v;
        } else if (key === "version" || key === "versionnumber") {
          if (rawVersion !== undefined) return;
          rawVersion = v;
        }
      }
    }
    const id = decimal(rawId), version = decimal(rawVersion);
    if (!id || (rawVersion !== undefined && !version)) return;
    return version ? {property, id, version} : {property, id};
  }
  // Newer Studio versions renamed most asset properties, such as MeshId to
  // MeshContent. Match old and new names without changing what a report shows.
  const renamed = {Sound: "Audio", Asset: "Audio", "": "Audio", Graphic: "Texture",
    SkyboxBk: "SkyboxBack", SkyboxDn: "SkyboxDown", SkyboxFt: "SkyboxFront",
    SkyboxLf: "SkyboxLeft", SkyboxRt: "SkyboxRight", HSRAsset: "HSR",
    TemporaryReference: "TemporaryReferenceMesh"};
  const pinned = a => a.id + (a.version ? " (version " + a.version + ")" : "");
  function assetKey(a) {
    const name = a.property.replace(/(?:Content|I[dD])$/, "");
    return (Object.hasOwn(renamed, name) ? renamed[name] : name) + "=" + pinned(a);
  }
  // Studio stores geometry in 32-bit floats and rounds it differently in XML and
  // binary files. Keep the shortest decimal number that names the same float.
  function shortest(value) {
    const single = Math.fround(value);
    if (Number.isInteger(single)) return single || 0;
    for (let digits = 6; digits < 9; digits++) {
      const text = +single.toPrecision(digits);
      if (Math.fround(text) === single) return text;
    }
    return +single.toPrecision(9);
  }
  function geometry(values) {
    const result = values?.map(shortest);
    return result?.every(Number.isFinite) ? result : null;
  }
  const priority = {error: 0, review: 1, note: 2};
  const bySeverity = (a,b) => priority[a.level] - priority[b.level];
  const addTo = findings => (level, code, row, detail) =>
    findings.push({level, code, index: row.index, path: row.path, detail});

  function analyze(input) {
    const rows = [], byId = new Map(), findings = [], assets = [];
    const siblings = new Map(), counts = new Map();
    const add = addTo(findings);
    for (const [index, obj] of input.entries()) {
      const parentPath = rows[obj.parent]?.path || "";
      const key = parentPath + "/" + esc(obj.name);
      const n = (counts.get(key) || 0) + 1;
      counts.set(key, n);
      const path = key + (n > 1 ? "#" + n : "");
      if (path.length > 8192) throw Error("Object path too long.");
      const row = {index, path, name: obj.name, type: obj.type, parent: obj.parent};
      rows.push(row);
      if (n === 1) siblings.set(key, row);
      if (n === 2) add("note", "DUPLICATE_NAME", siblings.get(key),
        "Siblings share a name. Check lookups by name.");
      if (obj.id && obj.id !== "null") {
        if (byId.has(obj.id)) {
          byId.set(obj.id, null);
          add("error", "DUPLICATE_ID", row, "Ambiguous XML referent. Re-export this model.");
        } else byId.set(obj.id, row);
      }
      if (parts.has(row.type)) {
        row.anchored = !!obj.anchored;
        row.position = geometry(obj.position);
        row.size = geometry(obj.size);
        row.rotation = geometry(obj.rotation);
      }
      if (scripts.has(row.type)) {
        if (typeof obj.source === "string") sources.set(row, obj.source);
        row.script = row.type === "ModuleScript" ? "module" : obj.disabled ? "disabled" : "enabled";
        add(row.script === "enabled" ? "review" : "note", "SCRIPT", row,
          row.type + " (" + row.script + "). Inspect its source and context in Studio.");
      }
      for (const a of obj.assets || []) assets.push({...a, index, path});
    }

    function endpoint(id, viaAttachment) {
      let r = byId.get(id);
      if (viaAttachment) {
        if (!attachment(r)) return null;
        while (attachment(r)) r = rows[r.parent];
      }
      if (r && parts.has(r.type)) return r.path;
      return null;
    }
    for (const row of rows) {
      const obj = input[row.index], refs = obj.refs || {};
      if (moving.has(row.type)) {
        row.constraint = ["Attachment0", "Attachment1"].map(k => endpoint(refs[k], true));
        row.enabled = !obj.disabled;
      }
      if (!joints.has(row.type)) continue;
      const keys = linkKeys(row.type);
      row.link = keys.map(k => endpoint(refs[k] || refs[k + "Internal"], viaAttachments(row.type)));
      row.enabled = !obj.disabled;
    }
    const {edges, components} = partGraph(rows, add);
    components.forEach((g, i) => {
      for (const m of g.members) rows[m].component = i;
    });
    findings.sort(bySeverity);
    return {schema: 1, rows, edges, components, assets, findings,
      totals: {instances: rows.length, parts: components.reduce((n,g) => n + g.members.length, 0),
        links: edges.length, groups: components.length, scripts: rows.filter(r => r.script).length,
        assetIds: new Set(assets.map(a => a.id)).size}};
  }

  // Build connectivity using only the selected model's parts and joints. Retain the
  // original row indices so scoped findings still select the right place instance.
  function partGraph(rows, add, prefix) {
    const byPath = new Map(), edges = [];
    for (const row of rows)
      if (parts.has(row.type) && inScope(row.path, prefix)) byPath.set(row.path, row);
    // Union by size. Disabled or broken links must never join two components.
    const roots = rows.map(r => r.index), sizes = rows.map(() => 1);
    function root(i) {
      while (roots[i] !== i) i = roots[i];
      return i;
    }
    function join(i, j) {
      let a = root(i), b = root(j);
      if (a === b) return;
      if (sizes[a] < sizes[b]) [a, b] = [b, a];
      roots[b] = a;
      sizes[a] += sizes[b];
    }
    for (const row of rows) {
      if (!row.link || !inScope(row.path, prefix)) continue;
      const ends = row.link.map(path => byPath.get(path));
      const [a, b] = ends;
      if (!a || !b) {
        const missing = linkKeys(row.type).filter((_, i) => !ends[i]).join(" and ");
        add(row.enabled ? "error" : "note", "BROKEN_LINK", row,
          missing + " missing, ambiguous or outside the inspected model or place. Check the joint in Studio.");
      } else if (a === b) {
        add(row.enabled ? "error" : "note", "SELF_LINK", row, "Both ends point to the same part.");
      } else if (row.enabled) {
        edges.push([a.index, b.index, row.index]);
        join(a.index, b.index);
      }
    }
    const held = new Map();
    for (const row of rows) {
      if (!row.constraint || !row.enabled || !inScope(row.path, prefix)) continue;
      const [a, b] = row.constraint.map(path => byPath.get(path));
      if (!a || !b || a === b) continue;
      for (const part of [a, b]) {
        if (!held.has(part.index)) held.set(part.index, new Set());
        held.get(part.index).add(row.type);
      }
    }
    const groups = new Map();
    for (const row of byPath.values()) {
      const id = root(row.index);
      if (!groups.has(id)) groups.set(id, {members: [], anchors: []});
      const group = groups.get(id);
      group.members.push(row.index);
      if (row.anchored) group.anchors.push(row.index);
    }
    const components = [...groups.values()].sort((a,b) => b.members.length - a.members.length);
    for (const g of components) {
      if (g.anchors.length > 1) {
        // XML sibling order must not decide which anchor represents the finding.
        const first = g.anchors.reduce((a,b) => rows[a].path < rows[b].path ? a : b);
        add("review", "MULTIPLE_ANCHORS", rows[first], g.anchors.length + " anchors in one connected group. Check movement.");
      }
      if (!g.anchors.length && g.members.length === 1 && components.length > 1) {
        const by = held.get(g.members[0]);
        if (by) add("note", "LOOSE_PART", rows[g.members[0]],
          "No rigid joint. Held by " + [...by].sort().join(" and ") + ". Check movement.");
        else add("review", "LOOSE_PART", rows[g.members[0]], "Unanchored part with no supported enabled joint. Check if intentional.");
      }
    }
    return {edges, components};
  }

  // Match a standalone export to a single direct child of Workspace.
  // Avoid guessing when models share a name.
  function matchScope(before, after) {
    function find(model, place) {
      const top = model.rows.filter(r => r.parent === -1);
      if (top.length !== 1 || top[0].type !== "Model") return;
      const matches = place.rows.filter(r => r.type === "Model" && r.name === top[0].name &&
        place.rows[r.parent]?.type === "Workspace" && place.rows[r.parent].parent === -1);
      if (matches.length === 1) return matches[0].path;
    }
    return {before: find(after, before), after: find(before, after)};
  }
  // Only strip the matched root's synthetic sibling suffix. Literal # is escaped.
  const rootPath = prefix => prefix.slice(prefix.lastIndexOf("/")).replace(/#\d+$/, "");
  function localPath(path, prefix) {
    if (!prefix) return path;
    return inScope(path, prefix) ? rootPath(prefix) + path.slice(prefix.length) : null;
  }
  function currentPath(path, scope) {
    const prefix = scope.after;
    return prefix ? prefix + path.slice(rootPath(prefix).length) : path;
  }

  const graphCodes = new Set(["LOOSE_PART", "MULTIPLE_ANCHORS", "BROKEN_LINK", "SELF_LINK"]);
  function findingsIn(report, prefix) {
    if (!prefix) return report.findings;
    const findings = report.findings.filter(f => inScope(f.path, prefix) && !graphCodes.has(f.code) &&
      !(f.path === prefix && f.code === "DUPLICATE_NAME"));
    partGraph(report.rows, addTo(findings), prefix);
    return findings.sort(bySeverity);
  }

  // Match findings by what the user sees, independent of XML IDs and row order.
  // A change of severity or affected endpoint introduces a new finding.
  function compareFindings(before, after, scope = matchScope(before, after)) {
    function key(f, prefix) {
      return JSON.stringify([localPath(f.path, prefix), f.code, f.level, f.detail]);
    }
    const previous = new Map(), added = [];
    for (const f of findingsIn(before, scope.before)) previous.set(key(f, scope.before), f);
    for (const f of findingsIn(after, scope.after)) {
      if (!previous.delete(key(f, scope.after))) added.push(f);
    }
    // Resolved paths belong to the baseline. Their indices cannot select current rows.
    const resolved = Array.from(previous.values(), ({level, code, path, detail}) =>
      ({level, code, path, detail}));
    return {new: added, resolved};
  }

  function rowDot(a,i,b,j) {
    return a[i]*b[j] + a[i+1]*b[j+1] + a[i+2]*b[j+2];
  }
  function isRotation(m) {
    if (!Array.isArray(m) || m.length !== 9 || !m.every(Number.isFinite)) return false;
    for (let i=0; i<9; i+=3) {
      for (let j=i; j<9; j+=3) {
        if (!(Math.abs(rowDot(m,i,m,j) - (i===j ? 1 : 0)) < 1e-4)) return false;
      }
    }
    // Exclude reflections, even though their rows are orthonormal.
    return m[0]*(m[4]*m[8]-m[5]*m[7]) - m[1]*(m[3]*m[8]-m[5]*m[6]) +
      m[2]*(m[3]*m[7]-m[4]*m[6]) > 0;
  }
  function rotationDegrees(a,b) {
    if (!isRotation(a) || !isRotation(b)) return null;
    // Relative rotation b * transpose(a). atan2 stays stable near 0 and 180 degrees.
    const r = (i,j) => rowDot(b,3*i,a,3*j);
    const sin2 = Math.hypot(r(2,1)-r(1,2), r(0,2)-r(2,0), r(1,0)-r(0,1));
    const cos2 = r(0,0)+r(1,1)+r(2,2)-1;
    return Math.atan2(sin2,cos2)*180/Math.PI;
  }
  function describeGeometry(key, before, after) {
    if (key === "size") {
      const dimensions = v => v ? v.join(" × ") + " studs" : "unavailable";
      return "Size " + dimensions(before) + " → " + dimensions(after);
    }
    const angle = rotationDegrees(before,after);
    if (angle === null) return "Rotation changed (missing or invalid matrix)";
    return "Rotation " + (angle < 0.01 ? "<0.01" : +angle.toFixed(2)) + "°";
  }

  function compare(before, after, scope = matchScope(before, after)) {
    const labels = new Map(); // Original asset names, by catalog entry.
    function snapshot(report, prefix, sourceMap) {
      const catalog = new Map();
      const local = p => localPath(p, prefix);
      for (const row of report.rows) {
        if (!inScope(row.path, prefix)) continue;
        const {type, anchored, position, size, rotation, script, link, constraint, enabled} = row;
        if (sources.has(row)) sourceMap.set(local(row.path), sources.get(row));
        catalog.set(local(row.path), {type, anchored, position, size, rotation, script,
          link:link?.map(local), constraint:constraint?.map(local), enabled, assets: []});
      }
      for (const a of report.assets) {
        if (!inScope(a.path, prefix)) continue;
        const entry = catalog.get(local(a.path));
        if (!labels.has(entry)) labels.set(entry, []);
        labels.get(entry).push(a.property + "=" + pinned(a));
        entry.assets.push(assetKey(a));
      }
      // A file can store the same asset under both its old and new name.
      for (const entry of catalog.values()) entry.assets = [...new Set(entry.assets)].sort();
      return catalog;
    }
    const oldSources = new Map(), newSources = new Map();
    const left = snapshot(before, scope.before, oldSources);
    const right = snapshot(after, scope.after, newSources), changes = [];
    for (const [path, entry] of right) {
      const old = left.get(path);
      if (!old) changes.push({kind: "added", path, detail: entry.type});
      else {
        const edits = Object.keys(entry).filter(k => JSON.stringify(old[k]) !== JSON.stringify(entry[k]));
        const change = {kind: "changed", path};
        const details = edits.map(k => {
          if (k === "assets") {
            const names = e => JSON.stringify((labels.get(e) || []).sort());
            return "assets " + names(old) + " → " + names(entry);
          }
          const before = old[k] ?? null, after = entry[k] ?? null;
          if (k === "rotation" || k === "size") {
            change.geometry ??= {};
            change.geometry[k] = {before, after};
            return describeGeometry(k, before, after);
          }
          return k + " " + JSON.stringify(before) + " → " + JSON.stringify(after);
        });
        if (oldSources.get(path) !== newSources.get(path))
          details.push("Source text or availability changed");
        if (details.length) changes.push({...change, detail: details.join(" · ")});
      }
    }
    for (const [path, entry] of left)
      if (!right.has(path)) changes.push({kind: "removed", path, detail: entry.type});
    return changes;
  }
  // Consumers limit the size in bytes, which can differ from string length.
  const reportLimit = 32 * 1024 * 1024;
  function reportBlob(data, limit = reportLimit) {
    const json = spaces => new Blob([JSON.stringify(data, null, spaces)], {type:"application/json"});
    const formatted = json(2);
    return formatted.size <= limit ? formatted : json(0);
  }
  scope.RigTrace = {analyze, compare, compareFindings, matchScope, currentPath, rotationDegrees, assetRef,
    reportLimit, reportBlob};
})(typeof module === "object" ? module.exports : globalThis);
