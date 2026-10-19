# Standalone model-name picker: no loading, no device. It just outputs the
# chosen diffusion model's filename so it can be wired into a loader's
# unet_name / diffusion_model_name input.
#
# The widget is named "diffusion_model_name" on purpose: this pack's
# web/unet_thumbnails_v2.js attaches its thumbnail-grid picker to any node
# with a widget named "unet_name" or "diffusion_model_name", so this node
# gets the same picker automatically -- no JS changes needed.
#
# To use it: on the loader node, right-click the unet_name/diffusion_model_name
# input -> "Convert Widget to Input", then connect this node's output to it.
# ComfyUI validates linked inputs by type name only (both sides are "COMBO"),
# not against the destination's specific option list, so this works even
# though the two nodes' own model lists were built independently.

import folder_paths


class BasementModelPicker:
    NAME = "Basement Model Picker"
    CATEGORY = "Basement/Loaders"

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "diffusion_model_name": (folder_paths.get_filename_list("diffusion_models"),),
            }
        }

    RETURN_TYPES = ("COMBO",)
    RETURN_NAMES = ("diffusion_model_name",)
    FUNCTION = "pick"

    def pick(self, diffusion_model_name):
        return (diffusion_model_name,)
