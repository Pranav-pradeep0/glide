# Tabs, segmented controls, chips and dropdowns; 10-foot (TV) selection and focus design

Research date: 2026-12-08. Dates of each source are noted inline.

## 1. When tabs, segmented controls, filter chips or single-choice lists work best

### Takeaway
Tabs suit a few clearly grouped, peer sections where users do not need to compare across them. Keep the count low, because a scrolling tab row hides options. Segmented controls suit a few mutually exclusive options that change the view straight away. Filter chips suit a handful of quick filters, with a fuller panel for the rest. Radio lists or dropdowns suit choices that are submitted later, or long option sets. NN/g documents specific failures with tabs. For segmented controls, the guidance comes from design systems, not usability studies.

### Cited Findings
- NN/g "Tabs, Used Right" (Evan Sunwall, published 2024-08-02, reviewed 2026-09-02; updates Nielsen's 2007 piece). Use tabs for lengthy content with clear groupings. Keep the number of tabs low: "too many tabs push some into a carousel, where they are harder to find." Use them only when non-default tabs hold supplemental content. Avoid them when users need to compare information across tabs. Prefer accordions on mobile. — [NN/g](https://www.nngroup.com/articles/tabs-used-right/)
- Same article: "Mixing in-page and navigation tabs within one tab control will disorient users." All tabs in a control should look and behave the same. Use one row only, since stacked rows make the selected tab ambiguous. Place tabs above the panel, because "vertical and bottom list arrangements will cause users to overlook the tabs." Labels should be one or two plain words, not all caps. Put the most-used content first and select it by default. — [NN/g](https://www.nngroup.com/articles/tabs-used-right/)
- Problems NN/g documents with real sites:
  - CNN: the selected tab was barely distinguishable, because bold text was the only cue.
  - MongoDB Atlas: low-contrast unselected tabs looked like disabled or unselectable features.
  - Panera: tabs sat too far from their panel.
  - Variety: an unfamiliar label ("Legit") gave weak information scent.
  - Okta: an indicator that auto-advanced through tabs.
  - Patagonia: scrolling tabs, cited as a reasonable example that still "reduces discoverability."
  - [NN/g](https://www.nngroup.com/articles/tabs-used-right/)
- NN/g on toggles: toggles may replace two radio buttons or one checkbox for two opposing states, and suit instant-effect settings. Radio buttons allow one selection from several options. Controls that act instantly should be kept apart from those that need a command button. — [NN/g toggle guidelines](https://www.nngroup.com/articles/toggle-switch-guidelines/)
- Apple HIG: a segmented control is "a linear set of two or more segments, each of which functions as a button," used to switch between closely related subviews. — [Apple HIG segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls)
- Design-system practice: "Radios are form controls that users must explicitly submit. Use Segmented Controls for selections that affect the UI immediately." Also, use radios rather than segments when options need longer descriptions. — [Innovaccer design system](https://design.innovaccer.com/components/segmentedControl/usage/)
- Baymard: horizontal filter toolbars become troublesome above about 6–8 filter types. They work well when only a few filter types are needed. — [Baymard horizontal filtering](https://baymard.com/blog/horizontal-filtering-sorting-design)
- SAP Fiori (Android): a horizontally scrolling chip filter bar gives quick access to filters. Chips may either wrap to more rows or overflow to the right with horizontal scroll. — [SAP Fiori filter feedback bar](https://www.sap.com/design-system/fiori-design-android/v26-4/components/filter-feedback-bar/usage)
- NN/g "Bottom Sheets" (Page Laubheimer, 2023-06-11):
  - Use sheets only for short interactions.
  - Support Back to dismiss, and add a visible Close button rather than relying on the grab handle alone.
  - Don't stack sheets, and don't replace page-to-page flows with them.
  - The belief that sheets improve reachability is "largely incorrect."
  - These rules apply when a picker or list of choices opens in a sheet.
  - [NN/g bottom sheet](https://www.nngroup.com/articles/bottom-sheet/)
- Android TV tabs guide: TV tabs "can scroll horizontally. A UI can have as many tabs as needed," as peers of equal importance. This contrasts with NN/g's advice to keep the count low. — [Android TV tabs](https://developer.android.com/design/ui/tv/guides/components/tabs)

### Inferences
- Under five short, plain labels in one row with no scrolling fits all the sources. Once options would scroll off-screen, NN/g's discoverability warning applies, and a list or sheet is the safer choice.
- A control whose choice changes the content immediately, such as a source or quality picker, reads as a segmented control or tabs. A choice that is confirmed later reads as a radio list.

### Gaps
- No NN/g article specifically on segmented controls was found. The guidance here comes from design systems, not testing.
- No NN/g article specifically comparing filter chips with faceted filters was found. Baymard covers it from the e-commerce angle.
- Material 3 segmented-button guidance (max segments, checkmark on selection) could not be fetched; the page rendered empty.

## 2. Showing the selected state clearly, especially in dark UIs

### Takeaway
NN/g recommends at least two selection cues, such as fill plus weight or an underline plus color. Bold text alone fails. Unselected items must still look readable and tappable. WCAG treats selected state as non-text information, so the indicator needs 3:1 contrast against adjacent colors. A thin accent underline can fail if its color is too close to a dark background.

### Cited Findings
- "Use at least two selection indicators to enhance the visual salience of the selected tab." "Unselected tabs should be visible to remind users of the additional options." — [NN/g Tabs, Used Right (2024, reviewed 2026)](https://www.nngroup.com/articles/tabs-used-right/)
- WCAG 2.2 SC 1.4.11 Non-text Contrast (AA): "any visual information necessary to indicate state, such as whether a component is selected or focused" needs a minimum 3:1 contrast ratio. The ratio is not rounded, so 2.999:1 fails. — [W3C Understanding 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
- Same page: a button group where the selected button is only a darker shade of blue is cited as not passing Use of Color (1.4.1). A custom red underline under 3:1 against the background fails as the sole indicator. — [W3C Understanding 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
- Apple tvOS: the selected state is distinct from focus. "A heart-shaped button … might appear filled in the selected state and empty in the deselected state." — [Apple HIG Focus and selection](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection)
- Android TV tabs offer two indicators. A pill is "recommended for organizing full pages" (main destinations). A bar or underline is used "within a content area to further separate related content and establish hierarchy." — [Android TV tabs](https://developer.android.com/design/ui/tv/guides/components/tabs)
- Microsoft (TV): colors render differently across TVs. If a UI "relies on subtle differences in color to differentiate parts of the UI, colors could blend together and users could get confused." — [Microsoft Designing for Xbox and TV (updated 2026-03-13)](https://learn.microsoft.com/en-us/windows/apps/design/devices/designing-for-tv)
- Pill vs underline trend: practitioner component docs recommend underlines for switching content panels, and pills or filled indicators for navigation or filter-style switching, where a filled active state is easier to read. No authoritative comparative study was found. — [21st.dev React tabs](https://21st.dev/blog/react-tabs-components); [Hotfix UI tabs docs](https://ui.hotfix.jobs/docs/components/tabs)

### Inferences
- In a dark UI, a filled pill (light or accent fill with contrasting text) plus a weight change gives two cues and a large, high-contrast area. A 2px accent underline alone is one cue and must be checked for 3:1 against the dark surface.
- Unselected labels should stay at readable contrast, not dimmed to look disabled, per NN/g's MongoDB example.

### Gaps
- No 2023–2026 usability study directly comparing pill and underline tabs was found. The trend evidence is practitioner opinion.
- Smashing, UX Collective and Material blog pieces on the pill-tab trend were not located in this pass.

## 3. Showing counts in tabs and filters

### Takeaway
Baymard's testing shows that a count alone ("Filter (3)") performs poorly. Users still have to open the panel to see what is applied. Show the applied items themselves as removable chips, and use a count only alongside them. No primary usability research was found on counts inside tab labels.

### Cited Findings
- Baymard, "Display 'Applied Filters' in an Overview (28% Don't)" (Kathryn Reeves, 2020-10-06, updated 2026-05-13):
  - Showing only a count of applied filters performed poorly, because users had to open the filter panel to see or remove them.
  - On mobile, Baymard recommends a horizontal chip list, plus a count such as "4 Filters Applied," plus a visibly truncated last chip.
  - Truncating less than half a chip is easy to miss.
  - [Baymard](https://baymard.com/blog/how-to-design-applied-filters)
- Same article:
  - 28% of benchmarked sites show no applied-filter overview.
  - Mobile users repeatedly reopened the filter panel just to confirm selections.
  - Users who missed one applied filter wrongly concluded the catalog lacked suitable products.
  - Filters applied automatically are often forgotten.
  - Users valued seeing the resulting count of products.
  - [Baymard](https://baymard.com/blog/how-to-design-applied-filters)
- Baymard mobile guideline #2572 "Applied Filters on Mobile": issue first observed December 2023, updated most recently July 2026. The full text is paywalled. — [Baymard guideline](https://baymard.com/guidelines/2572-applied-filters-on-mobile)
- eBay's design system shows a mobile bar combining "Filter (2)" with quick chips. — [eBay Playbook filtering patterns](https://playbook.ebay.com/design-system/patterns/filtering-patterns)

### Inferences
- A count in a tab or segment ("Sources 12") tells the user how much is in that view. A filtered state should name what is filtered, not just show a number.
- When a selection was made automatically (a default choice), it is the case Baymard flags as "often forgotten," so it should be visibly labelled.

### Gaps
- No NN/g or Baymard research on numeric badges or counts inside tab labels was found.

## 4. How TV focus should differ from selection (10-foot UI)

### Takeaway
All platforms treat focus (where the remote cursor is) and selection (what is chosen or active) as separate states. Both must stay visually distinct at once. Focus is bold and unmistakable from across the room: scale, a white or inverted fill, an outline, or a glow, often combined. The selected-but-unfocused state is quieter, and focused-and-selected is its own state. Apple's own focused button is an opaque white fill with black text, enlarged.

### Cited Findings
- Android TV focus system:
  - Focus is "the key state definition for TV design."
  - Indicators are scale, border/outline, glow and color, and these can be mixed.
  - Default scale values are 1.025, 1.05 and 1.1x.
  - Elements have default, focused and pressed states, with enabled, disabled and selected "forming a matrix."
  - The chip matrix shows separate visuals for enabled, enabled+selected, disabled and disabled+selected, each in default, focused and pressed.
  - [Android TV focus system](https://developer.android.com/design/ui/tv/guides/styles/focus-system)
- Android TV tabs: three states, default, focused and selected. Pill tabs for page-level destinations, bar tabs inside content. — [Android TV tabs](https://developer.android.com/design/ui/tv/guides/components/tabs)
- Compose for TV launch post (2023-05-10): the sample `TabRow` updates `selectedTabIndex` in `onFocus`, so focusing a tab selects it. The library provides "big, bold focus for selected elements." — [Android Developers Blog](https://android-developers.googleblog.com/2023/05/building-pixel-perfect-living-room-experiences-compose-for-tv.html)
- Apple HIG "Focus and selection" (changelog to 2023-10-24):
  - Focusable items have up to five visually distinct states: unfocused, focused, highlighted, selected and unavailable.
  - The focused button is larger, with an opaque white background, black text and a deeper shadow.
  - The selected state is the same size as unfocused.
  - Focusing can also select an item, "the exception is when automatic selection might cause a distracting context shift."
  - "Avoid changing focus without people's interaction."
  - Focus must reach every element on tvOS.
  - Use a highlight, not a ring, in lists and collections.
  - [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection)
- Amazon Fire TV:
  - "Your app should clearly indicate which on-screen element currently has the focus," so users who look away can find it again.
  - On pressing Select, the element "should momentarily change to the selected state."
  - Body text should be at least 14sp (about 28px at 1080p).
  - Keep the focused item inside the inner 90% safe zone.
  - Cool colors work better than warm.
  - Every actionable element must be reachable by D-pad.
  - [Amazon Fire TV design guidelines](https://developer.amazon.com/docs/fire-tv/design-and-user-experience-guidelines.html)
- Amazon Vega: focus indication is not automatic for most components, and apps style it with onFocus/onBlur. — [Vega 0.23 focus management](https://www.developer.amazon.com/docs/vega/0.23/focus-management)
- Microsoft (Xbox/TV, updated 2026-03-13):
  - "Make the focus clear and unmistakable."
  - Controls should be at least 32 epx tall, which renders at 200% on TV.
  - Text at least 15 epx main and 12 epx secondary.
  - No more than six clicks to cross the screen.
  - Avoid essential UI within 5% of the edges.
  - Avoid tooltips on TV.
  - Show labels beside icons.
  - [Microsoft](https://learn.microsoft.com/en-us/windows/apps/design/devices/designing-for-tv)
- Roku: from 10 ft, the TV can look smaller than a phone held 1 ft away. Keep UI within a 5% margin. — [Roku Key Design Principles](https://developer.roku.com/dev/docs/key-design-principles)
- Smashing Magazine, "Designing For TV … (Part 2)" (Milan Balać, 2025-09-04):
  - Focus relies on "high contrast between the focused and unfocused elements."
  - Common styles are scale, color inversion and border, which can be combined.
  - Use bright colors sparingly, for states.
  - TV base text starts at 24px, versus 16–18px on the web.
  - Side menus are favored on TV, because a top bar is costly to return to.
  - [Smashing Magazine](https://smashingmagazine.com/2025/09/designing-tv-principles-patterns-practical-guidance/)

### Inferences
- The common pattern: focus is the loudest state (white or inverted fill and/or scale), selected is a quieter persistent cue (accent text or underline, a checkmark or filled icon), and focused+selected combines them. If selected also used a white fill, the user could not tell where the remote cursor is.
- Selecting on focus (Compose `TabRow` style) is fine for tabs whose panels load instantly. For choices that trigger a costly change, such as switching the video source, Apple's "distracting context shift" exception argues for selecting only on press.

### Gaps
- No BBC GEL TV focus guidance was found; searches returned unrelated Ofcom documents.
- No Samsung Tizen or LG webOS focus guidance was retrieved.
- No Netflix TV design talk was retrieved.
- Roku's focus-indicator specs were not found; the pages found cover general principles only.
- No current WWDC or Google I/O session transcripts were fetched. Apple lists WWDC23 sessions 10073 and 10076 and WWDC20 session 10640 as related.

## 5. Accessibility: focus appearance, contrast, target size and screen-reader tab semantics

### Takeaway
WCAG 2.2 needs selected and focus indicators at 3:1 (1.4.11 AA) and targets of at least 24x24 CSS px or adequately spaced (2.5.8 AA). The AAA focus-appearance bar (2.4.13) is a 2px-perimeter-equivalent area with a 3:1 change. In a tab list, focus and selected can diverge and then need separate indicators. TalkBack on classic Android Views announces only a tab's text by default. The selected state and position must be exposed through semantics.

### Cited Findings
- 2.4.13 Focus Appearance (AAA): the indicator area must be at least as large as a 2 CSS px thick perimeter of the unfocused component, with 3:1 contrast between the same pixels focused and unfocused. A 2px outline outside the component passes. An inset indicator needs about 3px. Only the parts that meet 3:1 count toward the area. — [W3C Understanding 2.4.13](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html)
- Same page: focus and selection are separate states. In a tablist that does not move selection with focus, the focused tab needs its own indicator. When selection follows focus, a separate per-tab focus indicator is redundant, but the group indicator must meet the criterion. — [W3C Understanding 2.4.13](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html)
- 2.4.11 Focus Not Obscured (Minimum, AA): the focused component must not be entirely hidden by author content such as sticky bars or sheets. Cited from the spec; not fetched this session. — [WCAG 2.2](https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum)
- 1.4.11 Non-text Contrast (AA): state indicators (selected, focused) need 3:1 against adjacent colors. — [W3C Understanding 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
- 2.5.8 Target Size (Minimum, AA): targets are at least 24x24 CSS px. Smaller targets pass if a 24px-diameter circle centred on each does not intersect another target or another undersized target's circle. Inline targets within sentences are exempt. — [W3C Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
- WAI-ARIA APG Tabs pattern: `tablist`, `tab` and `tabpanel` roles. `aria-selected="true"` goes on the active tab only. Arrow keys move between tabs. Automatic activation (on focus) is recommended only when panels show without noticeable delay; otherwise use manual activation (Enter/Space). — [W3C APG Tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)
- Deque: TalkBack's default announcement for an Android tab (Views TabWidget) is only its text. It "does not announce its state, or where the current tab lies in the entire TabWidget (for example, tab # of #)." Deque's fix appends selected state and position in code. — [Deque, Accessible Tabbed Navigation in Android](https://www.deque.com/blog/tabbed-navigation/)
- Compose exposes `Role.Tab` and a `selected` semantics property. No official source was found confirming that TalkBack automatically announces "N of M" for Compose tabs. — [Compose accessibility API defaults](https://developer.android.com/develop/ui/compose/accessibility/api-defaults)
- NN/g tabs accessibility: keyboard support with Enter/Space, high-contrast focus highlighting, and proper ARIA roles. — [NN/g](https://www.nngroup.com/articles/tabs-used-right/)

### Inferences
- For React Native on Android, each tab or segment should expose the tab role, its selected state and its label. Position text ("2 of 4") is worth adding to the label if testing shows TalkBack omits it.
- A 2px accent underline satisfies 1.4.11 only if its color is at least 3:1 against the dark background. Pairing it with a text weight or color change also meets NN/g's two-cue advice.

### Gaps
- TalkBack's exact announcement for React Native `accessibilityRole="tab"` with `accessibilityState={{selected:true}}` was not verified from a primary source. Test it on a device.
- Android TV-specific accessibility guidance for TalkBack on D-pad tabs was not retrieved.
