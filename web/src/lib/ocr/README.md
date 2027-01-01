# Text recognition models

These files read the printed text on device labels, in the browser.

| File               | Source                                                                                                       | SHA-256                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `detection.onnx`   | [PP-OCRv5_mobile_det_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx)                     | `a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d` |
| `recognition.onnx` | [en_PP-OCRv5_mobile_rec_onnx](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx)               | `b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f` |
| `characters.txt`   | `character_dict` in the `inference.yml` of the recognition model; the line number is the model's class index |                                                                    |

They are part of [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), licensed under the [Apache License 2.0](LICENSE), and are unmodified.
