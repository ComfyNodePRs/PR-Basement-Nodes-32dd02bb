# Diffusion model + CLIP + VAE loaded by one node, each with its OWN GPU
# device selector -- like a small fixed subgraph (3 loaders) collapsed into
# a single node.
#
# It does not reimplement model loading: it calls ComfyUI's own core
# UNETLoader / CLIPLoader / VAELoader internally, so every format/quirk
# core supports (fp8 dtypes, TAE VAEs, every CLIP "type", etc.) keeps
# working automatically as core is updated. Each of the three calls is
# wrapped in the same device-pinning guard ComfyUI-MultiGPU uses
# internally (temporarily switch torch's current CUDA device, then
# restore) -- but this pack does not import or require that custom node
# pack; only core ComfyUI (folder_paths, nodes, torch).
#
# "diffusion_model_name" is this pack's own naming (see also
# diffusion_loader.py). web/unet_thumbnails_v2.js attaches a thumbnail-grid
# picker to any node with a widget named "unet_name" OR
# "diffusion_model_name", so this node's diffusion-model picker gets
# thumbnails automatically. clip_name/vae_name stay plain dropdowns.

import folder_paths

from .device_utils import device_list, cuda_device_guard


class BasementLoader:
    NAME = "Basement Loader"
    CATEGORY = "Basement/Loaders"

    @classmethod
    def INPUT_TYPES(cls):
        import nodes as core_nodes  # lazy: core `nodes` module, avoids import-order issues

        devices = device_list()
        default_device = devices[1] if len(devices) > 1 else devices[0]
        clip_types = core_nodes.CLIPLoader.INPUT_TYPES()["required"]["type"][0]
        vae_names = core_nodes.VAELoader.vae_list(core_nodes.VAELoader)

        return {
            "required": {
                "diffusion_model_name": (folder_paths.get_filename_list("diffusion_models"),),
                "weight_dtype": (
                    ["default", "fp8_e4m3fn", "fp8_e4m3fn_fast", "fp8_e5m2"],
                    {"advanced": True},
                ),
                "diffusion_model_device": (devices, {"default": default_device}),

                "clip_name": (folder_paths.get_filename_list("text_encoders"),),
                "clip_type": (clip_types,),
                "clip_device": (devices, {"default": default_device}),

                "vae_name": (vae_names,),
                "vae_device": (devices, {"default": default_device}),
            }
        }

    RETURN_TYPES = ("MODEL", "CLIP", "VAE")
    RETURN_NAMES = ("MODEL", "CLIP", "VAE")
    FUNCTION = "load_all"

    def load_all(
        self,
        diffusion_model_name, weight_dtype, diffusion_model_device,
        clip_name, clip_type, clip_device,
        vae_name, vae_device,
    ):
        import nodes as core_nodes

        with cuda_device_guard(diffusion_model_device):
            (model,) = core_nodes.UNETLoader().load_unet(diffusion_model_name, weight_dtype)

        with cuda_device_guard(clip_device):
            (clip,) = core_nodes.CLIPLoader().load_clip(clip_name, clip_type)

        with cuda_device_guard(vae_device):
            (vae,) = core_nodes.VAELoader().load_vae(vae_name)

        return (model, clip, vae)
