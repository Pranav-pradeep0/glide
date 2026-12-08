# Platform guidelines: tabs, segmented controls, chips, single-choice lists (Android phone + TV, iOS/tvOS reference)

Note on method: m3.material.io and developer.apple.com HIG pages render with JavaScript and returned only titles to the fetch tool. Material facts below come from Google's own developer.android.com Compose pages and the official material-components-android docs on GitHub (which mirror M3 specs). Apple facts come from the HIG JSON data endpoints (same text as the live HIG pages). Researched 2026-12-08.

## 1. Material Design 3 (phone): what each component is for

### Takeaway
M3 splits "where am I" from "what am I choosing": tabs switch between peer content groups (primary = main destinations, secondary = sub-sections inside content); segmented buttons are for 2–5 side-by-side options; filter chips are for filtering content by tags, single- or multi-select, and are the fallback when choices are complex or more than five. Segmented buttons are being replaced by "connected button groups" in M3 Expressive.

### Cited Findings
- Tabs "allow you to organize groups of related content". Primary tabs: "Placed at the top of the content pane under a top app bar. They display the main content destinations, and should be used when just one set of tabs are needed." Secondary tabs: "Used within a content area to further separate related content and establish hierarchy. They are necessary when a screen requires more than one level of tabs." — [Android Developers: Tabs (Compose)](https://developer.android.com/develop/ui/compose/components/tabs)
- Tab `selected` param "Determines whether the current tab is visually highlighted"; tabs can be text, icon, or both; `enabled=false` shows a disabled tab. — [Android Developers: Tabs (Compose)](https://developer.android.com/develop/ui/compose/components/tabs)
- MDC-Android tab specs: tab height "48dp (inline text) or 72dp (non-inline text and icon)"; indicator default height 2dp (`tabIndicatorHeight`), color `colorPrimary`, gravity bottom, not full-width by default, "elastic" animation, 250 ms. Fixed tabs "display all tabs on one screen, with each tab at a fixed width"; scrollable tabs "some tabs will remain off-screen until scrolled"; scrollable min width 72dp, max width 264dp. No max/min tab count is stated. — [material-components-android Tabs.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/Tabs.md)
- Badges on tabs: optional on both primary and secondary; numeric via `BadgeDrawable` (`tab.getOrCreateBadge()`, `badge.number`); examples show 1, 88, 999; no max stated. Content descriptions for tabs and badges are optional but "we strongly encourage their use". — [material-components-android Tabs.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/Tabs.md)
- Compose M3: `PrimaryIndicator` default width 24.dp, height/shape from `PrimaryNavigationTabTokens.ActiveIndicatorHeight/Shape` (value not printed in docs); `SecondaryIndicator` full-tab-width underline. Old `TabRowDefaults.Indicator` and `tabIndicatorOffset` deprecated in material3 1.4.0. — [Compose M3 TabRowDefaults](https://developer.android.com/reference/kotlin/androidx/compose/material3/TabRowDefaults)
- Segmented buttons: "Use a segmented button to let users choose from a set of options, side-by-side." Single-select "Lets users choose one option"; multi-select "Lets users choose between two and five items. For more complex choices, or more than five items, use chips." Selected segment shows a check mark (single-select example: 'Day' selected "and shows a check mark"). Multi-select allows "any number of options, including none." — [Android Developers: Segmented button](https://developer.android.com/develop/ui/compose/components/segmented-button)
- Flutter's M3 SegmentedButton docs also state segmented buttons are "typically used in cases where there are only 2-5 options". — [Flutter SegmentedButton](https://api.flutter.dev/flutter/material/SegmentedButton-class.html)
- M3 Expressive: connected button groups replace segmented buttons; they support single-select, multi-select and selection-required patterns. — [Android Developers: Button groups](https://developer.android.com/develop/ui/compose/components/button-group); [Compose ButtonGroup reference](https://developer.android.com/reference/kotlin/androidx/compose/material3/ButtonGroup.composable) (deprecation wording reported via search summary and a secondary Japanese article [Qiita](https://qiita.com/Nabe1216/items/5a4dcc1910431ed3b101); not read verbatim on m3.material.io)
- Filter chips: "use tags or descriptive words to filter content"; "a good alternative to toggle buttons or checkboxes"; checkable by default; checked icon visible by default and "overlays the chip icon". `ChipGroup app:singleSelection` switches single/multi (default multi); `app:selectionRequired` will "prevent all child chips from being deselected". Min height 32dp; min touch target 48dp (`chipMinTouchTargetSize`). Chip text is read by TalkBack automatically, "Additional content labels are usually unnecessary." — [material-components-android Chip.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/Chip.md)

### Inferences
- Rule of thumb from these sources: tabs = switch the whole content panel among peer groups; segmented/button group = 2–5 mutually exclusive view/mode options where showing all at once matters; filter chips = narrow a list, many options or multi-select; radio list (in a sheet/dialog) = longer single-choice sets.
- Selection in M3 is shown by more than colour: an indicator bar under tabs, a check mark in segments and filter chips.
- For a phone player app, "subtitle track" or "quality" style choices with >5 options fit a radio list better than segments.

### Gaps
- Could not read m3.material.io directly (JS-only), so exact M3 wording on: primary indicator thickness (commonly cited as 3dp rounded vs 2dp secondary — unverified here), badge guidance on tabs, "don't nest tabs", radio button / list / bottom sheet / side sheet usage, and M3 dark-theme rules (surface tones, avoiding saturated colours). Treat these as unverified.

## 2. Android TV / Google TV (Compose for TV, androidx.tv.material3)

### Takeaway
TV tabs have two indicator styles: pill (full-page main destinations) and bar/underline (sub-sections), and three states: default, focused, selected. The standard TV pattern selects a tab when it receives focus (`onFocus`), with the indicator colour changing depending on whether the tab row has focus. All TV components describe state through scale, border, glow and colour, with "selected" a separate axis from "focused". Leanback is deprecated.

### Cited Findings
- TV tabs: "Tabs can scroll horizontally. A UI can have as many tabs as needed." "Tabs are displayed next to each other as peers, in categories of equal importance." Two indicators: Pill and Bar. "Pill indicator tabs are recommended for organizing full pages. They display the main content destinations. Bar indicator tabs are used within a content area to further separate related content and establish hierarchy." States: Default, Focused, Selected. Behavior: "When moving from one tab to the next the content below also slides left or right based on the tab movement." — [Android TV design: Tabs](https://developer.android.com/design/ui/tv/guides/components/tabs)
- `TabRowDefaults.PillIndicator(currentTabPosition, doesTabRowHaveFocus, activeColor = onSurface, inactiveColor = secondaryContainer.copy(alpha = 0.4f))` "Adds a pill indicator behind the tab". `UnderlinedIndicator(..., activeColor = primary, inactiveColor = secondary)` "Adds an underlined indicator below the tab". `doesTabRowHaveFocus` = "whether any tab in TabRow is focused". So the selected-tab indicator is bright when the row has focus and dimmed when focus is down in the content. — [androidx.tv.material3 TabRowDefaults](https://developer.android.com/reference/kotlin/androidx/tv/material3/TabRowDefaults)
- TV `Tab` has `onFocus: () -> Unit` "called when this tab is focused"; canonical sample sets `selectedTabIndex = index` in `onFocus` (focus selects). Alternatives in samples: change on click instead of focus, and a debounced row to avoid switching panels on every D-pad step; `Modifier.focusRestorer()` returns focus to last tab. — [Tab.composable](https://developer.android.com/reference/kotlin/androidx/tv/material3/Tab.composable); [TabRow.composable](https://developer.android.com/reference/kotlin/androidx/tv/material3/TabRow.composable); [composables.com TabRow examples](https://composables.com/jetpack-compose/androidx.tv/tv-material/components/TabRow/examples)
- Focus system: "TV heavily relies on different main states (default, focused, pressed)". "At any given time, users should be able to focus on only one focusable element." Indicators: Scale, Border, Glow, Colors. Scale defaults "1.025, 1.05 and 1.1x" (vary by element size). Glow level "ranging from 2dp - 32dp". Outline = width, inset, colour. Surfaces at elevation +1 to +5 tinted from primary colour for tonal contrast. "A focusable element has the 3 main states: default, focused and pressed, with additional states: enabled, disabled and selected forming a matrix." Chips are shown in a matrix including "Enabled + Selected" in default/focused/pressed. — [Android TV design: Focus system](https://developer.android.com/design/ui/tv/guides/styles/focus-system)
- androidx.tv.material3 provides FilterChip ("Material Design filter chip"), AssistChip, InputChip, SuggestionChip, ListItem/DenseListItem, RadioButton, Checkbox, and selectable `Surface`; selectable chips and surfaces have separate `SelectableChip*/SelectableSurface*` Border, Colors, Glow, Scale and Shape types "for all TV states", and ListItem has ListItemBorder/Colors/Glow/Scale/Shape "for different interaction states". — [androidx.tv.material3 package summary](https://developer.android.com/reference/kotlin/androidx/tv/material3/package-summary)
- Leanback: the artifact is deprecated, docs direct to Compose for TV; migration guide recommends screen-by-screen migration. — [Leanback releases](https://developer.android.com/jetpack/androidx/releases/leanback); [Migrate to Compose for TV](https://developer.android.com/training/tv/playback/leanback/migrate-to-compose)

### Inferences
- On TV, "focused" (where the remote is) and "selected" (current value) must look different and can co-exist on one item (focused+selected). Common pattern from the APIs: focus = scale/glow/bright fill; selected = check/indicator that persists when focus leaves.
- Focus-selects tabs suit content-preview rows; for tabs that load heavy content (e.g. network lists), Google's own samples show click-to-select or debounce.

### Gaps
- Could not fetch the TV chips and lists design pages (404 at guessed URLs); no spec numbers for TV chip/list sizes or the exact ListItem selected vs focused default colours.
- No primary source found describing the Google TV app's own filter chips.

## 3. Apple HIG (iOS/tvOS reference)

### Takeaway
Apple: tab bars are for navigating app sections (never actions or filters); segmented controls are for closely related choices on one view, max ~5 segments on iPhone (~5–7 wide). On tvOS, segments select on focus, so keep other focusables away, and prefer a split view for content filtering. Focus and selection are distinct states on tvOS.

### Cited Findings
- Segmented controls: "provide closely related choices that affect an object, state, or view"; "Consider a segmented control when it's important ... to clearly show their selection state"; don't mix actions and selection in one control; "Aim for no more than about five to seven segments in a wide interface and no more than about five segments on iPhone"; keep segments equal width; "Prefer using either text or images — not a mix of both"; "Use nouns or noun phrases for segment labels." — [HIG: Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) (text via [JSON](https://developer.apple.com/tutorials/data/design/human-interface-guidelines/segmented-controls.json))
- iOS: "Consider a segmented control to switch between closely related subviews ... For switching between completely separate sections of an app, use a tab bar instead." — [HIG: Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls)
- tvOS: "Consider using a split view instead of a segmented control on screens that perform content filtering." "Avoid putting other focusable elements close to segmented controls. Segments become selected when focus moves to them, not when people click them." — [HIG: Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls)
- Tab bars: "Use a tab bar to support navigation, not to provide actions." "It's generally easier to navigate among fewer tabs." Badges: "Reserve badges for critical information so you don't dilute their impact." "Don't disable or hide tab bar buttons, even when their content is unavailable ... If a section is empty, explain why." — [HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) (via [JSON](https://developer.apple.com/tutorials/data/design/human-interface-guidelines/tab-bars.json))
- tvOS tab bar: at top; "height of a tab bar is 68 points, and its top edge is 46 points from the top of the screen"; "focus always returns to the tab bar at the top of the page when people press Menu"; "the selected tab includes a drop shadow that emphasizes its selected state"; "translucent, and only the selected tab is opaque"; overflow fades at right; live-TV apps order tabs Live, recorded, other. — [HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- Focus vs selection: "In many cases, focusing an item also selects it. The exception is when automatic selection might cause a distracting context shift, like opening a new view." tvOS items have up to five states: Unfocused, Focused ("elevation to the foreground, illumination, and animation"), Highlighted (pressed), Selected ("chosen or activated"), Unavailable. tvOS "generally uses the parallax effect"; focusing often increases scale, so "make sure the larger item doesn't crowd the surrounding interface". "Use a focus ring for a text or search field, but use a highlight in a list or collection." "Avoid changing focus without people's interaction." — [HIG: Focus and selection](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection) (via [JSON](https://developer.apple.com/tutorials/data/design/human-interface-guidelines/focus-and-selection.json))

### Inferences
- Apple and Google agree: tabs = navigation between peer sections; segmented = small mutually exclusive set on one view; >5 options → another pattern (chips on Android, list/picker or split view on Apple).
- Both TV platforms accept "focus selects" for tab/segment rows but warn against it when it causes heavy context changes.

### Gaps
- Did not fetch HIG pages for pickers, menus and checkmark lists; no quoted guidance on checkmark single-choice lists here.

## 4. Accessibility rules

### Takeaway
Android: 48x48dp minimum touch target, text contrast 4.5:1 (<18sp, or bold <14sp) else 3:1, expose roles and unique descriptions. TV: exactly one focused element at a time, always visibly marked. Apple: every element reachable by focus on tvOS.

### Cited Findings
- "Each interactive UI element have a focusable area, or touch target size, of at least 48dp x 48dp. Larger is even better." Compose Material `Button`, `IconButton`, `ListItem` enforce this. — [Android: Make apps more accessible](https://developer.android.com/guide/topics/ui/accessibility/apps)
- Contrast: text <18sp, or bold <14sp: at least 4.5:1; all other text at least 3:1. — [Android: Make apps more accessible](https://developer.android.com/guide/topics/ui/accessibility/apps)
- Use `Role` semantics (e.g. `Role.Button`, `Role.Switch`) so screen readers announce type; descriptions should be unique and not redundant ("Submit" not "Submit button"). — [Android: Make apps more accessible](https://developer.android.com/guide/topics/ui/accessibility/apps)
- Chips: 32dp visual height, 48dp touch target by default. — [material-components-android Chip.md](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/components/Chip.md)
- TV: only one focusable element focused at a time; state shown via scale/border/glow/colour. — [Android TV design: Focus system](https://developer.android.com/design/ui/tv/guides/styles/focus-system)
- tvOS: "make sure that people can bring focus to every element in your app." — [HIG: Focus and selection](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection)

### Inferences
- Unselected tab/chip labels are text, so they fall under the 4.5:1 rule at typical 14sp sizes; dimming unselected labels on a dark background must still meet it.
- Selected state should be exposed to TalkBack (tabs as Role.Tab with selected; chips/radios as selectable), but no primary source quoted here.

### Gaps
- Apple 44x44pt minimum hit target and M3 3:1 non-text (indicator) contrast not re-verified in this session.
- No source quoted for TalkBack's "Tab, selected, 1 of 3" announcement or Compose `Modifier.selectableGroup()` guidance.
