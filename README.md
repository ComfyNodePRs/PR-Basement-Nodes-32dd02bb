# Basement Nodes

Custom ComfyUI nodes for visual model and LoRA selection, live previews, metadata, saving, and story workflows. Existing node identifiers and workflow compatibility are preserved.

## Install

To install manually, clone into your ComfyUI installation:

```sh
cd ComfyUI/custom_nodes
git clone https://github.com/Jacid23/Basement-Nodes.git comfyui-basement-loaders
```

Using **ComfyUI's Python environment**, install `requirements.txt`, then restart ComfyUI and refresh the browser. Keep just one copy of the pack. A Manager install and a manual `comfyui-basement-loaders` folder register the same nodes.

ComfyUI supplies PyTorch, NumPy, Pillow, safetensors and aiohttp. Install and enable **ComfyUI LoRA Manager** for the LoRA Loader, Dealer, library search, send-to-loader integration, and automatic save recipe collection. ExifTool is optional for additional image metadata formats. The Conditioning Preset requires the `ConditioningKrea2Rebalance` node from Eric Krea2. ComfyUI-MultiGPU is optional.

To update, run `git pull --ff-only` inside this folder, restart ComfyUI, and refresh the browser. Model files, preview images, generated media, and local runtime caches are not included in this repository.

## Included nodes

| Node | Purpose |
| --- | --- |
| Basement Loader | Diffusion model, CLIP and VAE loading with device controls |
| Diffusion Model Loader (Thumbnails + GPU) | Diffusion model loading with thumbnail selection |
| Basement Model Picker | Model selection |
| Basement LoRA Loader | Scrollable thumbnail LoRA stack |
| Basement Lora Dealer | One LoRA rack with customizable groups |
| Basement Live Preview | Sampler preview and progress |
| Basement Image Metadata | Read metadata from uploaded or selected images |
| BasementUI Metadata Viewer | Inspect metadata and output individual fields |
| Save for BasementUI | Save images with recipe metadata |
| BasementUI Re-save Library | Re-save library images with normalized metadata |
| BasementUI Compare Sheet | Save comparison images and a contact sheet |
| BasementUI Conditioning Preset | Krea2 conditioning presets |
| BasementUI Sampler Control | Shared sampler parameters |
| Basement Story Loader | Queue shots from a Markdown story |
| Basement Scene Preset | Thumbnail presets for characters, locations, camera shots, and lighting, with optional LoRAs |
| Basement Action Batcher | Separate action lists for each character |
| Basement Scene Composer | Live prompt composition, paired actions, cycling, and a combined LoRA stack |

See [Scene prompts](SCENE_PROMPTS.md) for setup and the [starter workflow](examples/scene-prompts.json). Saved scene presets in `presets/scenes/` and their thumbnails in the ComfyUI input folder are local user data; back them up separately.

The thumbnail picker also extends supported existing model loaders. Preview images are read beside the model files; resized thumbnails are generated in `cache/`.

## Local paths

Choose your own output folder on Compare Sheet; the current node default is `D:\Shared Outputs\ComfyUI\Compare\compare`. Story Loader reads numbered Markdown files from `~/Documents/Adventure` (for example `01 - Title.md`). Each shot uses this format:

```markdown
### 1. Opening shot
**Aspect ratio:** 16:9 (2048 × 1152)
> Your prompt here.
```

Personal stories, fingerprint databases and thumbnail caches stay local. `py/g2_fingerprint.py` comes from the Image Tools kit's `duplicate_fingerprint_lab.py`; preserve its fingerprint contract.

## Development checks

From this folder, use Node.js 18+ with `npm ci`, then `npm test`. With ComfyUI's Python environment and ComfyUI on the import path, run:

```sh
python -m unittest discover -s tests -p "test_*.py"
```

## Basement Live Preview

In **Basement/Preview**, add **Basement Live Preview** and select a sampler in
its dropdown, or leave **Follow active sampler** selected. No wires are needed;
the regular KSampler → VAE Decode → Save connections stay as they are. Samplers
inside subgraphs are listed by instance path. The selection and node size are
saved with the workflow.

The node mirrors ComfyUI's live preview stream with step progress, keeps the last
frame after completion, and performs no sampling or VAE decoding. Enable live
previews in ComfyUI before queuing the normal workflow. Cached samplers generate
no new denoising frames. The original sampler's preview remains available.

Restart ComfyUI and refresh once to register this new node.

## Basement Lora Dealer

