package com.glide.app.player

import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt

/**
 * The volume leveler's gain, one value per 10 ms block (docs/volume-leveler.md, "How it works").
 *
 * It keeps a running level of the film's own dialogue (the anchor), brings that to [TARGET], and
 * holds everything that is not speech at or just under it. A ratio compressor cannot do this: it
 * leaves a share of every difference, and it does not know which sound is the dialogue.
 *
 * All levels are BS.1770 loudness (LUFS). The caller applies a block's gain [AHEAD] blocks after
 * feeding it, so "the latest n blocks" here is a window reaching 300 ms past the sound the gain
 * lands on: the gain is already down when a bang arrives.
 */
internal class DialogueGain {

    // The film's dialogue level. Kept across [restart]: a seek stays in the same film.
    private var anchor = 10.0.pow(PRIOR / 10)
    private var heard = PRIOR_BLOCKS

    private val total = DoubleArray(WINDOW)
    private val voice = DoubleArray(WINDOW)
    private val band = DoubleArray(WINDOW)
    private val bandDb = DoubleArray(WINDOW)
    private var count = 0L
    private var gain = 0.0
    private var lift = 0.0

    /** The dialogue level now, LUFS. */
    val anchorDb: Double get() = 10 * log10(anchor)

    /** A new stretch of sound (a seek, the switch turned on): forget the windows, not the anchor. */
    fun restart() {
        count = 0
        lift = 0.0
    }

    /**
     * One block's K-weighted power summed over the channels: of the whole mix, of the voice part
     * (the centre channel, or what the channels share), and of that part's 300-3400 Hz band.
     * Returns the gain in dB for the block [AHEAD] - 1 blocks back, NaN until there is one.
     */
    fun next(totalPower: Double, voicePower: Double, bandPower: Double, centre: Boolean): Double {
        val at = (count % WINDOW).toInt()
        total[at] = totalPower
        voice[at] = voicePower
        band[at] = bandPower
        bandDb[at] = 10 * log10(bandPower + 1e-9)
        count++
        if (count < AHEAD) return Double.NaN

        val momentary = lufs(mean(total, MOMENTARY))
        val steady = lufs(mean(total, WINDOW))
        val speech = speechScore(if (centre) CENTRE else SHARED)

        // A mean of the dialogue heard, about the last 20 s of it. Loud blocks count for little and
        // raise it slowly: in a long battle some effects pass for speech and would pull it up.
        if (speech > SURE && momentary > SILENCE) {
            heard = min(heard + 1, MEMORY_BLOCKS)
            val level = 10.0.pow(min(momentary, anchorDb + 3) / 10)
            anchor += (level - anchor) * (if (level > anchor) RISE else 1.0) / heard
        }
        val dialogue = anchorDb

        // How far this is over the dialogue: at once (0.4 s) and as a steady level (1.5 s), which
        // lets go when the sound itself drops, so a line right after a blast is not held down.
        // Speech gets room to be louder or softer, as it was acted. Far over the dialogue it is no
        // longer a line but the blast that follows one, inside the window that still hears speech.
        val room = SPEECH_ROOM / (1 + exp(-2 * (speech - 1))) *
            (1 - (momentary - dialogue - ROOM_FADES) / ROOM_FADE).coerceIn(0.0, 1.0)
        val over = max(momentary + MOMENTARY_UNDER, min(steady, momentary + 1) + STEADY_UNDER) - room - dialogue
        // Soft lines come up to 3 dB under the rest, or the song beside a whispered scene sounds loud.
        // An uncertain guess will do: the most this can raise is still under the dialogue.
        val soft = if (speech > 0 && momentary > SILENCE) (dialogue - LIFT_UNDER - steady).coerceIn(0.0, MAX_LIFT) else 0.0
        lift += (soft - lift) * LIFT_SPEED
        val target = min(TARGET - dialogue, MAX_GAIN) + (if (over > 0) -over else lift)
        gain = if (count == AHEAD.toLong()) target else gain + (target - gain) * (if (target < gain) FALL else RECOVER)
        return gain
    }

    /**
     * Log-odds that the last 1.5 s is dialogue. Speech comes in syllables, so its level swings far
     * more than music's or an engine's; it sits in the speech band; and it is in the voice part.
     * Weights fitted by script on 12 films (subtitles and sound labels as the truth).
     */
    private fun speechScore(w: DoubleArray): Double {
        val n = min(count, WINDOW.toLong()).toInt()
        var sum = 0.0
        var squares = 0.0
        for (i in 0 until n) { sum += bandDb[i]; squares += bandDb[i] * bandDb[i] }
        val swing = sqrt(max(0.0, squares / n - (sum / n) * (sum / n)))
        val v = mean(voice, WINDOW)
        val inBand = ratioDb(mean(band, WINDOW), v)
        val inVoice = ratioDb(v, mean(total, WINDOW))
        return w[0] * swing + w[1] * inBand + w[2] * inVoice + w[3]
    }

    /** Mean of the latest [n] blocks, or of those there are. */
    private fun mean(x: DoubleArray, n: Int): Double {
        val have = min(count, n.toLong()).toInt()
        var s = 0.0
        for (k in 1..have) s += x[((count - k) % WINDOW).toInt()]
        return s / have
    }

    companion object {
        const val BLOCK_S = 0.010
        const val AHEAD = 30

        /** Where dialogue lands. Loud enough for a TV's own speakers with room for its peaks. */
        const val TARGET = -20.0
        const val MAX_GAIN = 15.0

        /** Dialogue in films sits near this; worth half a second of listening, so real dialogue takes over. */
        private const val PRIOR = -27.0
        private const val PRIOR_BLOCKS = 50.0
        private const val MEMORY_BLOCKS = 2000.0
        private const val RISE = 0.7
        private const val SURE = 1.5
        private const val SILENCE = -60.0

        private const val WINDOW = 150
        private const val MOMENTARY = 40
        private const val MOMENTARY_UNDER = 0.5
        private const val STEADY_UNDER = 2.5
        private const val SPEECH_ROOM = 6.0
        private const val ROOM_FADES = 8.0
        private const val ROOM_FADE = 8.0
        private const val LIFT_UNDER = 3.0
        private const val MAX_LIFT = 14.0
        private const val LIFT_SPEED = BLOCK_S / 1.0
        private val FALL = 1 - exp(-BLOCK_S / 0.05)
        private val RECOVER = 1 - exp(-BLOCK_S / 0.8)

        // Swing, band, voice share, bias.
        private val CENTRE = doubleArrayOf(0.328, 0.221, 1.83, 0.435)
        private val SHARED = doubleArrayOf(0.548, 0.270, 3.291, -0.953)

        private fun lufs(power: Double) = -0.691 + 10 * log10(max(power, 1e-10))
        private fun ratioDb(a: Double, b: Double) = (10 * log10((a + 1e-10) / (b + 1e-10))).coerceIn(-15.0, 0.0)
    }
}
