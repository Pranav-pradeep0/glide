package com.glide.app.player

import android.app.Activity
import android.graphics.Rect
import android.os.SystemClock
import android.util.Log
import android.view.FocusFinder
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import com.facebook.react.views.scroll.ReactScrollView
import com.facebook.react.views.scroll.ReactHorizontalScrollView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.lang.ref.WeakReference

/**
 * The TV remote in the video player. Stock React Native has no TV key handling, so the
 * Activity hands every key to [dispatch] first, and the player's JS sets the rules ahead of
 * time instead of being asked per key:
 *
 *  - [HIDDEN] (controls hidden): the D-pad is the player's. Every press goes to JS, none to
 *    the focus system, so focus can't wander onto controls that can't be seen.
 *  - [FOCUS] (controls up): the D-pad moves focus as usual, kept inside the player screen, or
 *    inside the topmost overlay (a panel, a modal) while one is open. Left / Right on the seek
 *    bar scrub instead. JS still hears each press, unconsumed, to hold off the auto-hide.
 *
 * Fast forward, rewind, next and previous are always the player's: the session would seek by
 * its own increments with no readout, and its player only ever holds the one video. Play /
 * pause stays with the media session (GlidePlayerService), which already toggles the player;
 * JS only hears it.
 *
 * [OFF] (the default, phones, any other screen) leaves every key alone.
 *
 * Holding OK, any screen: React Native turns OK into a click and has no D-pad long press. A
 * Touchable with an onLongPress names itself here while focused ([setHoldTarget]); OK held on it
 * (the key starts repeating, after the system's long-press time) is sent to JS as [HOLD_EVENT],
 * and its release is swallowed so no click follows.
 *
 * Poster rows, any screen ([addRow]): Android moves focus to the nearest view, so Down into a row
 * landed on whichever poster was nearest, not the one last left there. And a row (a recycling
 * list) draws its next poster a moment after a move: Left before it was drawn made the scroll
 * view jump half a screen and hand focus to its first child, which after scrolling right was the
 * row's far right poster (owner, 2026-12-10). So entering a row goes to the poster last focused in
 * it (else the first shown), and Left / Right wait while the next poster isn't drawn yet.
 *
 * Focus groups, any screen ([addGroup]; Compose focusGroup + onEnter, Leanback onFocusSearch): the
 * side rail and a page (or a list inside it) each own what happens at their edge, decided on the
 * key before focus moves. A group says which directions may enter it, which are walled (stay), and
 * where entry lands; leaving goes back to where focus came from when that is the way it came.
 * Back from the page opens the rail (focus on its current tab); Back on the rail is JS's.
 */
