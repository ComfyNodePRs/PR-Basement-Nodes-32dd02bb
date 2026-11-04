# comfyui-basement-loaders
# Frontend picker + a small server-side thumbnail route.
#
# The JS (web/unet_thumbnails.js) adds a thumbnail grid picker to any node that
# has a `unet_name` widget (UNETLoaderMultiGPU, UNETLoader, UnetLoaderGGUF,
# "Unet Loader (LoraManager)", etc.). It never touches loading or devices.
#
# This module adds  /unet_thumbnails/thumb?name=<model>&size=256  which finds a
# model's preview image on disk, downscales it, and disk-caches the result so
# the grid loads fast (the built-in preview endpoint only serves full-size art).

import os
import hashlib
import logging
import asyncio
import subprocess

import folder_paths

from .py.model_quantization import model_quantization

from .py.diffusion_loader import DiffusionThumbnailLoaderMultiGPU
from .py.diffusion_clip_vae_loader import BasementLoader
from .py.model_picker import BasementModelPicker
from .py.lora_loader import BasementLoraLoader, BasementLoraDealer
from .py.live_preview import BasementLivePreview
from .py.image_metadata import BasementImageMetadata
from .py.basementui_save import BasementUISave, BasementUIMetaViewer
from .py.basementui_resave import BasementUIResaveLibrary
from .py.basementui_compare import BasementUICompareSheet, BasementUIConditioningPreset, BasementUISamplerControl
from .py.story_loader import BasementStoryLoader, register_routes as _register_story_routes
from .py.scene_prompts import BasementScenePreset, BasementActionBatcher, BasementSceneComposer, register_routes as _register_scene_routes

logger = logging.getLogger(__name__)

NODE_CLASS_MAPPINGS = {
    "DiffusionThumbnailLoaderMultiGPU": DiffusionThumbnailLoaderMultiGPU,
    "BasementLoader": BasementLoader,
    "BasementLoraLoader": BasementLoraLoader,
    "BasementLoraDealer": BasementLoraDealer,
    "BasementLivePreview": BasementLivePreview,
    "BasementImageMetadata": BasementImageMetadata,
    "BasementModelPicker": BasementModelPicker,
    "BasementUISave": BasementUISave,
    "BasementUIMetaViewer": BasementUIMetaViewer,
    "BasementUIResaveLibrary": BasementUIResaveLibrary,
    "BasementUICompareSheet": BasementUICompareSheet,
    "BasementUIConditioningPreset": BasementUIConditioningPreset,
    "BasementUISamplerControl": BasementUISamplerControl,
    "BasementStoryLoader": BasementStoryLoader,
    "BasementScenePreset": BasementScenePreset,
    "BasementActionBatcher": BasementActionBatcher,
    "BasementSceneComposer": BasementSceneComposer,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "DiffusionThumbnailLoaderMultiGPU": "Diffusion Model Loader (Thumbnails + GPU)",
    "BasementLoader": "Basement Loader",
    "BasementLoraLoader": "Basement LoRA Loader",
    "BasementLoraDealer": "Basement Lora Dealer",
    "BasementLivePreview": "Basement Live Preview",
    "BasementImageMetadata": "Basement Image Metadata",
    "BasementModelPicker": "Basement Model Picker",
    "BasementUISave": "Save for BasementUI",
    "BasementUIMetaViewer": "BasementUI Metadata Viewer",
    "BasementUIResaveLibrary": "BasementUI Re-save Library",
    "BasementUICompareSheet": "BasementUI Compare Sheet",
    "BasementUIConditioningPreset": "BasementUI Conditioning Preset",
    "BasementUISamplerControl": "BasementUI Sampler Control",
    "BasementStoryLoader": "Basement Story Loader",
    "BasementScenePreset": "Basement Scene Preset",
    "BasementActionBatcher": "Basement Action Batcher",
    "BasementSceneComposer": "Basement Scene Composer",
}
WEB_DIRECTORY = "./web"

CACHE_DIR = os.path.join(os.path.dirname(__file__), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)

