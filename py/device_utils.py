# Shared device-pinning helper.
#
# Base behavior: temporarily switch torch's "current" CUDA device around a
# load call, then restore it. This is enough on a plain ComfyUI install.
#
# BUT: ComfyUI-MultiGPU, when installed, globally replaces THREE functions on
# comfy.model_management with its own wrappers, each reading its OWN tracked
# "current device" variable instead of torch.cuda.current_device():
#   - get_torch_device      -> used by UNET loading (and by vae_device(),
#                               which just calls get_torch_device() itself)
#   - text_encoder_device   -> used by CLIP loading
#   - unet_offload_device   -> where UNET weights rest when idle
# Each is driven by its own separate tracked variable (current_device,
# current_text_encoder_device, current_unet_offload_device), each with its
# own set_current_*()/get_current_*() pair. So a plain torch.cuda.set_device()
# is invisible to model loading once MultiGPU is present -- and even patching
# just get_torch_device only fixes the UNET path, not CLIP.
#
# Fix: detect the patch by introspecting whatever function is CURRENTLY
# assigned to model_management.get_torch_device. If it's MultiGPU's wrapper,
# all three set_current_*()/get_current_*() pairs live in that SAME function's
# module globals (they're all defined in the same file) -- pull out every
# pair found there and drive them all to the same target for the guard's
# duration, restoring each afterward. No hardcoded import of the MultiGPU
# package (its folder name isn't a stable import path anyway) -- this works
# purely by inspecting what's actually patched in at runtime, and degrades to
# the plain torch-only path when nothing has patched anything (MultiGPU not
# installed).

import torch
import comfy.model_management as mm
from contextlib import contextmanager

# (tracker-pair-name in that module's globals) -> nothing else needed; we
# just look for any set_current_*/get_current_* pair present.
_TRACKER_NAMES = [
    ("set_current_device", "get_current_device"),
    ("set_current_text_encoder_device", "get_current_text_encoder_device"),
    ("set_current_unet_offload_device", "get_current_unet_offload_device"),
]


def device_list():
    """['default', 'cuda:0', 'cuda:1', ..., 'cpu'] based on what's actually installed."""
    devices = ["default"]
    try:
        if torch.cuda.is_available():
            for i in range(torch.cuda.device_count()):
                devices.append(f"cuda:{i}")
    except Exception:
        pass
    devices.append("cpu")
    return devices


def _mgpu_trackers():
    """Return every set_current_*()/get_current_*() pair found in the module
    globals of whatever is currently patched onto mm.get_torch_device. Empty
    list if nothing has patched it (MultiGPU not installed)."""
    fn = getattr(mm, "get_torch_device", None)
    g = getattr(fn, "__globals__", None)
    if not g:
        return []
    found = []
    for setter_name, getter_name in _TRACKER_NAMES:
        setter, getter = g.get(setter_name), g.get(getter_name)
        if callable(setter) and callable(getter):
            found.append((setter, getter))
    return found


@contextmanager
def cuda_device_guard(device):
    """Temporarily point model loading at `device` for the duration of a load
    call. 'default'/'cpu'/an unparsable value is a no-op."""
    target = None
    if device not in (None, "default"):
        try:
            target = torch.device(device)
        except (TypeError, ValueError, RuntimeError):
            target = None

    if target is None or target.type != "cuda" or not torch.cuda.is_available():
        yield
        return

    previous_index = torch.cuda.current_device()
    switched_torch = previous_index != target.index
    if switched_torch:
        torch.cuda.set_device(target.index)

    trackers = _mgpu_trackers()
    previous_values = [getter() for _, getter in trackers]
    for setter, _ in trackers:
        setter(str(target))

    try:
        yield
    finally:
        if switched_torch:
            torch.cuda.set_device(previous_index)
        for (setter, _), prev in zip(trackers, previous_values):
            if prev is not None:
                setter(prev)
