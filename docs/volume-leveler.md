# Volume leveler

**Current: "How it works", "Results", "Tried and not used" and "Measuring it"**, the 4.0 version
(2026-12-23). From "The problem" on is the first version's plan (`66f33b2`, `bdd3c60`), kept for its
reasons; its compressor (Design, step 4) is replaced, the rest of Design still holds.

## How it works

`VolumeLeveler.kt` mixes, delays and limits; `DialogueGain.kt` chooses the gain, once per 10 ms:

1. **Is this speech?** Over 1.5 s: how much the level swings (syllables), how much of the voice
   part is in the 300-3400 Hz band, and how much of the sound is the voice part (the centre of
   5.1/7.1, what the channels share otherwise). Told apart from action and music with 0.98 (5.1)
   and 0.96 (stereo) AUC, on films left out of the fit.
2. **The anchor:** a running loudness of the film's own dialogue, about the last 20 s of it. It
   falls quickly and rises slowly, because in long battles some effects pass for speech. A seek
   keeps it.
3. **The gain** brings the anchor to -20 LUFS (at most +15 dB) and takes off whatever is over it,
   all of it, not a share: 0.4 s loudness is held 0.5 dB under the anchor and 1.5 s loudness 2.5 dB
   under. Speech gets up to 6 dB more room, so shouts and whispers stay as acted; that room fades
   for sound 8 to 16 dB over the dialogue, which is a blast after a line and not a line.
   Soft lines are lifted to 3 dB under the anchor, by at most 14 dB: next to whispers left at their
   level, a song at the right level still sounds loud.
4. **0.3 s look-ahead**, so the volume is down before a bang. The sound is delayed inside the
   processor and the sink counts frames written, so lip sync doesn't move.
5. The true-peak limiter at -1 dBTP, as before. Its estimate reads pure white noise up to 0.8 dB low.

Quiet scenes that aren't speech are left quiet. With no dialogue at all (a concert) the anchor stays
at -27 LUFS, a usual film's. Passthrough and what it can't reach are as in Design, step 5.

## Results

12 whole films and episodes, about 23 hours (2026-12-23). Means over the films, against the dialogue
within 90 s; 0.4 s loudness unless said. "Stereo" is the same sound folded down, as web files have it.

| | 5.1 off | first version | **now** | stereo off | first version | **now** |
|---|---|---|---|---|---|---|
| Action: time over the dialogue | 62% | 64% | **3%** | 62% | 67% | **5%** |
| Action: time more than 3 LU over | 49% | 30% | **0.4%** | 49% | 47% | **0.8%** |
| Action: loudest 5%, LU against dialogue | +12.2 | +5.2 | **-0.8** | +12.2 | +7.2 | **-0.2** |
| Music: time over the dialogue | 52% | 50% | **2%** | 52% | 60% | **5%** |
| Music: loudest 5%, LU against dialogue | +10.1 | +3.8 | **-1.3** | +10.1 | +6.8 | **+0.1** |
| Volume movement in speech, dB/s (95th percentile) | | 39 | **17** | | 16 | **8** |
| Dialogue level, LUFS | -26.4 | -19.6 | **-18.9** | -30.1 | -23.5 | **-19.8** |
| Highest sample peak, dBFS | | -1.0 | **-1.0** | | -1.0 | **-1.0** |

- The weakest cases: action in Hollywood's 5.1 track (15% of its time over, +1.4 LU at the loudest 5%),
  and Stranger Things' title music, at the usual level but beside a whispered scene (+5.8 LU).
- The settings were chosen on half an hour of each film and checked on the whole films, so most of
  the sound measured, though not every film, was new to them.
- Not measured on a TV. On a PC it takes less processor time than the first version.

## Tried and not used

- **A compressor**, the first version. It left action above the dialogue about 70% of the time
  because a 3:1 ratio keeps a third of every difference, less inside its knee, and it doesn't know
  which sound is the dialogue. It also moved the volume with every syllable.
- **The same hold without telling speech apart:** over the dialogue about 1.4 times as often, and it
  squeezed speech more.
- **An anchor that falls faster** for whispered scenes: the volume moved twice as fast in speech.
  Lifting the lines themselves does it.
