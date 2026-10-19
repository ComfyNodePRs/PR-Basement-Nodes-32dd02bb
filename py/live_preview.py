class BasementLivePreview:
    CATEGORY = "Basement/Preview"
    DESCRIPTION = "Shows an existing sampler's live denoising preview. Select a sampler in the node; no wires are required. Enable live previews in ComfyUI."
    RETURN_TYPES = ()
    FUNCTION = "watch"
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    def watch(self):
        return ()
