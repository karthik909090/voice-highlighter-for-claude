# Third-party parts

The MIT licence in `LICENSE` covers this project's own code. These bundled parts keep their own licences.

| Part | Where | Licence |
|---|---|---|
| [@sherpaw/asr](https://github.com/sumimakito/sherpaw) 0.3.0, unmodified. A WebAssembly build of [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | `extension/asr/` | Apache 2.0, see `extension/asr/LICENSE.txt` |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime), compiled into `asr.wasm` | `extension/asr/prebuilt/asr.wasm` | MIT, below |
| Speech model [sherpa-onnx-streaming-zipformer-en-20M-2023-02-17](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models), files renamed but unmodified. Exported from [desh2608's icefall model](https://huggingface.co/desh2608/icefall-asr-librispeech-pruned-transducer-stateless7-streaming-small), trained on [LibriSpeech](https://www.openslr.org/12) (CC BY 4.0) | `extension/model/` | Apache 2.0, same text as `extension/asr/LICENSE.txt` |

`extension/warm/warm.wav` is a short synthetic sentence made for this project with [Piper](https://github.com/OHF-Voice/piper1-gpl) and its `en_GB-cori-medium` voice, which was trained on public-domain LibriVox recordings. Piper itself is not included.

## ONNX Runtime

MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