@ReactModule(name = TvRemoteModule.NAME)
class TvRemoteModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

    companion object {
        const val NAME = "TvRemoteModule"
        const val EVENT = "onTvRemoteKey"
        /** The id of the view that has focus, once a frame's focus changes settle (Touchable's ring). */
        const val FOCUS_EVENT = "onTvFocus"
        /** OK held on the [setHoldTarget] view: its id. */
        const val HOLD_EVENT = "onTvHold"
        const val OFF = 0
        const val HIDDEN = 1
        const val FOCUS = 2

        private const val FOCUS_TRIES = 10
        private const val FOCUS_RETRY_MS = 40L
        /** Focus within this long of a direction key going down is the viewer's choice. */
        private const val CHOSEN_MS = 150L
        /** More focus moves than a held D-pad key makes (~20 a second) is a loop: see the focus listener. */
        private const val LOOP_MS = 500L
        private const val LOOP_MAX = 30
        private const val KEY_SLOW_MS = 100L
        /** A new page can take a while to draw on a 1 GB TV: 2 s. */
        private const val PAGE_TRIES = 50
        /** How long (x FOCUS_RETRY_MS) a page entry waits for the page's start before its top: 0.4 s. */
        private const val START_WAIT_TRIES = 10
        /**
         * The same after a tab was chosen: 4 s in all, 3 s for the start. Every tab's page has one, but a page
         * drawn for the first time takes over a second, and Discover's Play waits for its titles: with 0.4 s
         * focus went to Search first and jumped to Play 1.8 s later (2026-12-22). The rail looks closed meanwhile.
         */
        private const val ENTER_TRIES = 100
        private const val ENTER_START_TRIES = 75

        private val KEYS = mapOf(
            KeyEvent.KEYCODE_DPAD_UP to "up",
            KeyEvent.KEYCODE_DPAD_DOWN to "down",
            KeyEvent.KEYCODE_DPAD_LEFT to "left",
            KeyEvent.KEYCODE_DPAD_RIGHT to "right",
            KeyEvent.KEYCODE_DPAD_CENTER to "center",
            KeyEvent.KEYCODE_ENTER to "center",
            KeyEvent.KEYCODE_NUMPAD_ENTER to "center",
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD to "fastForward",
            KeyEvent.KEYCODE_MEDIA_REWIND to "rewind",
            KeyEvent.KEYCODE_MEDIA_NEXT to "next",
            KeyEvent.KEYCODE_MEDIA_PREVIOUS to "previous",
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE to "playPause",
            KeyEvent.KEYCODE_MEDIA_PLAY to "playPause",
            KeyEvent.KEYCODE_MEDIA_PAUSE to "playPause",
            KeyEvent.KEYCODE_CAPTIONS to "captions",
            KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK to "audio",
            KeyEvent.KEYCODE_INFO to "info",
        )
        private val ALWAYS_OURS = setOf(
            KeyEvent.KEYCODE_CAPTIONS,
            KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK,
            KeyEvent.KEYCODE_INFO,
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
            KeyEvent.KEYCODE_MEDIA_REWIND,
            KeyEvent.KEYCODE_MEDIA_NEXT,
            KeyEvent.KEYCODE_MEDIA_PREVIOUS,
        )
        private val DIRECTIONS = mapOf(
            KeyEvent.KEYCODE_DPAD_UP to View.FOCUS_UP,
            KeyEvent.KEYCODE_DPAD_DOWN to View.FOCUS_DOWN,
            KeyEvent.KEYCODE_DPAD_LEFT to View.FOCUS_LEFT,
            KeyEvent.KEYCODE_DPAD_RIGHT to View.FOCUS_RIGHT,
        )
        private val PLAY_PAUSE = setOf(
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
            KeyEvent.KEYCODE_MEDIA_PLAY,
            KeyEvent.KEYCODE_MEDIA_PAUSE,
        )

        // Main thread only: the methods below post there, and keys arrive there.
        private var mode = OFF
        private var screenId = View.NO_ID
        private var seekBarId = View.NO_ID
        /** Where focus starts in the screen when nothing has it: Play. */
        private var homeId = View.NO_ID
        /** Prompts that are the player's front while shown (not traps), newest last: see [home]. */
        private val fronts = ArrayList<Int>()
        /** Each front's card (its button's own id for a lone button): its keys stay in it, controls hidden. */
        private val frontCards = HashMap<Int, Int>()
        /** Where focus starts: the newest front, else Play. */
        private fun home() = fronts.lastOrNull() ?: homeId
        /** [home] as a view still on screen: a front that just went (its card timed out) is skipped. */
        private fun homeView(root: View): View? =
            fronts.asReversed().firstNotNullOfOrNull { root.findViewById<View>(it)?.takeIf { v -> v.isAttachedToWindow && v.isShown } }
                ?: root.findViewById(homeId)
        /** The front card [focused] is in, else null. */
        private fun frontCardOf(root: View, focused: View?): ViewGroup? {
            if (focused == null) return null
            return fronts.asReversed().firstNotNullOfOrNull { tag ->
                (root.findViewById<View>(frontCards[tag] ?: tag) as? ViewGroup)?.takeIf { isInside(it, focused) }
            }
        }
        /** Open overlays' view ids, topmost last. Focus stays inside the last. */
        private val overlays = ArrayList<Int>()
        /** Where focus starts in each open overlay (its own id when none was given). */
        private val starts = HashMap<Int, Int>()
        /** Marked focused-by-default, so Android's own focus restores land on it: see [markDefault]. */
        private var defaultView: WeakReference<View>? = null
        /** The latest [markDefault]: an earlier one still waiting for its view gives way. */
        private var wantedDefault = View.NO_ID
        /** A direction key went down and its move hasn't drawn a frame yet: a held key's repeat is dropped. */
        private var moving = false
        /** When the last focus event went to JS, 0 once JS drew it ([focusDrawn]): repeats are dropped meanwhile. */
        @Volatile private var jsBehindSince = 0L
        /** Held key: the shortest time between two moves (repeats come every ~50 ms, so about 100), when the last was, and how long it took. */
        private const val BEAT_MS = 90L
        private var movedAt = 0L
        private var beat = BEAT_MS
        /**
         * A key has reached the player since it opened. Before that, what has focus is only
         * Android's first pick (the back arrow), not something the viewer chose to come back to.
         */
        private var keyed = false
        /** What had focus before the first overlay opened, to give it back when the last closes. */
        private var opener: WeakReference<View>? = null
        /**
         * Keys whose press was the player's: their release is too, whatever the mode is by then.
         * OK shows the controls and focuses Play; its release reaching Play would press it again.
         */
        private val held = HashSet<Int>()
        private var module: WeakReference<TvRemoteModule>? = null
        /** The focused view that has a hold action (a Touchable's onLongPress), or none. */
        private var holdTarget = View.NO_ID
        /** This press of OK was a hold: its repeats and release are swallowed. */
        private var holdFired = false
        private val OK_KEYS = setOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER)
        /** Registered rows: tag to where the page puts the row's top (dp from the page's top; -1: not moved). */
        private val rows = HashMap<Int, Int>()
        private val rect = Rect()
        private val lastInRow = HashMap<Int, WeakReference<View>>()

        private class Group(var entry: Int, var enterFrom: Int, var trap: Int, val rail: Boolean) {
            var cameFrom: WeakReference<View>? = null
            var cameDir = 0
        }
        /** Focus groups ([addGroup]): view tag to rules. */
        private val groups = HashMap<Int, Group>()
        /** The last [nextFocus] passed over Android's own pick (a group shut that way): Android must not move. */
        private var steered = false
        private var swallowBackUp = false
        /** True while this module itself moves focus into the rail; any other entry is Android's own pick. */
        private var ownEntry = false
        /** Page views focused lately, newest last: where a page is re-entered (the folder left, not the top). */
        private val pageFocus = ArrayList<WeakReference<View>>()
        /** The rail item that opened another screen (Search): coming back, focus returns to it. */
        private var railReturn: WeakReference<View>? = null

        /** True while this module moves focus where it was asked to (JS, a prompt): not Android's own pick. */
        private var requesting = false
        private fun request(view: View): Boolean {
            requesting = true
            try { return view.requestFocus() } finally { requesting = false }
        }

        private fun own(view: View?, direction: Int = View.FOCUS_DOWN): Boolean {
            ownEntry = true
            try { return view?.requestFocus(direction) == true } finally { ownEntry = false }
        }

        private fun remember(view: View) {
            pageFocus.removeAll { it.get().let { v -> v == null || v === view } }
            pageFocus.add(WeakReference(view))
            if (pageFocus.size > 8) pageFocus.removeAt(0)
        }

        /** The page view focused last that is still on screen, else null. */
        private fun rememberedPage(rail: View, exclude: Collection<View> = emptyList()): View? =
            pageFocus.asReversed().firstNotNullOfOrNull { ref ->
                ref.get()?.takeIf { it.isAttachedToWindow && it.isShown && it.isFocusable && !isInside(rail, it) && it !in exclude }
            }

        /** Page items that mark themselves the page's start ([prefer]), newest last. */
        private val pageStarts = ArrayList<WeakReference<View>>()
        /** When a D-pad direction key last went down, and the view focus moved to because of it: the viewer's choice. */
        private var keyAt = 0L
        private var loopFrom = 0L
        private var loopMoves = 0
        private var chosen: WeakReference<View>? = null

        /** The rail item Android itself moved focus to (the page's focused view went away); any later move ends it. */
        private var strayInRail: WeakReference<View>? = null

        /** The newest page start still on screen (not in [exclude]: an old tab's), else null. */
        private fun pageStart(rail: View, exclude: Collection<View> = emptyList()): View? =
            pageStarts.asReversed().firstNotNullOfOrNull { ref ->
                ref.get()?.takeIf { it.isAttachedToWindow && it.isShown && it.isFocusable && !isInside(rail, it) && it !in exclude }
            }

        /** The page's top when it has no remembered view and no start. */
        private fun fallback(root: View, rail: View): View? = pageTarget(root, rail)?.also {
        }

        private fun bitOf(direction: Int) = when (direction) {
            View.FOCUS_UP -> 1
            View.FOCUS_DOWN -> 2
            View.FOCUS_LEFT -> 4
            else -> 8
        }

        private fun opposite(direction: Int) = when (direction) {
            View.FOCUS_UP -> View.FOCUS_DOWN
            View.FOCUS_DOWN -> View.FOCUS_UP
            View.FOCUS_LEFT -> View.FOCUS_RIGHT
            else -> View.FOCUS_LEFT
        }

        /** The innermost shown group view [view] is in. */
        private fun groupOf(view: View): View? {
            var v: Any? = view
            while (v is View) {
                if (v.id in groups && v.isShown) return v
                v = v.parent
            }
            return null
        }

        private fun railView(root: View): View? =
            groups.entries.firstOrNull { it.value.rail }?.let { root.findViewById<View>(it.key) }?.takeIf { it.isShown }

        /** A group's entry: the view if focusable, else the first shown focusable inside it. */
        private fun entryOf(root: View, tag: Int): View? {
            val v = root.findViewById<View>(tag)?.takeIf { it.isAttachedToWindow && it.isShown } ?: return null
            return if (v.isFocusable) v else (v as? ViewGroup)?.let { g -> focusables(g).firstOrNull { it.isShown } }
        }

        /** A scroll view takes focus itself while it has nothing focusable inside (Android's default); it shows none. */
        private fun isScroller(v: View) = v is ScrollView || v is HorizontalScrollView

        /** The first focusable view right of the rail, topmost then leftmost: the top of the page. */
        private fun pageTarget(root: View, rail: View): View? {
            val at = IntArray(2).also { rail.getLocationInWindow(it) }
            val right = at[0] + rail.width
            val all = ArrayList<View>()
            root.addFocusables(all, View.FOCUS_DOWN, View.FOCUSABLES_ALL)
            return all.filter { v ->
                v.isShown && v.isFocusable && !isScroller(v) && !isInside(rail, v) && v.getGlobalVisibleRect(rect) &&
                    IntArray(2).also { v.getLocationInWindow(it) }.let { it[0] + v.width / 2 >= right }
            }.minWithOrNull(compareBy({ IntArray(2).also { a -> it.getLocationInWindow(a) }[1] }, { windowX(it) }))
        }

        /**
         * A D-pad move across a focus group's edge (see the class comment). True: handled here.
         * Decided before focus moves, so it never lands somewhere and jumps back.
         */
        private fun groupKey(activity: Activity, focused: View?, direction: Int, next: View?): Boolean {
            focused ?: return false
            val root = activity.window.decorView as? ViewGroup ?: return false
            val gv = groupOf(focused)
            if (gv != null) {
                val g = groups.getValue(gv.id)
                // [next] is already inside the group when it traps this direction.
                if (g.trap and bitOf(direction) != 0) { next?.requestFocus(direction); return true }
                if (next != null && isInside(gv, next)) return false
                val back = g.cameFrom?.get()?.takeIf { it.isAttachedToWindow && it.isShown }
                if (back != null && g.cameDir == opposite(direction)) { own(back, direction); return true }
                if (g.rail && direction == View.FOCUS_RIGHT) {
                    own(rememberedPage(gv) ?: pageStart(gv) ?: fallback(root, gv))
                    return true
                }
            }
            next ?: return false
            return groupEnter(root, focused, next, direction)
        }

        /**
         * The one focus search for a D-pad key, shared by every rule. A group that traps this
         * direction keeps it inside (from the rail's Settings a page row is nearer than the tab
         * above). Otherwise a group that refuses entry this way is left out of the search, so the
         * nearest view is one that can be entered (the rail's Home icon beside a tall picture).
         */
        private fun nextFocus(root: ViewGroup, focused: View, direction: Int): View? {
            steered = false
            val gv = groupOf(focused)
            if (gv != null && groups.getValue(gv.id).trap and bitOf(direction) != 0) {
                return (gv as? ViewGroup)?.let { FocusFinder.getInstance().findNextFocus(it, focused, direction) }
            }
            // Android's own pick, unless it lies in a group that can't be entered this way (the rail
            // from a page by Down: a tall picture under the chips makes its icons the nearest).
            val plain = FocusFinder.getInstance().findNextFocus(root, focused, direction) ?: return null
            val pg = groupOf(plain)
            if (pg == null || pg === gv || groups.getValue(pg.id).enterFrom and bitOf(direction) != 0) return plain
            steered = true
            val blocked = ArrayList<Pair<ViewGroup, Int>>()
            for ((id, g) in groups) {
                if (g.enterFrom and bitOf(direction) != 0) continue
                val v = root.findViewById<View>(id) as? ViewGroup ?: continue
                if (v.isShown && !isInside(v, focused)) blocked.add(v to v.descendantFocusability)
            }
            blocked.forEach { it.first.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS }
            try {
                return FocusFinder.getInstance().findNextFocus(root, focused, direction)
            } finally {
                blocked.forEach { it.first.descendantFocusability = it.second }
            }
        }

        /** [next] lies in a group [focused] is outside: in by its entry, or not at all. False: no group. */
        private fun groupEnter(root: View, focused: View, next: View, direction: Int): Boolean {
            val hv = groupOf(next) ?: return false
            val h = groups.getValue(hv.id)
            if (h.enterFrom and bitOf(direction) == 0) return true
            val target = entryOf(root, h.entry) ?: next
            h.cameFrom = WeakReference(focused)
            h.cameDir = direction
            own(target, direction)
            return true
        }

        /**
         * Another screen is above [view]'s in a navigation stack (one sliding in still shows the
         * tabs under it): Back is that screen's. A stack's newest screen is its last shown child.
         */
        private fun covered(view: View): Boolean {
            var v = view
            var p = v.parent
            while (p is ViewGroup) {
                if (p.javaClass.simpleName == "ScreenStack") {
                    val top = (p.childCount - 1 downTo 0).map { p.getChildAt(it) }.firstOrNull { it.visibility == View.VISIBLE }
                    if (top != null && top !== v) return true
                }
                v = p
                p = p.parent
            }
            return false
        }

        /** Back from the page: focus the rail's current tab (the rail opens). True: handled here. */
        private fun backKey(activity: Activity): Boolean {
            val root = activity.window.decorView as? ViewGroup ?: return false
            val rail = railView(root) ?: return false
            if (covered(rail)) return false
            val focused = activity.currentFocus
            if (focused != null && isInside(rail, focused)) return false
            val g = groups.getValue(rail.id)
            val entry = entryOf(root, g.entry) ?: return false
            if (!own(entry)) return false
            g.cameFrom = focused?.let { WeakReference(it) }
            g.cameDir = View.FOCUS_LEFT
            swallowBackUp = true
            return true
        }

        /** Key press to the next frame drawn; logged only when slow (test builds). */
        private fun timeKey(activity: Activity, code: Int) {
            val t0 = SystemClock.uptimeMillis()
            val decor = activity.window.decorView
            android.view.Choreographer.getInstance().postFrameCallback {
                decor.post {
                    val ms = SystemClock.uptimeMillis() - t0
                    if (ms > KEY_SLOW_MS) com.glide.app.Trace.log("keys", "${KEYS[code]} $ms ms to frame, slow, mode=$mode focus=${activity.currentFocus?.javaClass?.simpleName}")
                }
            }
        }

        /** From the Activity's dispatchKeyEvent. True: the key was the player's, stop there. */
        fun dispatch(activity: Activity, event: KeyEvent): Boolean {
            // TV only (watched is empty on phones). Held key: a repeat that can't keep up is dropped, so the focus never queues behind the screen.
            if (watched.isNotEmpty() && mode == OFF && event.action == KeyEvent.ACTION_DOWN && DIRECTIONS.containsKey(event.keyCode)) {
                val now = SystemClock.uptimeMillis()
                // And no sooner than a steady beat after the last one: as fast as each move allowed, they came 30-160 ms apart.
                if (event.repeatCount > 0 && (moving || now - movedAt < BEAT_MS || (jsBehindSince != 0L && now - jsBehindSince < 400))) return true
                beat = if (event.repeatCount > 0) (now - movedAt).coerceIn(BEAT_MS, 2 * BEAT_MS) else BEAT_MS
                movedAt = now
                moving = true
                android.view.Choreographer.getInstance().postFrameCallback { moving = false }
            }
            if (com.glide.app.Trace.on && event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && KEYS.containsKey(event.keyCode)) timeKey(activity, event.keyCode)
            if (event.keyCode in OK_KEYS && hold(activity, event)) return true
            if (event.keyCode == KeyEvent.KEYCODE_BACK && mode == OFF && overlays.isEmpty()) {
                if (event.action == KeyEvent.ACTION_UP && swallowBackUp) { swallowBackUp = false; return true }
                if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && backKey(activity)) return true
            }
            steered = false
            val dir = DIRECTIONS[event.keyCode]
            if (dir != null && event.action == KeyEvent.ACTION_DOWN) keyAt = SystemClock.uptimeMillis()
            val found = if (mode == OFF && event.action == KeyEvent.ACTION_DOWN && dir != null) {
                val f = activity.currentFocus
                val root = activity.window.decorView as? ViewGroup
                if (f != null && root != null) nextFocus(root, f, dir) else null
            } else null
            if (mode == OFF && event.action == KeyEvent.ACTION_DOWN && rowKey(activity, event.keyCode, event.repeatCount > 0, found)) return true
            if (mode == OFF && event.action == KeyEvent.ACTION_DOWN && overlays.isEmpty() && groups.isNotEmpty()) {
                val d = DIRECTIONS[event.keyCode]
                if (d != null && groupKey(activity, activity.currentFocus, d, found)) return true
                // Left to Android, focus would go into that shut group: move to the right view here.
                if (d != null && steered) { found?.requestFocus(d); return true }
            }
            if (mode == OFF && held.isEmpty()) {
                // An overlay outside the player: contain here, or focus escapes and is pulled back.
                val d = DIRECTIONS[event.keyCode]
                if (d != null && overlays.isNotEmpty() && event.action == KeyEvent.ACTION_DOWN) return contain(activity, activity.currentFocus, d)
                return false
            }
            val code = event.keyCode
            val name = KEYS[code] ?: return false
            if (event.action == KeyEvent.ACTION_UP) {
                if (!held.remove(code)) return false
                emit(name, event, consumed = true)
                return true
            }
            if (event.action != KeyEvent.ACTION_DOWN || mode == OFF) return false
            keyed = true

            val focused = activity.currentFocus
            val noOverlay = overlays.isEmpty()
            // Controls hidden, focus on a prompt (the Resumed card, Skip intro): OK presses it and the
            // D-pad moves inside its card; a key that would leave the card is the player's.
            val card = if (noOverlay && mode == HIDDEN) frontCardOf(activity.window.decorView, focused) else null
            val inCard = card?.let { DIRECTIONS[code]?.let { d -> FocusFinder.getInstance().findNextFocus(it, focused, d) } }
            val toCard = card != null && (code in OK_KEYS || inCard != null)
            if (toCard) {
                if (event.repeatCount == 0) emit(name, event, consumed = false)
                if (inCard == null) return false
                inCard.requestFocus(DIRECTIONS.getValue(code))
                return true
            }
            val ours = code in ALWAYS_OURS ||
                (noOverlay && mode == HIDDEN && code !in PLAY_PAUSE) ||
                (noOverlay && seekBarId != View.NO_ID && focused?.id == seekBarId &&
                    (code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT))
            if (ours) {
                held.add(code)
                emit(name, event, consumed = true)
                return true
            }
            if (event.repeatCount == 0) emit(name, event, consumed = false)
            val direction = DIRECTIONS[code] ?: return false
            return contain(activity, focused, direction)
        }

        /** OK held on the hold target: tell JS once, then swallow the rest of the press. */
        private fun hold(activity: Activity, event: KeyEvent): Boolean {
            if (event.action == KeyEvent.ACTION_DOWN) {
                if (event.repeatCount == 0) { holdFired = false; return false }
                if (holdFired) return true
                val focused = activity.currentFocus ?: return false
                if (holdTarget == View.NO_ID || focused.id != holdTarget) return false
                holdFired = true
                // The first press made the view pressed (its ripple); the swallowed release won't undo it.
                focused.isPressed = false
                emitId(HOLD_EVENT, holdTarget)
                return true
            }
            if (event.action == KeyEvent.ACTION_UP && holdFired) {
                holdFired = false
                activity.currentFocus?.isPressed = false
                return true
            }
            return false
        }

        /**
         * The poster row [view] is in, if any: the outermost registered view, so a row registered
         * with its title line (Discover: Down from a row goes into the next row's posters, not to
         * its See all) wins over the posters' own.
         */
        private fun rowOf(view: View): ViewGroup? {
            var v: Any? = view
            var row: ViewGroup? = null
            while (v is View) {
                if (v.id in rows) row = v as? ViewGroup ?: row
                v = v.parent
            }
            return row
        }

        /** A D-pad move into or along a poster row (see the class comment). True: handled here. */
        private fun rowKey(activity: Activity, code: Int, repeat: Boolean, shared: View?): Boolean {
            val direction = DIRECTIONS[code] ?: return false
            val focused = activity.currentFocus ?: return false
            val from = if (rows.isEmpty()) null else rowOf(focused)
            if (direction == View.FOCUS_RIGHT && from == null && gridRight(focused, shared)) return true
            if (rows.isEmpty()) return false
            if (direction == View.FOCUS_LEFT || direction == View.FOCUS_RIGHT) {
                if (from == null) return false
                val scroller = scrollerOf(focused, from) ?: return headerKey(activity, focused, from, direction, shared)
                // The next poster, even off screen (it is drawn ahead): moved to here. The row's own
                // move (arrowScroll) gives up on one off screen and focuses whichever is first in its
                // children, which after recycling can be any poster.
                val next = FocusFinder.getInstance().findNextFocus(scroller, focused, direction)
                if (next != null) {
                    next.requestFocus(direction)
                    centre(scroller, next, !repeat)
                    return true
                }
                // The row's end stays put (more may load). Going left, the row's start (it may still
                // be gliding back there): the normal move, to the rail; further in, a poster not
                // drawn yet: wait for it.
                return direction == View.FOCUS_RIGHT || scroller.scrollX > focused.width
            }
            if (from != null) {
                val onPoster = scrollerOf(focused, from) != null
                // Up from any poster: the row's See all (owner, 2026-12-10: before, only the posters
                // under it reached it). Down from See all: back to the poster last left in the row.
                if (direction == View.FOCUS_UP && onPoster) {
                    val header = headerOf(from)
                    if (header != null) { header.requestFocus(direction); return true }
                }
                if (direction == View.FOCUS_DOWN && !onPoster) {
                    val target = posterIn(from)
                    if (target != null) {
                        target.requestFocus(direction)
                        scrollerOf(target, from)?.let { centre(it, target, true) }
                        return true
                    }
                }
            }
            // Within the page first: the next row can be below the screen's edge, and from the whole
            // screen the rail's lowest icon (Settings) is nearer than it.
            val page = pageOf(focused)
            val inPage = page?.let { FocusFinder.getInstance().findNextFocus(it, focused, direction) }
            // Down from the page's last row: stay. Passed on, the page's own scroll ran to its end
            // (the room under the last row), hiding the row under Discover's still top with the
            // focus still in it, so the next Up went to its hidden See all.
            // A row outside any page (View all's chips above its grid) has no "last row": Android moves on.
            if (inPage == null && page != null && from != null && direction == View.FOCUS_DOWN) return true
            val next = inPage ?: shared ?: return false
            // Into a group the focus isn't in (the rail): the group's rule decides, not a row. A row's
            // own section names are part of the row: Down goes past them, into its pictures.
            if (groupOf(next)?.let { !isInside(it, focused) && rowOf(it) == null } == true) return false
            val to = rowOf(next) ?: run {
                // Out of the page to a view in no row (Home's search above its list): there, or the
                // list's own scroll takes the key and the focus never leaves it.
                if (inPage == null && page != null && !isInside(page, next) && (direction != View.FOCUS_UP || !page.canScrollVertically(-1))) { next.requestFocus(direction); return true }
                return false
            }
            if (to === from) return false
            val target = posterIn(to) ?: return false
            // The focus listener centres the poster and places the row (watch).
            target.requestFocus(direction)
            return true
        }

        /**
         * The poster last focused in [row], else its first shown; null when it has none (Retry). In a row of tabs, the
         * chosen one (`selected`): the last focused can be one the remote only passed on its way down.
         */
        private fun posterIn(row: ViewGroup): View? =
            focusables(row).firstOrNull { it.isSelected && scrollerOf(it, row) != null }
                ?: lastInRow[row.id]?.get()?.takeIf { it.isAttachedToWindow && it.isShown && isInside(row, it) }
                ?: focusables(row).filter { scrollerOf(it, row) != null }.minByOrNull { windowX(it) }

        /** The row's header button (See all), outside its posters' scroller; null when it has none. */
        private fun headerOf(row: ViewGroup): View? {
            val first = focusables(row).firstOrNull { scrollerOf(it, row) == null } ?: return null
            // Section names (Continue watching, Saved for later) are a focus group: its entry, the chosen one.
            val group = groupOf(first)?.takeIf { isInside(row, it) } ?: return first
            return entryOf(row, groups.getValue(group.id).entry) ?: first
        }

        private fun focusables(group: ViewGroup): List<View> =
            ArrayList<View>().also { group.addFocusables(it, View.FOCUS_DOWN) }.filter { it.isShown }

        private fun windowX(view: View): Int = IntArray(2).also { view.getLocationInWindow(it) }[0]

        /**
         * Right at a grid line's end (See all), outside a row: Android's nearest view that way is on
         * another line -- the genre chips above, off to the right. It goes to the next line's first
         * item instead, or stays on the last line (owner, 2026-12-10). Only in a grid: an item
         * of the same size on the focused view's line, to its left. True: handled here.
         */
        private fun gridRight(focused: View, next: View?): Boolean {
            val page = pageOf(focused) ?: return false
            val at = IntArray(2).also { focused.getLocationInWindow(it) }
            val top = at[1]
            val bottom = top + focused.height
            fun y(v: View) = IntArray(2).also { v.getLocationInWindow(it) }[1]
            fun onLine(v: View) = y(v) < bottom && y(v) + v.height > top
            if (next != null && onLine(next)) return false
            val items = focusables(page)
            // A cell of the same size to its left: a grid, not buttons side by side (Play, Details).
            if (items.none { it !== focused && onLine(it) && windowX(it) < at[0] && it.width == focused.width && it.height == focused.height }) return false
            val below = items.filter { y(it) >= bottom }
            val line = below.minOfOrNull { y(it) } ?: return true
            below.filter { y(it) < line + focused.height / 2 }.minByOrNull { windowX(it) }?.requestFocus(View.FOCUS_RIGHT)
            return true
        }

        /**
         * Left / Right on a row's header (See all, Retry): Android's nearest view that way can be a
         * poster below it. Right: stays. Left: what lies left of the row itself (the rail).
         */
        private fun headerKey(activity: Activity, focused: View, row: View, direction: Int, next: View?): Boolean {
            val root = activity.window.decorView as? ViewGroup ?: return false
            next ?: return false
            if (!isInside(row, next) || scrollerOf(next, row) == null) return false
            if (direction == View.FOCUS_RIGHT) return true
            focused.getDrawingRect(rect)
            root.offsetDescendantRectToMyCoords(focused, rect)
            val left = IntArray(2).also { row.getLocationInWindow(it) }[0]
            rect.set(left, rect.top, left + 1, rect.bottom)
            val target = FocusFinder.getInstance().findNextFocusFromRect(root, rect, View.FOCUS_LEFT) ?: return true
            // Into the rail by its own rule (the current tab), like any other Left.
            if (!groupEnter(root, focused, target, View.FOCUS_LEFT)) target.requestFocus(View.FOCUS_LEFT)
            return true
        }

        private fun scrollerOf(view: View, row: View): HorizontalScrollView? {
            var p: Any? = view.parent
            while (p is View && p !is HorizontalScrollView && p !== row) p = p.parent
            return p as? HorizontalScrollView
        }

        /**
         * The row's own scroll, here on the key (rows have scrollsChildToFocus off): the focused
         * poster glides to the centre, or as near as the row's ends allow. A later key restarts the
         * glide from where it is, so a held key keeps the row moving instead of jumping.
         */
        private fun centre(scroller: HorizontalScrollView, view: View, smooth: Boolean) {
            val left = offsetIn(scroller, view, horizontal = true) ?: return
            val max = ((scroller.getChildAt(0)?.width ?: 0) - scroller.width).coerceAtLeast(0)
            val x = (left + view.width / 2 - scroller.width / 2).coerceIn(0, max)
            // A held key: at an even speed, taking as long as the last step did, so the row never stops
            // between steps. A glide restarted on every repeat starts fast and slows each time, which stutters.
            roll = null
            when {
                !smooth && android.animation.ValueAnimator.areAnimatorsEnabled() -> roll(scroller, x)
                !smooth -> scroller.scrollTo(x, 0)
                scroller is ReactHorizontalScrollView -> scroller.reactSmoothScrollTo(x, 0)
                else -> scroller.smoothScrollTo(x, 0)
            }
        }

        /** The even roll under way; replaced by the next step's, null once a normal glide takes over. */
        private var roll: android.view.Choreographer.FrameCallback? = null

        /** By the frame clock, not an animator: the system's animation scale would end it before the next step. */
        private fun roll(scroller: HorizontalScrollView, to: Int) {
            (scroller as? ReactHorizontalScrollView)?.getFlingAnimator()?.cancel()
            val from = scroller.scrollX
            val ms = beat * 1.1f
            var start = 0L
            roll = object : android.view.Choreographer.FrameCallback {
                override fun doFrame(nanos: Long) {
                    if (roll !== this) return
                    if (start == 0L) start = nanos
                    // From the first frame on: one frame's way already, or each step would begin with a still one.
                    val part = ((nanos - start) / 1e6f + 16f) / ms
                    scroller.scrollTo(if (part >= 1f) to else (from + (to - from) * part).toInt(), 0)
                    if (part < 1f) android.view.Choreographer.getInstance().postFrameCallback(this) else roll = null
                }
            }.also { android.view.Choreographer.getInstance().postFrameCallback(it) }
        }

        /**
         * The page under a row the remote came into: one glide that puts the row's top where it
         * registered (the page has scrollsChildToFocus off, so Android doesn't jump it first).
         */
        private fun place(row: View) {
            val topDp = rows[row.id] ?: return
            if (topDp < 0) return
            val page = pageOf(row) ?: return
            val top = offsetIn(page, row, horizontal = false) ?: return
            val max = ((page.getChildAt(0)?.height ?: 0) - page.height).coerceAtLeast(0)
            val y = (top - (topDp * row.resources.displayMetrics.density).toInt()).coerceIn(0, max)
            if (page is ReactScrollView) page.reactSmoothScrollTo(0, y) else page.smoothScrollTo(0, y)
        }

        /**
         * The remote never sits on the last item in sight: every list around it scrolls until about one more item
         * shows on each side, or the list ends. Android alone scrolls only just enough to show the item itself.
         * Not poster rows ([centre], [place]), nor a scroll view marked "tv-own-scroll", which moves itself.
         */
        private fun keepRoom(view: View) {
            val row = rowOf(view)
            val gap = (24 * view.resources.displayMetrics.density).toInt()
            var p: Any? = view.parent
            while (p is View) {
                val s: View = p
                p = s.parent
                val across = s is HorizontalScrollView
                if (!across && s !is ScrollView) continue
                if (s.getTag(com.facebook.react.R.id.view_tag_native_id) == "tv-own-scroll") continue
                if (row != null && (across || (rows[row.id] ?: -1) >= 0)) continue
                val start = offsetIn(s, view, across) ?: continue
                val size = if (across) view.width else view.height
                val seen = if (across) s.width else s.height
                val content = (s as ViewGroup).getChildAt(0) ?: continue
                val max = ((if (across) content.width else content.height) - seen).coerceAtLeast(0)
                if (max == 0 || size >= seen) continue
                val room = minOf(size + gap, (seen - size) / 2)
                val at = if (across) s.scrollX else s.scrollY
                val to = at.coerceIn(start + size + room - seen, start - room).coerceIn(0, max)
                if (to == at) continue
                when (s) {
                    is ReactScrollView -> {
                        // Android's own scroll for the same key, under way when the next item was off screen: one at a time.
                        s.abortAnimation()
                        s.reactSmoothScrollTo(0, to)
                    }
                    is ReactHorizontalScrollView -> s.reactSmoothScrollTo(to, 0)
                    else -> if (across) s.scrollTo(to, 0) else s.scrollTo(0, to)
                }
            }
        }

        /** The vertical scroll view a view is in (the page). */
        private fun pageOf(view: View): ScrollView? {
            var p: Any? = view.parent
            while (p is View && p !is ScrollView) p = p.parent
            return p as? ScrollView
        }

        /** Where a view sits inside a scroll view's content (x / y: with translation, which FlashList uses). */
        private fun offsetIn(scroller: View, view: View, horizontal: Boolean): Int? {
            var at = 0
            var v: View = view
            while (v !== scroller) {
                at += (if (horizontal) v.x else v.y).toInt()
                v = v.parent as? View ?: return null
            }
            return at
        }

        /**
         * Lets the focus system move focus when it stays in scope; otherwise moves it within the
         * scope, or not at all. False: let the normal handling (ScrollView's included) do it.
         */
        private fun contain(activity: Activity, focused: View?, direction: Int): Boolean {
            val scope = activity.findViewById<View>(overlays.lastOrNull() ?: screenId) as? ViewGroup
                ?: return false
            if (focused == null || !isInside(scope, focused)) {
                // Nothing focused yet (the controls start up), or focus was lost: in, not across.
                val home = if (overlays.isEmpty()) activity.findViewById<View>(home()) else null
                if (home?.requestFocus() != true) scope.requestFocus(direction)
                return true
            }
            val root = activity.window.decorView as? ViewGroup ?: return false
            val next = FocusFinder.getInstance().findNextFocus(root, focused, direction)
            // Nothing that way at all: normal handling, so a scroll view can still scroll its text.
            if (next == null || isInside(scope, next)) return false
            FocusFinder.getInstance().findNextFocus(scope, focused, direction)?.requestFocus(direction)
            return true
        }

        private fun isInside(scope: View, view: View): Boolean {
            var v: Any? = view
            while (v is View) {
                if (v === scope) return true
                v = v.parent
            }
            return false
        }

        /** Windows already watched by [watchFocus] (the activity's, and each Modal's via KeyboardInsetView). */
        private val watched = java.util.WeakHashMap<View, Unit>()

        /** Inverts what a focused row draws: its dark backing turns white, its white text black (board B). */
        private val invert = android.graphics.Paint().apply {
            colorFilter = android.graphics.ColorMatrixColorFilter(floatArrayOf(
                -1f, 0f, 0f, 0f, 255f, 0f, -1f, 0f, 0f, 255f, 0f, 0f, -1f, 0f, 255f, 0f, 0f, 0f, 1f, 0f))
        }
        /** Turns a colour half way round the colour wheel; greys stay. [invert] turns it back, so red stays red. */
        private val turnHue = android.graphics.Paint().apply {
            colorFilter = android.graphics.ColorMatrixColorFilter(floatArrayOf(
                -0.574f, 1.43f, 0.144f, 0f, 0f, 0.426f, 0.43f, 0.144f, 0f, 0f, 0.426f, 1.43f, -0.856f, 0f, 0f, 0f, 0f, 0f, 1f, 0f))
        }
        private val turnHueFilter = com.facebook.react.bridge.JavaOnlyArray.of(com.facebook.react.bridge.JavaOnlyMap.of("hueRotate", 180.0))
        /** A focused row's backing, drawn under its content (DST_OVER) inside the inverted layer. */
        private val invertFilter = com.facebook.react.bridge.JavaOnlyArray.of(com.facebook.react.bridge.JavaOnlyMap.of("invert", 1.0))
        private val backings = java.util.WeakHashMap<View, android.graphics.drawable.ShapeDrawable>()

        /**
         * Colours [v] through [paint], or not. [filter] is the same in React Native's filter slot: it re-applies the
         * layer after every prop update, so a layer set here alone was reset by the next re-render (white for a split second).
         */
        private fun tint(v: View, on: Boolean, paint: android.graphics.Paint, filter: com.facebook.react.bridge.ReadableArray) {
            v.setTag(com.facebook.react.R.id.filter, if (on) filter else null)
            if (on) v.setLayerType(View.LAYER_TYPE_HARDWARE, paint) else v.setLayerType(View.LAYER_TYPE_NONE, null)
        }

        /** What an inverted row must not flip (KEEP_COLOURS and KEEP_HUE in tv.ts): a picture, flipped twice, is itself. */
        private fun keepColours(row: ViewGroup, on: Boolean) {
            for (i in 0 until row.childCount) {
                val v = row.getChildAt(i)
                when (v.getTag(com.facebook.react.R.id.view_tag_native_id)) {
                    "tv-keep-colours" -> tint(v, on, invert, invertFilter)
                    "tv-keep-hue" -> tint(v, on, turnHue, turnHueFilter)
                    else -> if (v is ViewGroup) keepColours(v, on)
                }
            }
        }

        /**
         * Native focus look, drawn in the frame focus moves (JS can be busy for 100s of ms). A view opts in by
         * nativeID: "tv-pic" grows 12%, "tv-row" turns white with black text (inverted), "tv-row-day" (light theme) near-black with white text. Only looks, never moves focus.
         */
        private fun look(v: View?, on: Boolean) {
            when (v?.getTag(com.facebook.react.R.id.view_tag_native_id)) {
                "tv-pic", "tv-pic-dim" -> { val s = if (on) 1.12f else 1f; v.animate().cancel(); v.animate().scaleX(s).scaleY(s).setDuration(120).start() }
                "tv-row", "tv-row-day" -> {
                    // Settings ("tv-light" above it): the ripple's focus tint plus a small grow. Coloured switches
                    // would flip colour inverted.
                    if (generateSequence(v.parent) { it.parent }.any { (it as? View)?.getTag(com.facebook.react.R.id.view_tag_native_id) == "tv-light" }) {
                        val s = if (on) 1.02f else 1f; v.animate().cancel(); v.animate().scaleX(s).scaleY(s).setDuration(120).start()
                        return
                    }
                    if (on) {
                        val r = 12 * v.resources.displayMetrics.density
                        val d = backings.getOrPut(v) {
                            android.graphics.drawable.ShapeDrawable(android.graphics.drawable.shapes.RoundRectShape(FloatArray(8) { r }, null, null)).apply {
                                paint.xfermode = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.DST_OVER)
                            }
                        }
                        // Under the content, then inverted with it: black becomes white, the light theme's near-white near-black.
                        d.paint.color = if (v.getTag(com.facebook.react.R.id.view_tag_native_id) == "tv-row") android.graphics.Color.BLACK else 0xFFEBEBEB.toInt()
                        d.setBounds(0, 0, v.width, v.height)
                        v.overlay.add(d)
                    } else backings[v]?.let { v.overlay.remove(it) }
                    tint(v, on, invert, invertFilter)
                    (v as? ViewGroup)?.let { keepColours(it, on) }
                }
            }
        }

        /** Black layers over row pictures (alpha 0 when not darkened), drawn in the view's overlay: no extra layer. */
        private val dims = java.util.WeakHashMap<View, android.graphics.drawable.GradientDrawable>()

        /** The corners React Native rounds a card by (px): its own, else its picture's (the first child). */
        private fun cornersOf(v: View): Float {
            var at: View? = v
            while (at != null) {
                val r = com.facebook.react.uimanager.BackgroundStyleApplicator
                    .getBorderRadius(at, com.facebook.react.uimanager.style.BorderRadiusProp.BORDER_RADIUS)?.resolve(at.width.toFloat())
                if (r != null && r > 0f) return r * v.resources.displayMetrics.density
                at = (at as? android.view.ViewGroup)?.getChildAt(0)
            }
            return 0f
        }
        private fun isPic(v: View?) = v?.getTag(com.facebook.react.R.id.view_tag_native_id).let { it == "tv-pic" || it == "tv-pic-dim" }

        /**
         * While a picture has focus, the other pictures in picture rows darken (58%), as the JS shade did. Walks the
         * window's views once per focus move (a few hundred on Discover, well under 1 ms).
         */
        private fun dim(decor: View, now: View?) {
            val on = isPic(now)
            fun walk(v: View) {
                if (v.visibility != View.VISIBLE) return
                if (v.getTag(com.facebook.react.R.id.view_tag_native_id) == "tv-pic-dim") {
                    val d = dims.getOrPut(v) { android.graphics.drawable.GradientDrawable().also { it.setColor(android.graphics.Color.BLACK); it.alpha = 0; v.overlay.add(it) } }
                    // Rounded as the card is: a square shade showed its corners over the picture behind the row.
                    d.cornerRadius = cornersOf(v)
                    d.setBounds(0, 0, v.width, v.height)
                    val to = if (on && v !== now) 148 else 0
                    if (d.alpha != to) android.animation.ObjectAnimator.ofInt(d, "alpha", to).setDuration(150).start()
                    return
                }
                if (v is android.view.ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
            }
            walk(decor)
        }

        /**
         * TV, every window: JS hears which view ended up focused (Touchable's ring). Focus and blur events of
         * one burst reach JS grouped by type, so a quick bounce (A, B, A) left B's ring on. Only the window
         * that has window focus speaks, so the activity behind an open Modal can't overwrite the ring; a
         * window gaining focus (a Modal closing) says it again, so the ring returns to the opener.
         */
        fun watchFocus(decor: View) {
            if (watched.put(decor, Unit) != null) return
            var posted = false
            fun sync() { if (decor.hasWindowFocus() && emitId(FOCUS_EVENT, decor.findFocus()?.id ?: View.NO_ID)) jsBehindSince = SystemClock.uptimeMillis() }
            decor.viewTreeObserver.addOnGlobalFocusChangeListener { old, now ->
                look(old, false)
                look(now, true)
                now?.let { keepRoom(it) }
                if (isPic(old) || isPic(now)) dim(decor, now)
                // A plain text never holds focus. One that took it (a 0-width text by the loading screen's
                // Cancel, 2026-12-15) runs its accessibility helper, which asks for focus again inside
                // the same focus change, endlessly: the app froze until Android closed it. Unfocusable,
                // that request fails and the chain ends; Android then gives focus to another view.
                if (now is com.facebook.react.views.text.ReactTextView && !now.isClickable) {
                    com.glide.app.Trace.log("focus", "text took focus (${now.width}x${now.height}): made unfocusable")
                    now.isFocusable = false
                    return@addOnGlobalFocusChangeListener
                }
                // Posted: once per burst.
                if (!posted) {
                    posted = true
                    decor.post { posted = false; sync() }
                }
            }
            // A Modal's first view can take focus before this listens, or before it has a size: its look now.
            fun start() { decor.findFocus()?.let { look(it, true); if (isPic(it)) dim(decor, it) }; sync() }
            decor.viewTreeObserver.addOnWindowFocusChangeListener { has -> if (has) start() }
            // A Modal filled after its window got focus hears neither: once, laid out and before it is drawn.
            decor.viewTreeObserver.addOnPreDrawListener(object : android.view.ViewTreeObserver.OnPreDrawListener {
                override fun onPreDraw(): Boolean { decor.viewTreeObserver.removeOnPreDrawListener(this); start(); return true }
            })
        }

        /**
         * TV, every window (GlideBaseActivity). Keys alone can't keep focus where it belongs:
         *  - In an overlay, focus that lands outside it (its focused view removed or re-created
         *    under it) goes back to where the overlay starts.
         *  - In the player, focus cleared outright (old is null: the focused view went away) went
         *    to the window's first focusable view, the back arrow, where OK leaves the video. It
         *    goes to the default instead: Play, or the overlay's start.
         *  - JS hears which view ended up focused ([watchFocus]).
         */
        fun watch(decor: View) {
            watchFocus(decor)
            decor.viewTreeObserver.addOnGlobalFocusChangeListener { old, now ->
                // Made unfocusable by watchFocus (which ran first): nothing to steer.
                if (now is com.facebook.react.views.text.ReactTextView && !now.isClickable) return@addOnGlobalFocusChangeListener
                // Two pulls fighting over focus froze the TV until Android closed the app (2026-12-15:
                // the loading screen's Cancel <-> a text, ~7000 moves in 10 s). Past LOOP_MAX moves in
                // LOOP_MS, nothing here steers until the window ends; the first time, who moved it.
                val t = SystemClock.uptimeMillis()
                if (t - loopFrom > LOOP_MS) { loopFrom = t; loopMoves = 0 }
                if (++loopMoves > LOOP_MAX) {
                    if (loopMoves == LOOP_MAX + 1) { Log.w(NAME, "focus loop: not steering for ${LOOP_MS} ms", Throwable()); com.glide.app.Trace.log("focus", "loop: ${LOOP_MAX} moves in ${LOOP_MS} ms, not steering (stack in TvRemote log)") }
                    return@addOnGlobalFocusChangeListener
                }
                // Posters only: See all is reached by Up, never the place a row is entered at.
                now?.let { v -> rowOf(v)?.let { if (scrollerOf(v, it) != null) lastInRow[it.id] = WeakReference(v) } }
                val rail = railView(decor)
                strayInRail = null
                // Focus that follows a direction key is the viewer's choice; a page start never takes it.
                if (now != null && SystemClock.uptimeMillis() - keyAt <= CHOSEN_MS) chosen = WeakReference(now)
                // Focus left the rail by itself (OK on Search opened its screen), not into the page by us.
                if (rail != null && old != null && isInside(rail, old) && (now == null || !isInside(rail, now)) && !ownEntry) {
                    railReturn = WeakReference(old)
                }
                if (rail != null && now != null) {
                    val back = railReturn?.get()?.takeIf { it.isAttachedToWindow && it.isShown }
                    // Only the viewer's choice or our own move is remembered, not Android's own pick.
                    if (!isInside(rail, now)) { if (!isScroller(now) && (ownEntry || SystemClock.uptimeMillis() - keyAt <= CHOSEN_MS)) remember(now) }
                    else if ((old == null || !isInside(rail, old)) && !ownEntry && back != null) {
                        // Back from the screen a rail item opened: to that item.
                        railReturn = null
                        if (now !== back) decor.post { own(back) }
                    } else if ((old == null || !isInside(rail, old)) && !ownEntry && overlays.isEmpty()) {
                        // Android's own pick, not the viewer's: a focused page view went away (Recents'
                        // list re-drawing) and Android P+ gives focus to the window's first view, the
                        // rail's Search. Back into the page.
                        com.glide.app.Trace.log("focus", "Android moved focus into the rail (from ${old?.javaClass?.simpleName}); back to the page")
                        strayInRail = WeakReference(now)
                        val id = rail.id
                        decor.post { module?.get()?.enterPageTry(id, PAGE_TRIES, emptyList()) }
                    }
                }
                // Android's own pick on a page, not the viewer's: with nothing focused it gives focus to
                // the first focusable view to turn up -- often a list's still-empty scroll view, which
                // shows no focus, then whatever mounts inside it first. To where the viewer was, else
                // the page's start, else its top.
                val pick = mode == OFF && overlays.isEmpty() && rail != null && now != null && !isInside(rail, now) &&
                    !requesting && !ownEntry && SystemClock.uptimeMillis() - keyAt > CHOSEN_MS && now !is android.widget.EditText &&
                    (old == null || isScroller(old) || isScroller(now))
                val redirect = if (pick && rail != null && now != null)
                    (rememberedPage(rail) ?: pageStart(rail, listOf(now)) ?: fallback(decor, rail))?.takeIf { it !== now }
                    else null
                // Focus came into a row, however (a key, a page start, Android's own pick): the page
                // glides the row under what's above it. Placed only on keys, a card focused otherwise
                // stayed low with Discover's still top drawn over the featured top above it.
                if (redirect == null) now?.let { v ->
                    rowOf(v)?.takeIf { r -> old == null || rowOf(old) !== r }?.let { r ->
                        scrollerOf(v, r)?.let { centre(it, v, true) }
                        place(r)
                    }
                }
                val top = overlays.lastOrNull()
                val scope = top?.let { decor.findViewById<View>(it) }
                if (top != null && scope != null) {
                    if (now == null || !isInside(scope, now)) module?.get()?.focusWhenShown(starts[top] ?: top, FOCUS_TRIES)
                } else if (mode != OFF && now != null && (old == null || !old.isAttachedToWindow) && !requesting && SystemClock.uptimeMillis() - keyAt > CHOSEN_MS) {
                    // The player: the focused view went (a card timed out, the loading screen left) and
                    // Android picked the window's first view (Download). To the prompt in front, else Play.
                    val home = homeView(decor)
                    if (home != null && now !== home && !isInside(home, now)) {
                        decor.post { if (home.isAttachedToWindow && home.isShown) home.requestFocus() }
                    }
                } else if (mode != OFF && old != null && now == null) {
                    if (homeView(decor)?.requestFocus() != true) decor.restoreDefaultFocus()
                } else if (old == null && now != null && mode != OFF && !requesting) {
                    decor.restoreDefaultFocus()
                } else if (old != null && now == null) {
                    // Any screen: the focused view went away (a list re-rendered, a screen
                    // left), leaving nothing focused, so the remote did nothing. Back to default;
                    // on a page that is its top, not the rail's first item (Search).
                    val page = if (rail != null && !isInside(rail, old)) rememberedPage(rail) ?: pageStart(rail) ?: fallback(decor, rail) else null
                    if (!own(page)) decor.restoreDefaultFocus()
                } else if (redirect != null) {
                    decor.post { if (decor.findFocus() === now) own(redirect) }
                }
            }
        }

        private fun emitId(event: String, id: Int): Boolean {
            val context = module?.get()?.reactApplicationContext ?: return false
            if (!context.hasActiveReactInstance()) return false
            context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)?.emit(event, id)
            return true
        }

        private fun emit(key: String, event: KeyEvent, consumed: Boolean) {
            val context = module?.get()?.reactApplicationContext ?: return
            if (!context.hasActiveReactInstance()) return
            val params = Arguments.createMap().apply {
                putString("key", key)
                putString("action", if (event.action == KeyEvent.ACTION_UP) "up" else "down")
                putInt("repeat", event.repeatCount)
                putBoolean("consumed", consumed)
            }
            try {
                context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    ?.emit(EVENT, params)
            } catch (e: Exception) {
                android.util.Log.w(NAME, "Failed to emit $EVENT: ${e.message}")
            }
        }
    }

    init {
        module = WeakReference(this)
    }

    override fun getName(): String = NAME

    /** JS drew the last focus move: held-key repeats flow again. */
    @ReactMethod
    fun focusDrawn() { jsBehindSince = 0L }

    /** Required by RN's built-in NativeEventEmitter. */
    @ReactMethod
    fun addListener(eventName: String) = Unit

    /** Required by RN's built-in NativeEventEmitter. */
    @ReactMethod
    fun removeListeners(count: Int) = Unit

    /**
     * The player screen's view, its seek bar and where focus starts (Play), by React tag (a
     * Fabric view's id); -1 for none.
     */
    @ReactMethod
    fun setMode(value: Int, screenTag: Int, seekBarTag: Int, homeTag: Int) {
        UiThreadUtil.runOnUiThread {
            val opening = mode == OFF && value != OFF
            if (opening) keyed = false
            mode = value
            screenId = screenTag
            seekBarId = seekBarTag
            homeId = homeTag
            if (overlays.isEmpty()) markDefault(if (value == OFF) View.NO_ID else home(), FOCUS_TRIES)
            // The player opens: start on the prompt or Play, not on whatever Android picks first (the
            // back arrow, where OK leaves the video). Controls showing or hiding keep focus where it is,
            // unless it is outside the player. An overlay opening sets its own.
            val activity = reactApplicationContext.currentActivity
            val screen = activity?.findViewById<View>(screenTag)
            val focused = activity?.currentFocus
            val outside = screen == null || focused == null || !isInside(screen, focused)
            if (value != OFF && overlays.isEmpty() && (opening || outside) && home() != View.NO_ID) focusWhenShown(home(), FOCUS_TRIES)
        }
    }

    /** An overlay opened: focus goes into it (or to [focusTag] in it) and stays there. */
    @ReactMethod
    fun pushScope(tag: Int, focusTag: Int) {
        UiThreadUtil.runOnUiThread {
            if (overlays.isEmpty()) {
                opener = reactApplicationContext.currentActivity?.currentFocus?.takeIf { keyed }?.let { WeakReference(it) }
            }
            overlays.remove(tag)
            overlays.add(tag)
            starts[tag] = if (focusTag != View.NO_ID) focusTag else tag
            markDefault(starts.getValue(tag), FOCUS_TRIES)
            focusWhenShown(starts.getValue(tag), FOCUS_TRIES)
        }
    }

    /** An overlay closed. The last one gives focus back to what opened the first. */
    @ReactMethod
    fun popScope(tag: Int) {
        UiThreadUtil.runOnUiThread {
            starts.remove(tag)
            if (!overlays.remove(tag)) return@runOnUiThread
            val under = overlays.lastOrNull()
            markDefault(if (under != null) starts[under] ?: under else if (mode != OFF) home() else View.NO_ID, FOCUS_TRIES)
            if (under != null) return@runOnUiThread
            // Opened by the app (Continue watching, an error) rather than from a button: start on Play.
            val back = opener?.get()?.takeIf { it.isAttachedToWindow && it.isShown }
            if (back != null) request(back) else if (mode != OFF && home() != View.NO_ID) focusWhenShown(home(), FOCUS_TRIES)
            opener = null
        }
    }

    /** A prompt that doesn't trap focus is shown: it becomes the front, and focus goes to it. */
    @ReactMethod
    fun pushFront(tag: Int, cardTag: Int) {
        UiThreadUtil.runOnUiThread {
            fronts.remove(tag)
            fronts.add(tag)
            frontCards[tag] = if (cardTag != View.NO_ID) cardTag else tag
            if (mode == OFF || overlays.isNotEmpty()) return@runOnUiThread
            markDefault(tag, FOCUS_TRIES)
            focusWhenShown(tag, FOCUS_TRIES)
        }
    }

    /** The prompt went ([boxTag]: all of it, its X too): the default goes back to the previous front, else Play. */
    @ReactMethod
    fun popFront(tag: Int, boxTag: Int) {
        UiThreadUtil.runOnUiThread {
            frontCards.remove(tag)
            if (!fronts.remove(tag) || mode == OFF || overlays.isNotEmpty()) return@runOnUiThread
            markDefault(home(), FOCUS_TRIES)
            val root = reactApplicationContext.currentActivity?.window?.decorView ?: return@runOnUiThread
            val focused = root.findFocus()
            if (focused == null) {
                // Its view already gone with focus on it: the watcher's restore was too early to know.
                focusWhenShown(home(), FOCUS_TRIES)
            } else if (root.findViewById<View>(boxTag)?.let { isInside(it, focused) } == true) {
                // It fades out still holding focus; once it was gone Android picked the window's first
                // button (Audio) for a moment. Hand focus over now. Focus already elsewhere stays there.
                homeView(root)?.let { request(it) }
            }
        }
    }

    /** The player's keys (OK, Up, Play): focus to the prompt in front, else Play. Not into an open overlay. */
    @ReactMethod
    fun focusHome() {
        UiThreadUtil.runOnUiThread {
            if (mode == OFF || overlays.isNotEmpty()) return@runOnUiThread
            val root = reactApplicationContext.currentActivity?.window?.decorView ?: return@runOnUiThread
            val home = homeView(root)
            if (home != null && home.isShown && (home.hasFocus() || request(home))) return@runOnUiThread
            if (home() != View.NO_ID) focusWhenShown(home(), FOCUS_TRIES)
        }
    }

    /**
     * Android restores focus by itself: a view group asked for focus before its layout gets it
     * back on its next layout pass (Fabric lays views out directly), to its default focus, and
     * with none marked that is its first focusable view -- the player's back arrow. Seen as
     * focus bouncing off Resume while the Continue watching prompt was up. Marking where focus
     * belongs (Play, or the open overlay's start) makes those restores land there. [View.NO_ID]
     * unmarks.
     */
    private fun markDefault(tag: Int, tries: Int) {
        if (tries == FOCUS_TRIES) wantedDefault = tag else if (tag != wantedDefault) return
        val view = if (tag == View.NO_ID) null else reactApplicationContext.currentActivity?.findViewById<View>(tag)
        if (view == null && tag != View.NO_ID) {
            if (tries > 0) UiThreadUtil.runOnUiThread({ markDefault(tag, tries - 1) }, FOCUS_RETRY_MS)
            return
        }
        defaultView?.get()?.takeIf { it !== view }?.isFocusedByDefault = false
        view?.isFocusedByDefault = true
        defaultView = view?.let { WeakReference(it) }
    }

    /** A Touchable with a hold action got focus ([tag]), or lost it (-1 and the tag it had). */
    @ReactMethod
    fun setHoldTarget(tag: Int, was: Int) {
        UiThreadUtil.runOnUiThread {
            if (tag != View.NO_ID) holdTarget = tag else if (holdTarget == was) holdTarget = View.NO_ID
        }
    }

    /** A poster row's view, by React tag; again when its posters change (forgets where focus was). */
    @ReactMethod
    fun addRow(tag: Int, top: Int) {
        UiThreadUtil.runOnUiThread {
            rows[tag] = top
            lastInRow.remove(tag)
        }
    }

    @ReactMethod
    fun removeRow(tag: Int) {
        UiThreadUtil.runOnUiThread {
            rows.remove(tag)
            lastInRow.remove(tag)
        }
    }

    /**
     * A focus group ([groupKey]); again to move its entry view. [enterFrom] and [trap] are
     * direction masks: up 1, down 2, left 4, right 8. [rail]: the side rail ([enterPage], Back).
     */
    @ReactMethod
    fun addGroup(tag: Int, entryTag: Int, enterFrom: Int, trap: Int, rail: Boolean) {
        UiThreadUtil.runOnUiThread {
            val g = groups[tag]
            if (g == null) groups[tag] = Group(entryTag, enterFrom, trap, rail)
            else { g.entry = entryTag; g.enterFrom = enterFrom; g.trap = trap }
        }
    }

    @ReactMethod
    fun removeGroup(tag: Int) {
        UiThreadUtil.runOnUiThread { groups.remove(tag) }
    }

    /** A rail tab was chosen: once the page has drawn, focus goes into it (the rail closes). */
    @ReactMethod
    fun enterPage(railTag: Int, sameTab: Boolean) {
        UiThreadUtil.runOnUiThread {
            // Another tab: the old page's views are still up until it goes; never land on them.
            val rail = reactApplicationContext.currentActivity?.findViewById<View>(railTag)
            val stale = if (sameTab || rail == null) emptyList()
                else (pageFocus + pageStarts).mapNotNull { it.get()?.takeIf { v -> v.isShown && !isInside(rail, v) } }
            val chosen = reactApplicationContext.currentActivity?.currentFocus?.takeIf { rail != null && isInside(rail, it) }
            enterPageTry(railTag, ENTER_TRIES, stale, ENTER_TRIES - ENTER_START_TRIES, chosen)
        }
    }

    /**
     * Into the page: where the viewer was in it last, else its start, else (with [topAt] tries left) its top;
     * waits while the old page is up. [from]: the rail item chosen; the remote moved off it, so it stays there.
     */
    private fun enterPageTry(railTag: Int, tries: Int, stale: List<View>, topAt: Int = PAGE_TRIES - START_WAIT_TRIES, from: View? = null) {
        val root = reactApplicationContext.currentActivity?.window?.decorView as? ViewGroup ?: return
        val rail = root.findViewById<View>(railTag) ?: return
        val focus = root.findFocus()
        if (focus != null && !isInside(rail, focus)) return
        if (from != null && focus != null && focus !== from) return
        if (stale.none { it.isShown }) {
            val start = rememberedPage(rail, stale) ?: pageStart(rail, stale)
            // No start yet: wait a moment for the page to draw its own, then its top (the start
            // takes over when it comes, unless the viewer moved).
            val page = start ?: if (tries <= topAt) fallback(root, rail) else null
            if (page != null && own(page)) return
        }
        if (tries > 0) {
            UiThreadUtil.runOnUiThread({ enterPageTry(railTag, tries - 1, stale, topAt, from) }, FOCUS_RETRY_MS)
        }
    }

    /**
     * A page's first item is its start (Touchable's preferFocus), once it has mounted. On a page it
     * is only remembered, and focused unless the viewer chose the current focus with a D-pad key
     * (or it is in the rail): never taken from where the viewer moved. Anywhere
     * else (player, dialogs, sheets, stack screens) it is focused now.
     */
    @ReactMethod
    fun prefer(tag: Int) {
        UiThreadUtil.runOnUiThread { preferTry(tag, FOCUS_TRIES) }
    }

    private fun preferTry(tag: Int, tries: Int) {
        val activity = reactApplicationContext.currentActivity
        val view = activity?.findViewById<View>(tag)
        val root = activity?.window?.decorView as? ViewGroup
        if (view == null || root == null || !view.isAttachedToWindow) {
            if (tries > 0) UiThreadUtil.runOnUiThread({ preferTry(tag, tries - 1) }, FOCUS_RETRY_MS)
            return
        }
        val rail = railView(root)
        val onPage = rail != null && mode == OFF && overlays.isEmpty() && !covered(rail) && !isInside(rail, view)
        if (!onPage) {
            if (view.isShown && (view.hasFocus() || view.requestFocus())) return
            if (tries > 0) UiThreadUtil.runOnUiThread({ preferTry(tag, tries - 1) }, FOCUS_RETRY_MS)
            return
        }
        pageStarts.removeAll { it.get().let { v -> v == null || v === view } }
        pageStarts.add(WeakReference(view))
        if (pageStarts.size > 8) pageStarts.removeAt(0)
        val cur = activity.currentFocus
        // Take focus unless the viewer chose it with a key. In the rail they did, except where Android put it:
        // a page slower than enterPageTry waits (signing out of Telegram) then left the remote on Search.
        val viewerChose = cur != null && (cur === chosen?.get() || (isInside(rail, cur) && cur !== strayInRail?.get()))
        if (view.isShown && view.isFocusable && !view.hasFocus() && !viewerChose) {
            own(view)
        }
    }

    /** Focus this view, or the first focusable view inside it. */
    @ReactMethod
    fun focus(tag: Int) {
        UiThreadUtil.runOnUiThread { focusWhenShown(tag, FOCUS_TRIES) }
    }

    /**
     * A view JS has just rendered may not be mounted, or may still be display: none, when this
     * runs: try again for a few frames.
     */
    private fun focusWhenShown(tag: Int, tries: Int) {
        val view = reactApplicationContext.currentActivity?.findViewById<View>(tag)
        if (view != null && view.isShown && (view.hasFocus() || request(view))) return
        if (tries > 0) UiThreadUtil.runOnUiThread({ focusWhenShown(tag, tries - 1) }, FOCUS_RETRY_MS)
    }

    override fun invalidate() {
        // A reload: the new JS starts with the remote left alone.
        UiThreadUtil.runOnUiThread {
            mode = OFF
            overlays.clear()
            starts.clear()
            fronts.clear()
            frontCards.clear()
            held.clear()
            holdTarget = View.NO_ID
            rows.clear()
            lastInRow.clear()
            groups.clear()
            swallowBackUp = false
            pageFocus.clear()
            pageStarts.clear()
            chosen = null
            railReturn = null
            holdFired = false
            opener = null
            defaultView = null
        }
        super.invalidate()
    }
}
