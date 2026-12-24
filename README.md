# RiyaazGuru

A riyaaz trainer for Hindustani vocal practice. It asks you to sing swars, phrases and alankars, listens through the mic, and tells you how accurate you were.

## Run it on the laptop

Double-click **Start RiyaazGuru.bat**. It opens http://localhost:8765 in your browser. Keep the black window open while you practise.

Use Chrome or Edge. When the browser asks, allow the microphone.

## Exercises (Riyaaz tab)

| Exercise | What happens | What's judged |
|---|---|---|
| **Guided session** | Timed blocks run one after another (default about 28 min) | Score per block, plus tips |
| **Long hold** | Hold Sa, Sa/Pa, or your swars for 5–20 s | Offset, steadiness, drift |
| **Swarsthan** | Random swar calls within your range. Adaptive, with optional range stretch | Offset, landing time, approach, steadiness |
| **Interval jumps** | Sa → swar → Sa, or between any two swars, from a thaat | Each swar |
| **Merukhand** | A set of 3–4 swars sung in random orders, or every order in turn | Each swar, matched to the expected order |
| **Alankar** | 10 patterns, any thaat, thah/dugun/tigun/chaugun or a laya ladder, with a count-in and click | Each swar, tempo (rushing/dragging), evenness |

**Vocal range** (Settings): set your lowest and highest comfortable swar, or measure them. Range stretch sometimes asks for the swar just beyond either end. When you land it 3 times out of 4, the app offers to extend your range.

## Notation

`S r R g G m M P d D n N`

- Lowercase is komal. `M` is teevra Ma.
- `.N` is mandra Ni. `S'` is taar Sa.

Tuning is natural (just intonation).

## How judging works

- **Pitch:** detected about 168 times a second, accurate to within 1 cent on a steady tone.
- **Untimed exercises:** your singing is cut into steady notes, which are matched to the expected sequence. One slip doesn't spoil the rest.
- **Timed exercises:** the app finds the timing offset and tempo that best fit your singing to the beat grid. That cancels out mic delay. Each note is judged from the middle of its slot.

## For development

Add `?test=1` to the URL to use a synthetic voice instead of the mic. Control it from the console with:
- `__test.tone(hz)`
- `__test.glide(from, to, sec)`
- `__test.schedule([{t, f}])`
- `__test.off()`
