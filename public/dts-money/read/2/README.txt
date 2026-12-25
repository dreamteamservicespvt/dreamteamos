What reads a photo of a passbook, a cheque, a card or an identity paper on the phone (src/services/pageReader.ts). Phones keep these files for ever: a
changed one needs a new folder (the old one then goes by itself).

find.onnx      PP-OCRv5 mobile, text detection            PaddleOCR, https://github.com/PaddlePaddle/PaddleOCR, Apache License 2.0
read.onnx      PP-OCRv5 mobile, English text recognition  the same
letters.json   its alphabet, in its order
What runs them is the npm package onnxruntime-web (Microsoft, MIT License).