One grouped LoRA rack in **Basement/Loaders**, with one shared search, active-only,
grid/list and actions toolbar. **Active only** merges enabled cards into a single
grid without group headings. The original Basement LoRA Loader remains available.
Switching **Active only / Show all** refits the node: active view uses a compact
width, while Show all restores the browsing width and fits the expanded groups.
Manual sizing stays unchanged until you switch views again.

- Use **⋯ → + Group** to add any number of groups. Edit a group name inline;
  its menu enables/disables, reorders, or removes the group while keeping its LoRAs.
- Group order, then card order, determines loading order. Drag cards within a group
  or onto another group's header; Alt + arrow keys reorder within a group.
- Search has an **Add to** group selector. LoRA Manager sends use that group too;
  Shift + send replaces only that group's contents. The same LoRA can appear in
  different groups with independent strengths.
- A card's **⋯** or right-click opens group, separate-CLIP and remove options.
  The main strength arrows adjust by 0.05 without clamping.
- **⋯ → Presets** saves named setups in the workflow and imports/exports JSON.
  Groups, collapsed states, toggles, strengths and the grid/active view are retained.
- Connect MODEL/CLIP normally. The combined `loaded_loras` text can go directly
  to Save for BasementUI, or continue through another loader.

To copy an existing setup, select its Basement or LoRA Manager loader nodes,
right-click one and choose **Copy selected LoRA loaders to Basement Lora Dealer**.
Card stacks become named groups in connection order; the first loader's incoming
connections are copied. Originals stay connected. Reconnect the Dealer's outputs
to the downstream workflow when ready. Additional stack inputs on later source
loaders are not merged by this card-stack copy action.

Restart ComfyUI and refresh after installing the Dealer to register its new node.

Model thumbnail rings use stored quantization metadata and weight types, not
filenames: BF16 violet, FP16 blue, FP8 coral red, INT8 green, NVFP4 orange, INT4 yellow,
NF4 pink. The picker includes a legend; hover a ring to see its detected format.
Mixed formats use purple; unknown or unsupported files use gray. Detection reads
Safetensors headers and small quantization records without loading model weights.
The colors describe the saved model, independent of a loader's compute dtype.

## Basement LoRA Loader

`BasementLoraLoader` lives in **Basement/Loaders**. Its grid, controls, and
styles belong to this pack, so updating LoRA Manager does not replace them.
LoRA Manager must remain installed: its library APIs, validation, and registered
loader handle model loading, LoRA stacks, Nunchaku, and trigger-word outputs.

Right-click an existing **Lora Loader (LoraManager)** and choose **Copy stack to
Basement LoRA Loader**. This creates a separate node, preserving all entries,
disabled states, strengths, and incoming connections. Reconnect the new node's
outputs when ready; the original node and its output connections stay intact.

Use the **search icon** to open a thumbnail search popup. Choose **Library** to
add LoRAs or **This stack** to find and jump to an existing card. Library items
already in the stack are dimmed; adding a LoRA keeps the popup open for more.
Library search defaults to **All folders**; select a folder to narrow it and use
**Load more** to browse beyond the first 60 matches.
Use **Paste stack** to import `<lora:name:strength>` entries.
LoRA Manager's **Send to workflow** also lists this node; normal send appends,
and Shift + send replaces its stack. Reload existing workflows after restart
to register the Basement target, including targets inside subgraphs.
The grid scrolls within the node; full names appear on hover or keyboard focus.
Drag the reorder handle, or use Alt + arrow keys on it. **Show list** restores
visible filenames. Save the workflow to retain entries and the view choice.
Restart ComfyUI once after installing this node, then refresh its browser page.

The model picker sorts by name A–Z, name Z–A, folder, or detected quantization.
Its sort choice is saved per node. Quantization sorting reads model headers with
up to four requests at a time; unknown formats sort last.

To chain loaders, connect each loader's `MODEL` (and `CLIP` when used) to the
next loader, and its `loaded_loras` output to the next loader's `loaded_loras`
input. The text list accumulates without applying earlier LoRAs again. Connect
the final list to **Save for BasementUI**'s `loaded_loras` input to use it in the
saved recipe and G2 name. An unconnected save input keeps automatic detection;
a connected empty list records no LoRAs. Later savers inherit the recipe through
`meta_info`.

The model thumbnail picker supports Nodes 1.0 and Nodes 2.0. It uses a DOM
widget with a 150 px minimum height; click it or press Enter to browse models.

## Save for BasementUI (`BasementUISave`) + BasementUI Metadata Viewer

Find **Save for BasementUI** under **Basement/Save**. Connect either source:

- **`images`** accepts an IMAGE or batch from Load Image, VAE Decode, an upscaler, or another saver. It takes priority if both sources are connected. Without LoRA Manager, direct images still save with available metadata.
- **`latent` + `vae`** decodes internally as before. The first saver on this path requires LoRA Manager to collect the recipe.

