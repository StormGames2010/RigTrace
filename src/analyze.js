/* Data in this module is independent of the UI and of the XML DOM. */
(function (scope) {
  "use strict";
  const parts = new Set(("Part WedgePart CornerWedgePart MeshPart UnionOperation NegateOperation " +
    "TrussPart SpawnLocation Seat VehicleSeat PartOperation IntersectOperation " +
    "SkateboardPlatform FlagStand").split(" "));
  const joints = new Set(["Motor6D", "Motor", "Weld", "ManualWeld", "WeldConstraint",
    "Snap", "Glue", "RigidConstraint", "AnimationConstraint"]);
  const scripts = new Set(["Script", "LocalScript", "ModuleScript"]);
  // Keep source text out of serializable reports and change descriptions.
  const sources = new WeakMap();
  const attachment = obj => obj && ["Attachment", "Bone"].includes(obj.type);
  const esc = s => s.replaceAll("%", "%25").replaceAll("/", "%2F").replaceAll("#", "%23");

  function analyze(input) {
    const rows = [], byId = new Map(), findings = [], edges = [], assets = [];
    const siblings = new Map(), counts = new Map();
    const add = (level, code, row, detail) =>
      findings.push({level, code, index: row.index, path: row.path, detail});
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
        row.position = obj.position || null;
      }
      if (scripts.has(row.type)) {
        if (typeof obj.source === "string") sources.set(row, obj.source);
        row.script = row.type === "ModuleScript" ? "module" : obj.disabled ? "disabled" : "enabled";
        add(row.script === "enabled" ? "review" : "note", "SCRIPT", row,
          row.type + " (" + row.script + "). Inspect its source and context in Studio.");
      }
      for (const a of obj.assets || []) assets.push({...a, index, path});
    }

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
    function endpoint(id, viaAttachment) {
      let r = byId.get(id);
      if (viaAttachment) {
        if (!attachment(r)) return;
        while (attachment(r)) r = rows[r.parent];
      }
      if (r && parts.has(r.type)) return r;
    }
    for (const row of rows) {
      const obj = input[row.index], refs = obj.refs || {};
      if (!joints.has(row.type)) continue;
      const via = ["RigidConstraint", "AnimationConstraint"].includes(row.type);
      const keys = via ? ["Attachment0", "Attachment1"] : ["Part0", "Part1"];
      const ends = keys.map(k => endpoint(refs[k] || refs[k + "Internal"], via));
      const [a, b] = ends;
      row.link = [a?.path || null, b?.path || null];
      row.enabled = !obj.disabled;
      if (!a || !b) {
        const missing = keys.filter((_, i) => !ends[i]).join(" and ");
        add(obj.disabled ? "note" : "error", "BROKEN_LINK", row,
          missing + " missing, ambiguous or outside this export. Check the joint in Studio.");
      } else if (a === b) {
        add(obj.disabled ? "note" : "error", "SELF_LINK", row, "Both ends point to the same part.");
      } else if (!obj.disabled) {
        edges.push([a.index, b.index, row.index]);
        join(a.index, b.index);
      }
    }
    const groups = new Map();
    for (const row of rows) {
      if (!parts.has(row.type)) continue;
      const id = root(row.index);
      if (!groups.has(id)) groups.set(id, {members: [], anchors: []});
      const group = groups.get(id);
      group.members.push(row.index);
      if (row.anchored) group.anchors.push(row.index);
    }
    const components = [...groups.values()].sort((a,b) => b.members.length - a.members.length);
    components.forEach((g, i) => {
      for (const m of g.members) rows[m].component = i;
      const rep = rows[g.members[0]];
      if (g.anchors.length > 1)
        add("review", "MULTIPLE_ANCHORS", rep, g.anchors.length + " anchors in one connected group. Check movement.");
      if (!g.anchors.length && g.members.length === 1 && components.length > 1)
        add("review", "LOOSE_PART", rep, "Unanchored part with no supported enabled joint. Check if intentional.");
    });
    const priority = {error: 0, review: 1, note: 2};
    findings.sort((a,b) => priority[a.level] - priority[b.level]);
    return {schema: 1, rows, edges, components, assets, findings,
      totals: {instances: rows.length, parts: components.reduce((n,g) => n + g.members.length, 0),
        links: edges.length, groups: components.length, scripts: rows.filter(r => r.script).length,
        assetIds: new Set(assets.map(a => a.id)).size}};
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
  const inScope = (path, prefix) => !prefix || path === prefix || path?.startsWith(prefix+"/");
  const localPath = (path, prefix) => prefix && inScope(path, prefix) ?
    path.slice(prefix.lastIndexOf("/")) : path;

  // Match findings by what the user sees, independent of XML IDs and row order.
  // A change of severity or affected endpoint introduces a new finding.
  function compareFindings(before, after, scope = matchScope(before, after)) {
    function key(f, prefix) {
      return JSON.stringify([localPath(f.path, prefix), f.code, f.level, f.detail]);
    }
    const previous = new Map(), added = [];
    for (const f of before.findings)
      if (inScope(f.path, scope.before)) previous.set(key(f, scope.before), f);
    for (const f of after.findings) {
      if (!inScope(f.path, scope.after)) continue;
      if (!previous.delete(key(f, scope.after))) added.push(f);
    }
    // Resolved paths belong to the baseline. Their indices cannot select current rows.
    const resolved = Array.from(previous.values(), ({level, code, path, detail}) =>
      ({level, code, path, detail}));
    return {new: added, resolved};
  }

  function compare(before, after, scope = matchScope(before, after)) {
    function snapshot(report, prefix, sourceMap) {
      const catalog = new Map();
      const local = p => localPath(p, prefix);
      for (const row of report.rows) {
        if (!inScope(row.path, prefix)) continue;
        const {type, anchored, position, script, link, enabled} = row;
        if (sources.has(row)) sourceMap.set(local(row.path), sources.get(row));
        catalog.set(local(row.path), {type, anchored, position, script, link:link?.map(local), enabled, assets: []});
      }
      for (const a of report.assets) {
        if (inScope(a.path, prefix))
          catalog.get(local(a.path))?.assets.push(a.property + "=" + a.id);
      }
      for (const entry of catalog.values()) entry.assets.sort();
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
        const details = edits.map(k => k + " " + JSON.stringify(old[k] ?? null) +
          " → " + JSON.stringify(entry[k] ?? null));
        if (oldSources.get(path) !== newSources.get(path))
          details.push("Source text or availability changed");
        if (details.length) changes.push({kind: "changed", path, detail: details.join(" · ")});
      }
    }
    for (const [path, entry] of left)
      if (!right.has(path)) changes.push({kind: "removed", path, detail: entry.type});
    return changes;
  }
  scope.RigTrace = {analyze, compare, compareFindings, matchScope};
})(typeof module === "object" ? module.exports : globalThis);
