# Changelog

## 0.4.1

- Keep all fields when exporting a large report. If the indented JSON exceeds 32 MiB, RigTrace removes indentation and warns when the file is still too large for readers with that limit.
- Preserve a leading U+FEFF character in binary names and script text so the same content compares equally across binary and XML exports.
- Recognize long asset URLs containing multibyte characters in binary string properties.

## 0.4.0

- Open binary models and places (.rbxm and .rbxl) with LZ4 or Zstandard compression. Decoding runs locally without dependencies. Pinned asset versions, font families and duplicate checks work as in XML.
- Compare binary files with XML exports. Coordinates are rounded to the shortest number that names the same 32-bit float, so the format alone causes no changes.
- Match asset properties that newer Studio versions renamed, such as MeshId and MeshContent, instead of reporting a change.
- Show parts held by a hinge, rope, spring or similar constraint as a note instead of a loose part to review. Changes include the parts these constraints connect.
- Document that the enabled state of a WeldConstraint cannot be read from saved files.

## 0.3.2

- Compare pinned asset versions and font family references. Keep long IDs exact and ignore changes in leading zeros.
- Show pinned versions in Assets and the JSON export. Skip unrelated URLs and ambiguous asset queries.
- Reject malformed UTF-8 and duplicate XML properties before they can change the interpreted model.

## 0.3.1

- Wait for a pending model import before comparing an earlier file. Cancel the comparison when the import fails or a different model takes its place.
- Fit the earlier and current outlines inside the map, including single-part changes and rotated boxes. PNG exports use the same view.
- Accept declaration-like text inside XML comments, processing instructions and CDATA while continuing to reject real DTDs.
- Read mixed-case values for Anchored, Disabled and Enabled consistently.

## 0.3.0

- Detect changes in part size and CFrame rotation even when the part stays in place. Inspect dimensions in studs and export both fields in JSON.
- Filter changed parts by size or rotation. Compare the old and new bounding boxes at the same center, with an interactive 90° hand rotation in Atlas.
- Keep unrelated parts and external connections out of scoped model comparisons. Select the right object when a Folder shares the model's name.
- Keep multiple-anchor findings stable when named parts change order.

## 0.2.0

- Switch between broken and repaired versions of Atlas. Follow the dashed guide to the disconnected hand.
- Filter findings introduced since an earlier export and review resolved counts. JSON now includes both lists.
- Save the current projection as a PNG without model names, paths or script source.
- Open the live demo on GitHub Pages or download a standalone HTML file from GitHub Releases.

## 0.1.0

- Inspect Studio XML exports locally with an interactive joint map.
- Find broken links, isolated parts, scripts, repeated names and asset IDs.
- Compare structural changes across exports, including matching a model inside Workspace.
- Export a JSON report without script source.
- Build a portable HTML file without downloading packages.