To save several versions without decoding again, connect both `images` and
`meta_info` to the matching inputs on the next saver. The table shows a
three-saver chain for the Prompt Organizer.

| Saver | save_folder | file_format | metadata | resize_longest | suffix | Writes |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `<library>\originals` | png | full | original | | `G2_XXXX.png` (graph, parameters, Explorer slots) |
| 2 | `<library>\images` | webp | normalized | original | | `G2_XXXX.webp` (clean recipe only) |
| 3 | `<library>\thumbnails` | webp | title + tags | 512 | `.thumb` | `G2_XXXX.thumb.webp` |

The metadata viewer uses single-line negative-prompt and tags fields. Base-model
labels come from LoRA Manager when known; renamed Krea 2 models are also identified
from their Safetensors keys without loading weights. Header detection identifies
the Krea 2 family; a Turbo variant requires known library metadata.

- With LoRA Manager enabled, the first saver reads the recipe from its
  runtime metadata collector, narrowed to the nodes that feed it, and names the
  image `G2_` + recipe + its saved file's byte size, exactly as the field kit
  does (`py/g2_fingerprint.py` is a verbatim copy of the kit's
  `duplicate_fingerprint_lab.py`; keep them identical).
- A later saver reuses the upstream name as-is, prefix and suffix included, and
  adds its own `filename_prefix` / `filename_suffix`; category, tags and recipe
  flow down too. The Prompt Organizer imports only plain `G2_` names (and
  `.thumb` thumbnails).
- Connect `file_name` to supply a name instead of generating one. Use one name
  per line for a batch. Prefixes and suffixes still apply.
  A Metadata Overwrite (LoraManager) node on the canvas still
  applies automatically.
- `save_folder` has an inline folder icon (explorer); its folders fill the
  `category` dropdown. The category's `tag.txt` (in the save folder, else the
  matching folder in the library's images folder beside it) pretags the image;
  the `tags` box adds more.
- Other settings: `quality`, `lossless_webp`, `webp_method`, `embed_workflow`.
- Outputs: `latent` and `vae` (passed through when connected),
  `images` (the full-size images before any resizing), `meta_info` (for the next
  saver or the **BasementUI Metadata Viewer**) and `file_name` (the saved name, one
  per line).

## Basement Image Metadata

Drop an image onto this node, use the upload button to browse files, or search
the image dropdown for an existing input. Connect `meta_info` to **BasementUI
Metadata Viewer**. Dropping/selecting an image, opening the workflow, or connecting
a viewer automatically reads the image and updates the viewer without queuing.
The node previews the selected image; `raw_metadata` outputs the full metadata
record as JSON text when the workflow executes.

The viewer exposes each entry as an output: prompt, negative, seed, steps, CFG,
sampler, scheduler, model/base model, LoRA text list, dimensions, encoders, name,
category, tags, original byte size, and file paths. Seed/steps/dimensions/byte size
are INT; CFG is FLOAT; other fields are STRING. Convert a destination widget to
an input and connect the matching output. Connected widget inputs fill immediately
when metadata arrives; ordinary downstream nodes receive the values on execution.
Missing numeric values block their output rather than substituting zero. Combo
inputs need a suitable text-to-combo adapter. For batches, outputs use the last
image; paging changes the display and the image used by the Apply button.

The viewer also accepts an image directly through **Drop image here or choose
image**. Reading an image automatically updates Basement Loader (model, encoder,
encoder type and VAE), Sampler Control (including seed, steps, CFG, sampler and
scheduler), and the LoRA stack without control links or queuing. Disable automatic
application to inspect first, then use **Apply image settings**. Target selectors
choose specific nodes when more than one exists; **Leave unchanged** skips a group.
Missing metadata and linked inputs stay unchanged. Filenames must resolve uniquely
to installed files; missing LoRAs stop application. Structured ComfyUI metadata
preserves paths, stack order and separate model/CLIP strengths. Settings absent
from the image cannot be reconstructed. Saved workflows restore the image and
target selections without automatically applying old metadata on opening.

Reads ComfyUI prompt graphs, InvokeAI metadata/graphs, A1111 parameters, SD WebUI
JSON, and the Image Tools kit's older Explorer slots. Uses ExifTool from PATH or
`%LOCALAPPDATA%\Programs\ExifTool\ExifTool.exe` for EXIF/XMP and other formats;
without ExifTool, embedded PNG text is still read. Only the selected image is read,
and missing fields stay `N/A`. No kit jobs or image modifications run.
