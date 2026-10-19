import importlib.util
import json
import pathlib
import struct
import tempfile
import unittest


spec = importlib.util.spec_from_file_location('model_quantization_test', pathlib.Path(__file__).parents[1] / 'py' / 'model_quantization.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ModelQuantizationTests(unittest.TestCase):
    def detect(self, header, payload=b'', name='not-renamed.safetensors'):
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / name
            content = json.dumps(header).encode()
            path.write_bytes(struct.pack('<Q', len(content)) + content + payload)
            return module.model_quantization(str(path))

    def test_weight_storage_ignores_filename_and_small_float32_scales(self):
        for dtype, expected in [('BF16', 'BF16'), ('F16', 'FP16'), ('F8_E4M3', 'FP8')]:
            with self.subTest(dtype=dtype):
                self.assertEqual(self.detect({'layer.weight': {'dtype': dtype, 'shape': [100, 100]}, 'scale': {'dtype': 'F32', 'shape': [1, 1]}}, name='incorrect-INT8.safetensors'), expected)

    def test_packed_int4_metadata_takes_precedence_over_int8_storage(self):
        header = {'__metadata__': {'_quantization_metadata': json.dumps({'layers': {'a': {'format': 'convrot_w4a4'}}})}, 'a.weight': {'dtype': 'I8', 'shape': [100, 50]}}
        self.assertEqual(self.detect(header), 'INT4')
        header['__metadata__']['_quantization_metadata'] = json.dumps({'layers': {'a': {'format': 'int8_tensorwise'}}})
        self.assertEqual(self.detect(header, name='incorrect-FP8.safetensors'), 'INT8')

    def test_native_comfy_quant_payload_and_mixed_layers(self):
        payload = json.dumps({'format': 'nvfp4'}).encode()
        header = {'a.comfy_quant': {'data_offsets': [0, len(payload)]}, 'a.weight': {'dtype': 'U8', 'shape': [100, 50]}}
        self.assertEqual(self.detect(header, payload), 'NVFP4')
        header['__metadata__'] = {'_quantization_metadata': json.dumps({'layers': {'b': {'format': 'float8_e4m3fn'}}})}
        self.assertEqual(self.detect(header, payload), 'FP8 / NVFP4')

    def test_unknown_quant_and_invalid_offsets_are_not_guessed(self):
        self.assertEqual(self.detect({'__metadata__': {'_quantization_metadata': json.dumps({'layers': {'a': {'format': 'future_format'}}})}, 'a.weight': {'dtype': 'I8', 'shape': [100, 50]}}), 'Unknown')
        self.assertEqual(self.detect({'a.comfy_quant': {'data_offsets': [0, 9999999]}}), 'Unknown')

    def test_replaced_file_invalidates_cached_label(self):
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / 'model.safetensors'
            for dtype, expected in [('BF16', 'BF16'), ('F8_E4M3', 'FP8')]:
                content = json.dumps({'a.weight': {'dtype': dtype, 'shape': [100, 100]}}).encode()
                path.write_bytes(struct.pack('<Q', len(content)) + content)
                self.assertEqual(module.model_quantization(str(path)), expected)


if __name__ == '__main__':
    unittest.main()
