# Free Permanent Storage (`repo-data/`)

Files in this directory are committed to your GitHub repository so your published catalog and uploaded 3D GLB/image assets survive restarts on free hosting (like Render Free) at zero cost.

- `repo-data/catalog.json` — Published draft catalog seed
- `repo-data/published_catalog.json` — Live published catalog seed
- `repo-data/uploads/cars/` — `.glb` / `.gltf` / `.obj` / `.stl` vehicle models
- `repo-data/uploads/maps/` — Track & map models
- `repo-data/uploads/props/` — Environment props
- `repo-data/uploads/banners/` — Banner images
- `repo-data/uploads/shop/` — Shop thumbnails

Private files (`admin.json`, `admins.json`, `players.json`, `audit.json`) are **never** stored here.

### Optional Automatic Sync from Admin Panel
Set these environment variables on your Render service:
- `GITHUB_TOKEN` — Fine-grained GitHub token with `Contents: Read & write` access to `Mrtech2xx9/Car-racing`
- `GITHUB_REPO` — `Mrtech2xx9/Car-racing` (default)
- `GITHUB_BRANCH` — `main` (default)

When set, clicking **Publish** in the Admin Panel automatically saves your catalog and uploaded assets here with `[skip ci]`.
