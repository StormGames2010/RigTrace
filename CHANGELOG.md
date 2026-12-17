# Changelog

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
