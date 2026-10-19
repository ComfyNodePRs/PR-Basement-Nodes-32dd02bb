import json
import math
import os
import struct
from collections import Counter
from functools import lru_cache


def _format_label(value):
    value = value.lower()
    for prefix, label in (("nvfp4", "NVFP4"), ("nf4", "NF4"), ("convrot_w4a4", "INT4"),
                          ("int4", "INT4"), ("int8", "INT8"), ("float8", "FP8"), ("fp8", "FP8")):
        if value.startswith(prefix):
            return label
    return "Unknown"


def model_quantization(path):
    stat = os.stat(path)
    return _read_quantization(path, stat.st_mtime_ns, stat.st_size)


@lru_cache(maxsize=512)
def _read_quantization(path, modified, size):
    if not path.lower().endswith(".safetensors"):
        return "Unknown"
    with open(path, "rb") as stream:
        length_bytes = stream.read(8)
        if len(length_bytes) != 8:
            return "Unknown"
        length = struct.unpack("<Q", length_bytes)[0]
        if length > min(size - 8, 100 * 1024 * 1024):
            return "Unknown"
        header = json.loads(stream.read(length))
        metadata = header.get("__metadata__", {})
        labels = set()
        quant = metadata.get("_quantization_metadata")
        if quant:
            for layer in json.loads(quant).get("layers", {}).values():
                labels.add(_format_label(layer.get("format", "")))
        for key, tensor in header.items():
            if not key.endswith(".comfy_quant"):
                continue
            start, end = tensor["data_offsets"]
            if not 0 <= start < end <= size - 8 - length or end - start > 65536:
                return "Unknown"
            stream.seek(8 + length + start)
            config = json.loads(stream.read(end - start))
            labels.add(_format_label(config.get("format", "")))
        if labels:
            return " / ".join(sorted(labels))
        weights = Counter()
        for key, tensor in header.items():
            if key == "__metadata__" or len(tensor.get("shape", [])) < 2:
                continue
            weights[tensor["dtype"]] += math.prod(tensor["shape"])
        dtype = weights.most_common(1)[0][0] if weights else None
        return {"BF16": "BF16", "F16": "FP16", "F32": "FP32", "F64": "FP64",
                "F8_E4M3": "FP8", "F8_E5M2": "FP8", "I8": "INT8"}.get(dtype, "Unknown")
