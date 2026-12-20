## Findings

- **Tablet header forces horizontal page scrolling** (severity: high)  
  Where: home, 768, light and dark, `home-768-light.png`, `home-768-dark.png` (also visible across the 768px pack).  
  The page renders 838px wide at a 768px viewport, leaving a blank strip at the right and clipping the header. This is a real page overflow, not just a scrollable strip.  
  Likely cause: the desktop header remains in effect above 760px, while its fixed gaps and tabs exceed the available width ([app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:60), [app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:494)).

- **Phone navigation hides the Home tab without signaling content to the left** (severity: medium)  
  Where: knowledge, 375, light and dark, `knowledge-375-light.png`, `knowledge-375-dark.png` (also visible on other non-Home phone pages).  
  The tab strip starts at Library, so Home is out of view; the fade only hints at more tabs to the right. Users may miss the Home destination.  
  Likely cause: the active tab is automatically scrolled into view on narrow screens ([app.js](/run/media/keval/New%20Volume/YT%20KB/web/static/app.js:7), [app.js](/run/media/keval/New%20Volume/YT%20KB/web/static/app.js:206), [app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:534)).

- **Settings selects lack accessible names** (severity: medium)  
  Where: settings-general and settings-routing, 375, light and dark, `settings-general-375-light.png`, `settings-routing-375-light.png` (same controls appear in dark mode).  
  The visible captions do not give several selects a programmatic name, as flagged by the critical `select-name` checks.  
  Likely cause: select markup in the settings renderers ([app.js](/run/media/keval/New%20Volume/YT%20KB/web/static/app.js:1693), [app.js](/run/media/keval/New%20Volume/YT%20KB/web/static/app.js:1772)).

- **Floating Ask button covers Local AI controls** (severity: medium)  
  Where: settings-local, 375, light and dark, `settings-local-375-light.png`, `settings-local-375-dark.png`.  
  The floating button sits over the right side of the model list, obscuring status/action content while scrolling the page.  
  Likely cause: fixed-position `.ask-fab` ([app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:409)).

- **Rating badges have weak contrast** (severity: medium)  
  Where: home, 375, light, `home-375-light.png`; library, 375, light, `library-375-light.png`; also flagged on the video panel.  
  The small Watch/Skim/Skip labels are difficult to read against their pale backgrounds; the contrast checks flag these badges across multiple pages.  
  Likely cause: `.vb` status colors and their theme variables ([app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:13), [app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:175)).

- **Several small controls are difficult to tap** (severity: low)  
  Where: playlists and categories, 375, light and dark, `playlists-375-light.png`, `categories-375-light.png`.  
  The 18px information buttons are tiny touch targets; the 26px status controls on video rows are also below the pack’s 40px threshold.  
  Likely cause: `.tip` and `.st` sizing ([app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:128), [app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:452)).

- **Some paired controls have visibly different heights** (severity: low)  
  Where: settings-local, 375, light, `settings-local-375-light.png`; playlists, 375, light, `playlists-375-light.png`.  
  The model-name input and Download button, and the library-name input and Create button, do not align vertically. The pack reports 34px versus 40px action heights.  
  Likely cause: mobile minimum heights are applied to buttons, while inputs keep their base height ([app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:565)).

## False alarms in checks.json

- **`cut_off_text`:** Hidden `.tip-text` descriptions are intentionally clipped for accessibility; list metadata and titles use ellipses by design ([app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:131), [app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:181)).
- **`off_screen`:** Category chips clipped within row metadata are ellipsized; they do not create page overflow ([app.css](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:183)).
- **`overlapping`:** The library overlap reports largely come from links or controls inside clickable video rows; the screenshots do not show text collisions. The separate 768px page overflow is real.
- **`small_targets`:** The logo and some status indicators are not standalone touch actions; the information buttons are genuine small targets and are reported above.

## RESULT: DONE
## Files changed
- None — read-only review.
## Checks run
- Read `checks.json`, reviewed the requested screenshots, and inspected `app.css` and `app.js`.
## Notes
- Tablet overflow is consistent across the 768px screenshots.