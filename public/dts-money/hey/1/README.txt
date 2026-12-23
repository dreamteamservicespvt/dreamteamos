What hears "Hey Nidhi" (src/utils/wakeWord.ts). Phones keep these files for ever: a changed one needs a new folder.

ear.bin       Google's speech_embedding network (Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0), as openWakeWord packs it (release v0.5.1,
              melspectrogram.onnx + embedding_model.onnx). Changed: weights as 16-bit whole numbers in a format of our own, and the mean of ordinary speech added.
              Layout: length of a JSON table (uint32), the table, the numbers.
ordinary.bin  8000 rows of 96 numbers (int8, times 230): what ear.bin makes of eleven minutes of people reading aloud. No sound can be made out of it.
              From LibriSpeech (V. Panayotov, G. Chen, D. Povey, S. Khudanpur), CC BY 4.0, https://www.openslr.org/12

KERNEL in wakeWord.ts is this, by wabt's wat2wasm:

(module (memory (export "m") 1)
 (func (export "f") (param $x i32) (param $w i32) (param $y i32) (param $n i32) (param $out i32) (param $bands i32)
  (local $p i32) (local $e i32) (local $u i32) (local $o i32) (local $a v128) (local $b v128)
  (loop $band
   (local.set $u (local.get $w)) (local.set $o (local.get $out))
   (loop $row
    (local.set $p (local.get $x)) (local.set $e (i32.add (local.get $x) (local.get $n)))
    (local.set $a (v128.const i32x4 0 0 0 0)) (local.set $b (v128.const i32x4 0 0 0 0))
    (loop $dot
     (local.set $a (f32x4.add (local.get $a) (f32x4.mul (v128.load (local.get $p)) (v128.load (local.get $u)))))
     (local.set $b (f32x4.add (local.get $b) (f32x4.mul (v128.load offset=16 (local.get $p)) (v128.load offset=16 (local.get $u)))))
     (local.set $u (i32.add (local.get $u) (i32.const 32)))
     (br_if $dot (i32.lt_u (local.tee $p (i32.add (local.get $p) (i32.const 32))) (local.get $e))))
    (local.set $a (f32x4.add (local.get $a) (local.get $b)))
    (local.set $a (f32x4.add (local.get $a) (i8x16.shuffle 8 9 10 11 12 13 14 15 0 1 2 3 4 5 6 7 (local.get $a) (local.get $a))))
    (f32.store (local.get $y) (f32.add (f32x4.extract_lane 0 (local.get $a)) (f32x4.extract_lane 1 (local.get $a))))
    (local.set $y (i32.add (local.get $y) (i32.const 4)))
    (br_if $row (local.tee $o (i32.sub (local.get $o) (i32.const 1)))))
   (local.set $x (i32.add (local.get $x) (local.get $n)))
   (br_if $band (local.tee $bands (i32.sub (local.get $bands) (i32.const 1)))))))
