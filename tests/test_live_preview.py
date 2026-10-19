import importlib.util
import pathlib
import unittest


class LivePreviewTests(unittest.TestCase):
    def test_display_node_needs_no_inputs_or_model_work(self):
        spec = importlib.util.spec_from_file_location('live_preview_test', pathlib.Path(__file__).parents[1] / 'py' / 'live_preview.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        node = module.BasementLivePreview
        self.assertEqual(node.INPUT_TYPES(), {'required': {}})
        self.assertTrue(node.OUTPUT_NODE)
        self.assertEqual(node.RETURN_TYPES, ())
        self.assertEqual(node().watch(), ())


if __name__ == '__main__':
    unittest.main()