# Preview naming conventions, most specific first.
_IMG_SUFFIXES = [
    ".preview.png", ".preview.jpg", ".preview.jpeg", ".preview.webp",
    ".preview.gif", ".png", ".jpg", ".jpeg", ".webp", ".gif",
]

# Folders to search for a given model name (covers unet/diffusion aliases).
_FOLDERS = ["diffusion_models", "unet", "checkpoints"]


def _find_preview(name):
    """Return the absolute path of a model's preview image, or None."""
    import folder_paths  # imported lazily; always present under ComfyUI

    full = None
    for folder in _FOLDERS:
        try:
            full = folder_paths.get_full_path(folder, name)
        except Exception:
            full = None
        if full:
            break
    if not full:
        return None
    base = os.path.splitext(full)[0]
    for suf in _IMG_SUFFIXES:
        p = base + suf
        if os.path.isfile(p):
            return p
    return None


def _register_routes():
    try:
        from server import PromptServer
        from aiohttp import web
    except Exception as e:
        logger.warning("[unet-thumbnails] could not import server/aiohttp: %s", e)
        return

    @PromptServer.instance.routes.get("/unet_thumbnails/thumb")
    async def _thumb(request):
        name = request.rel_url.query.get("name")
        if not name:
            return web.Response(status=400)
        try:
            size = int(request.rel_url.query.get("size", "256"))
        except ValueError:
            size = 256
        size = max(64, min(size, 1024))

        src = _find_preview(name)
        if not src:
            return web.Response(status=404)

        try:
            mtime = int(os.path.getmtime(src))
        except Exception:
            mtime = 0
        key = hashlib.md5(f"{name}|{size}|{mtime}".encode("utf-8")).hexdigest()
        cache_path = os.path.join(CACHE_DIR, key + ".webp")

        if not os.path.isfile(cache_path):
            try:
                from PIL import Image, ImageSequence
                im = Image.open(src)
                # take first frame of animated previews
                im = next(ImageSequence.Iterator(im))
                im = im.convert("RGB")
                im.thumbnail((size, size))
                im.save(cache_path, "WEBP", quality=80, method=4)
            except Exception as e:
                logger.warning("[unet-thumbnails] thumb gen failed for %s: %s", src, e)
                return web.FileResponse(src)  # fall back to original

        # no-cache (not no-store): the browser may still keep the bytes, but
        # must revalidate with the server each time via If-Modified-Since/
        # ETag (aiohttp's FileResponse handles that against cache_path's own
        # mtime). So swapping a source image, or clearing cache/ so a file
        # regenerates, is picked up on the next load -- no more stale
        # thumbnails surviving a source-image update.
        return web.FileResponse(
            cache_path, headers={"Cache-Control": "no-cache"}
        )

    @PromptServer.instance.routes.get("/unet_thumbnails/quant")
    async def quantization(request):
        name = request.rel_url.query.get("name")
        if not name:
            return web.json_response({"quantization": "Unknown"}, status=400)
        path = next((path for folder in _FOLDERS if (path := folder_paths.get_full_path(folder, name))), None)
        if not path:
            return web.json_response({"quantization": "Unknown"}, status=404)
        try:
            label = await asyncio.to_thread(model_quantization, path)
        except (OSError, ValueError, KeyError, TypeError):
            label = "Unknown"
        return web.json_response({"quantization": label})

    @PromptServer.instance.routes.get("/basementui/image-metadata")
    async def image_metadata(request):
        try:
            result = await asyncio.to_thread(BasementImageMetadata().read, request.rel_url.query.get("image", ""))
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            return web.json_response({"error": str(error)}, status=400)
        return web.json_response({"items": result["result"][0], "preview": result["ui"]}, headers={"Cache-Control": "no-store"})

    @PromptServer.instance.routes.get("/basementui/metadata-loras")
    async def metadata_loras(request):
        names = await asyncio.to_thread(folder_paths.get_filename_list, "loras")
        return web.json_response(names)

    logger.info("[unet-thumbnails] registered /unet_thumbnails/thumb")


_register_routes()
_register_story_routes()
_register_scene_routes()

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
