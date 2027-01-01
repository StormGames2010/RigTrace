# RigTrace

**[Open the interactive demo](https://stormgames2010.github.io/RigTrace/)** · **[Download RigTrace.html](https://github.com/StormGames2010/RigTrace/releases/latest/download/RigTrace.html)** · [Release notes](https://github.com/StormGames2010/RigTrace/releases/latest)

Trace a loose hand back to its broken joint. Review which scripts arrived with a model. Compare a rig against the copy in a saved place.

RigTrace is a local, read-only inspector for Roblox models and places. It runs in a modern desktop browser without a server, dependencies or an account.

[Deutsch](README.de.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

![Atlas after the wrist repair, with both hand outlines and a 90° turn](docs/atlas.png)

## Try it in a minute

1. Download the source archive, extract it and open `index.html`. If you have the portable release, open `RigTrace.html` directly.
2. Select **BROKEN_LINK** in the built-in Atlas example. Its right wrist is missing Part1. Select **LOOSE_PART** to highlight the hand on the map.
3. Use **Show repaired rig** and open **Changes**. Check **Size or rotation**, then select **RightHand**. The hand turned 90° and got narrower. Its joint now connects and the extra script is gone. The example is synthetic and contains no executable script source.
4. Drop a Studio model (`.rbxm`, `.rbxmx`) or place (`.rbxl`, `.rbxlx`) into the window. Choose **Compare with…** and select an **older** file. Changes point from the older file to the currently open one.

Scroll to zoom around the pointer, drag to pan, switch between front, side and top projections, or select an instance by path. **Fit** resets the view. The map uses saved part centers. Overlapping parts can be selected individually from **Instances**.

## What to check in Studio

| Finding | What to inspect |
| --- | --- |
| BROKEN_LINK | Check the named endpoint. A valid joint might reference a part outside the export. |
| SELF_LINK | Check whether both ends resolve to the same part. |
| DUPLICATE_ID | Re-export the model with unique referents. Ambiguous references are excluded. |
| MULTIPLE_ANCHORS | Inspect movement in the connected group. Multiple anchors can be intentional. |
| LOOSE_PART | Check the isolated unanchored part for a missing joint. It is only a note when an enabled hinge, prismatic, cylindrical, ball socket, universal, rope, rod or spring constraint holds the part. |
| SCRIPT | Review the script in context. This includes nested scripts, disabled scripts and modules. |
| DUPLICATE_NAME | Inspect name-based lookups. Siblings with identical names are legal. |

**Groups** are connected components computed across supported part classes and enabled Motor6D, Motor, Weld, ManualWeld, WeldConstraint, Snap, Glue, RigidConstraint and AnimationConstraint links. The latter two follow attachments or bones to their owning part. See [the analyzer](src/analyze.js) for the exact class list. Studio saves whether a WeldConstraint is enabled in an undocumented field. RigTrace does not interpret it and treats these welds as enabled. Studio physics, dynamic constraints, running code and mesh surfaces are outside this model.

**Assets** lists direct references from content, content ID, string and font family fields. An explicit version appears next to the ID. Try comparing `rbxassetid://42&version=2` with `rbxassetid://42&version=3`. **Changes** shows the version change even though the ID stayed the same. In XML, write the ampersand as `&amp;`.

The reader accepts direct numeric `rbxassetid` references and HTTP(S) asset URLs on `roblox.com/asset`, `www.roblox.com/asset` and `assetdelivery.roblox.com/v1/asset`. An asset URL needs one `id` and may include `version` or `versionNumber`. Ambiguous URLs are skipped. IDs and versions remain decimal strings, with leading zeros removed. JSON entries include `version` only for pinned references. No requests are made to check ownership, availability or permissions.

## Comparing versions

You can select the earlier file while the current model is still loading. RigTrace waits for that import to finish. A failed import cancels the queued comparison and keeps the previous report. Opening a different model or loading Atlas cancels outstanding comparisons.

Use **Fit** before saving a PNG to frame the part centers and both outlines of changed parts. The frame stays still as you switch between parts. Zoom in to inspect small changes in a large place.

Under **Findings**, choose **New only** to show findings introduced since the earlier export. The counters and JSON field `findingDelta` track new and resolved findings by path, code, severity and message. A changed severity counts as a resolution and a new finding. Resolved means a finding no longer matches, which can also happen when a part is renamed or removed.

Use **PNG** to save the current projection, selection and zoom without instance paths or source text. Review the image before posting it. Geometry can identify a private project.

Paths use names and sibling order, escaping %, / and #. Referent renumbering alone is ignored. So is the choice of format: you can compare a binary file with an XML export. Asset properties that newer Studio versions renamed, such as `MeshId` to `MeshContent`, are matched by their old and new names. Moves and renames appear as removal plus addition. Reordering siblings with identical names can produce misleading comparisons.

When one export consists of a single Model and the other has exactly one direct Model child of Workspace with that name, comparison is scoped to that model. The scope appears in **Changes**. The comparison and **New only** evaluate connections inside the model. A joint pointing outside it can therefore appear unresolved even if it works in the full place. The main report still covers the entire current file. Otherwise full paths are used.

Select **Size or rotation** to isolate changed dimensions and orientations on matched parts. When the part has a center, size and valid orientation, the map draws bounding boxes at its **current center**. A dashed amber outline shows the earlier box and a solid mint outline shows the current box. Switch projections to see a change along another axis. Boxes represent part dimensions, including for meshes and wedges. The actual surface and the previous center are omitted.

Search **Changes** for `rotation` or `size` to find parts that turned or changed size in place. Dimensions follow X, Y, Z in studs. Rotation shows the shortest turn between two valid orientations in degrees (0–180°). Changes below 0.01° can reflect rounding. Missing or invalid matrices give no angle. In JSON, `changes[].geometry` preserves previous and current values as `before` and `after`. Matrices contain nine numbers in row order. Missing or incomplete values appear as `null`.

Other tracked fields include class, part center, anchoring, resolved joint endpoints, joint and script state, asset references and differences in available script source text. Animation poses, mesh surfaces, other properties and unavailable source cannot be fully compared. Identical results do not imply identical files.

## Privacy and limits

**Export JSON** saves the full report. If indentation takes the file over 32 MiB, RigTrace automatically writes compact JSON. If the compact file still exceeds 32 MiB, you get a warning and the complete download. For tools with that limit, select a smaller model in Studio and export it separately.

The app reads files in browser memory. It never evaluates Luau. Available source text is compared locally and omitted from JSON. Reports **do** include names, paths, positions, sizes, rotations, changes and asset IDs. Review them before sharing. A clean report cannot establish that an asset is safe.

RigTrace reads binary files (LZ4 or Zstandard) and UTF-8 XML. It detects the format from the content. Binary files that expand beyond 256 MiB are rejected. Other limits are 32 MiB per file, 50,000 instances, 128 nested item levels and 8,192 characters per path. Large exports may pause the tab. Invalid UTF-8 in XML, DTDs, entity declarations and duplicate property names or property blocks on one instance are rejected.

## Development

Use Node.js 22 or newer for these commands. No package install is required.

```sh
node --test tests/core.test.cjs tests/binary.test.cjs
node tools/build.cjs
```

Open `tests/browser.html` for the parser checks. The build writes `dist/RigTrace.html`. After building, run `node tests/portable.cjs` to create a separate `dist/portable-test.html` that exercises queued imports, box outlines, PNG generation and demo cancellation. GitHub Actions checks the test page in Chrome and attaches only the standalone app. For a static site, serve the repository root with its src directory intact.

This independent project is unaffiliated with Roblox.
