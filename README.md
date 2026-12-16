# RigTrace

Trace a loose hand back to its broken joint. Review which scripts arrived with a model. Compare a rig against the copy in a saved place.

RigTrace is a local, read-only inspector for Roblox XML exports. It runs in a modern desktop browser without a server, dependencies or an account.

[Deutsch](README.de.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

![The Atlas demo with its disconnected right hand selected](docs/atlas.png)

## Try it in a minute

1. Download the source archive, extract it and open `index.html`. If you have the portable release, open `RigTrace.html` directly.
2. Select **BROKEN_LINK** in the built-in Atlas example. Its right wrist is missing Part1. Select **LOOSE_PART** to highlight the hand on the map.
3. Open **Changes** to see how the broken export differs from the clean example. The example is synthetic and contains no executable script source.
4. Drop a Studio XML model (`.rbxmx`) or place (`.rbxlx`) into the window. Choose **Compare with…** and select an **older** file. Changes point from the older file to the currently open one.

Scroll to zoom around the pointer, drag to pan, switch between front, side and top projections, or select an instance by path. **Fit** resets the view. The map uses saved part centers. Overlapping parts can be selected individually from **Instances**.

## What to check in Studio

| Finding | What to inspect |
| --- | --- |
| BROKEN_LINK | Check the named endpoint. A valid joint might reference a part outside the export. |
| SELF_LINK | Check whether both ends resolve to the same part. |
| DUPLICATE_ID | Re-export the model with unique XML referents. Ambiguous references are excluded. |
| MULTIPLE_ANCHORS | Inspect movement in the connected group. Multiple anchors can be intentional. |
| LOOSE_PART | Check the isolated unanchored part for a missing joint or a constraint outside the supported set. |
| SCRIPT | Review the script in context. This includes nested scripts, disabled scripts and modules. |
| DUPLICATE_NAME | Inspect name-based lookups. Siblings with identical names are legal. |

**Groups** are connected components computed across supported part classes and enabled Motor6D, Motor, Weld, ManualWeld, WeldConstraint, Snap, Glue, RigidConstraint and AnimationConstraint links. The latter two follow attachments or bones to their owning part. See [the analyzer](src/analyze.js) for the exact class list. Studio physics, dynamic constraints, running code and mesh surfaces are outside this model.

**Assets** lists recognized numeric IDs in rbxassetid URLs and Roblox URLs with an id query parameter. IDs stay strings. No requests are made to check ownership, availability or permissions.

## Comparing versions

Paths use names and sibling order, escaping %, / and #. XML referent renumbering alone is ignored. Moves and renames appear as removal plus addition. Reordering siblings with identical names can produce misleading comparisons.

When one export consists of a single Model and the other has exactly one direct Model child of Workspace with that name, comparison is scoped to that model. The scope appears in **Changes**. Objects elsewhere in the place are excluded from this comparison. Otherwise full paths are used.

Tracked fields include class, part center, anchoring, resolved joint endpoints, joint and script state, asset references and differences in available script source text. Rotation, dimensions, animation pose data, other properties and unavailable source cannot be fully compared. Identical results do not imply identical files.

## Privacy and limits

The app reads files in browser memory. It never evaluates Luau. Available source text is compared locally and omitted from JSON. Reports **do** include names, paths, positions, changes and asset IDs. Review them before sharing. A clean report cannot establish that an asset is safe.

Use UTF-8 XML. Binary .rbxm and .rbxl files are unsupported. Limits are 32 MiB per file, 50,000 instances, 128 nested item levels and 8,192 characters per path. Large exports may pause the tab. DTDs and entity declarations are rejected.

## Development

Use Node.js 22 or newer for these commands. No package install is required.

```sh
node --test tests/core.test.cjs
node tools/build.cjs
```

Open `tests/browser.html` for the XML parser checks. The build writes `dist/RigTrace.html`. The GitHub Actions workflow runs tests, loads the portable demo and attaches the single-file build. For a static site, serve the repository root with its src directory intact.

This independent project is unaffiliated with Roblox.
