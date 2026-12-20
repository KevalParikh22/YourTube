## Findings

- **Status controls are too small for touch (medium)**  
  Where: home, 375, light and dark — `home-375-light.png`, `home-375-dark.png`; also library and selection-bar at 375.  
  The circular status buttons are only 26×26 px, making frequent video rating and status changes difficult on a phone. The check pack reports the same size for these controls.  
  Likely cause: `.st` sets a 26×26 px target, and the mobile rules don’t enlarge it ([app.css:192](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:192), [app.css:565](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:565)); see [checks.json:751](/run/media/keval/New%20Volume/YT%20KB/docs/internal/future/test-pack/checks.json:751).

- **Settings selects lack accessible names (medium)**  
  Where: settings-general, 375, light and dark — `settings-general-375-light.png`, `settings-general-375-dark.png`; also settings-routing and settings-local at 375 and 1280.  
  The controls have visible adjacent labels, but screen readers may not associate those labels with the selects. The pack reports critical `select-name` violations on these pages.  
  Likely cause: the General page renders label text separately from each select without linking them ([app.js:1686](/run/media/keval/New%20Volume/YT%20KB/web/static/app.js:1686)); the pack confirms this at [checks.json:343](/run/media/keval/New%20Volume/YT%20KB/docs/internal/future/test-pack/checks.json:343) and [checks.json:419](/run/media/keval/New%20Volume/YT%20KB/docs/internal/future/test-pack/checks.json:419).

- **Video status badges have contrast failures (medium)**  
  Where: home and library, 375, light and dark — `home-375-light.png`, `home-375-dark.png`, `library-375-light.png`, `library-375-dark.png`.  
  The small Watch, Skim, and Skip badges use muted text on tinted backgrounds; the pack flags serious contrast violations for these badges.  
  Likely cause: `.vb-watch`, `.vb-skim`, and `.vb-skip` use theme color variables ([app.css:172](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:172)); example check at [checks.json:39](/run/media/keval/New%20Volume/YT%20KB/docs/internal/future/test-pack/checks.json:39).

- **Video drawer toolbar wraps awkwardly on desktop (low)**  
  Where: video-panel, 1280, light and dark — `video-panel-1280-light.png`, `video-panel-1280-dark.png`.  
  The video position wraps into several short lines, while toolbar actions wrap independently, making the top row crowded and uneven. The pack also reports mixed control heights.  
  Likely cause: `.drawer-top` is a flex row with tightly spaced children, and the position span has no width constraint at desktop sizes ([app.css:469](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:469)); markup is at [app.js:2065](/run/media/keval/New%20Volume/YT%20KB/web/static/app.js:2065).

## False alarms in checks.json

- **`cut_off_text` on `.tip-text`** — these spans are deliberately visually hidden while preserving tooltip text for assistive technology ([app.css:131](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:131)).
- **`cut_off_text` on `.row-meta` and `off_screen` on category chips** — the metadata is clipped and category chips ellipsize by design; screenshots show no page-level sideways scrolling ([app.css:183](/run/media/keval/New%20Volume/YT%20KB/web/static/app.css:183)).
- **`sideways_scroll` for the 768 px task-panel/selection-bar captures** — the reported off-screen paths and circles appear to belong to the floating chat control, not the page content; I did not see corresponding content clipping in the reviewed phone and desktop captures.

No files changed. I reviewed the required 375 px and 1280 px screenshots in both themes, plus the check-referenced screenshots.