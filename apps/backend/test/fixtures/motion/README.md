# Clips for the tests of the media pipeline

Small copies of three clips that were paid for in T-B.1, without sound and metadata. `test/loop-media.int.test.ts` uses them.

| File              | Model                 | Made from                                                                                                   | What it is for                                          |
| ----------------- | --------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `coffee-h3.mp4`   | MiniMax H3 Max Turbo  | [Coffee cup](https://commons.wikimedia.org/wiki/File:Coffee_cup_seen_from_above.jpg), CC0                   | A hard cut after frame 62: must be refused              |
| `coffee-omni.mp4` | Gemini Omni Flash 1.2 | the same photo                                                                                              | A small cut near the end that the blend hides: accepted |
| `cat-omni.mp4`    | Gemini Omni Flash 1.2 | [Tuxedo cat](https://commons.wikimedia.org/wiki/File:Tuxedo_Cat_Standing_on_a_Wooden_Dining_Table.jpg), CC0 | A good clip: accepted                                   |

**Licence**: both photos are CC0, and fal allows commercial use of what these two models make. The sources are in `docs/tickets/T-B.1.md`. The clips of Omni carry Google's invisible SynthID mark, as every clip of that model does.

**They test only "refused" or "accepted".** Making a clip smaller changes its numbers, so the limits in `src/animations/media/measure-loop.ts` were set on the original clips, which are not in git.

Each one was made from its original with ffmpeg 7.1:

```sh
ffmpeg -i <original>.mp4 -map 0:v:0 -vf scale=180:-2:flags=area -an -map_metadata -1 -map_chapters -1 \
  -c:v libx264 -preset veryslow -crf 26 -movflags +faststart <copy>.mp4
```