- **0.1 and 0.2 s look-ahead:** more of a bang gets out before the volume is down.
- **A separate gain for the centre, or per frequency band:** not measured. One gain already reached
  the target, and more would change the mix's tone and cost time on small TVs.

## Measuring it

`scripts/leveler-lab/run.sh` runs the real classes over the films in `.haptics-fixtures/films` and
prints the table; no Gradle needed. The truth is made by script: dialogue from the subtitles, action
and music from the sound labels. Compare a change with the numbers above before keeping it.

## The problem

Movies are mixed for cinemas: effects and music very loud, dialogue fairly quiet. On 5.1/7.1
tracks dialogue sits almost entirely in the center channel, and the usual fold-down to two
speakers mixes the center in quieter than the rest, so voices get buried. People ride the
volume all film. Nova Video Player's "Night mode" ("dynamically adjust the volume level") is the
reference the owner uses on TV.

## Decisions (owner, 2026-10-23)

- **Name:** "Volume leveler", caption "Quieter action, clearer voices", in the player's Audio
  panel (TrackSelector, Effects tab). Settings → Playback "Volume leveler" is the default for
  every video (owner, 2026-11-04: TVs want it always on); turned the other way in the player, a
  video keeps its own choice in its history entry, like its audio and subtitle track.
- **Keep** today's visual "Night mode" (a 50% black overlay, `VideoPlayerScreen.tsx` style
  `nightMode`, `onToggleNightMode`, `NightModeIcon`) exactly as it is, name included.
- **Remove** the equalizer's "Night Mode" preset: an EQ changes tone, not dynamics; the volume
  leveler is what fixes loud action vs quiet dialogue.
- **Solid, no patching.** One processing stage that works for every codec and decoder. If
  FFmpeg needs a change, change `C:\glide-ffmpeg-decoder\build.properties` and rebuild the AAR
  through that repo's workflow (memory: ffmpeg-decoder-repo), never a workaround in Glide.

## Design

`decoder (any) → all channels → Glide AudioProcessor → AudioSink`

1. **Media3 `AudioProcessor` in Kotlin**, always in the chain (so toggling never rebuilds the
   pipeline or gaps the audio), bypassing itself when off. Wired through the
   `DefaultAudioSink` audio processor chain where the player is built (`GlidePlayerView.kt`).
2. **Full channels in.** While on, keep decoders from downmixing (check
   `MediaCodecAudioRenderer`'s max output channel count and the FFmpeg renderer's output
   layout) so the processor sees 5.1/7.1.
3. **Dialogue-first downmix** to the output layout (stereo on phones and most TVs): center
   about +3 to +6 dB over the ITU fold-down, surrounds and LFE reduced. Media3's
   `ChannelMixingMatrix` / `ChannelMixingAudioProcessor` is the reference for matrix handling.
4. **Compressor → limiter → make-up gain**: fast attack and slower release on loud passages,
   lift quiet speech, a true-peak-safe limiter so nothing clips. Smooth parameter changes on
   toggle (no clicks).
5. **Passthrough off while on** (encoded AC-3/E-AC-3/DTS to a soundbar can't be processed);
   restored when off. Check how the sink's audio capabilities are chosen today.
6. Works alongside the existing equalizer and `LoudnessEnhancer` boost; decide the order
   (leveler before boost) and make sure their gains can't stack into clipping.

## FFmpeg check (not a patch)

FFmpeg's ac3/eac3 decoders apply the stream's own DRC metadata via the `drc_scale` option.
Confirm its default in FFmpeg `release/6.0` and how Media3's ffmpeg JNI opens the codec, so the
leveler doesn't compress audio that FFmpeg already compressed. Only if a change is needed:
`build.properties` + `ARTIFACT_VERSION` bump in the decoder repo, rebuild, copy the AAR and
`.sha256` into `android/app/libs`.

## Verification (automated, ground truth by script)

- JVM unit tests on the processor with generated signals: a loud burst then quiet speech-band
  noise (output range shrinks by a target dB, quiet part rises); a tone on each 5.1 channel
  (center lands louder than the ITU fold-down, LFE reduced); full-scale input (limiter keeps
  samples within range); toggling mid-stream (no discontinuity above a threshold).
- On device: a 5.1 movie with a known quiet-dialogue/loud-action scene, phone speaker and TV.
