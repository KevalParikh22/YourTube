# Manual tests (human checks)

These need your eyes, your YouTube account or your hardware. Start the dashboard with `.venv/bin/python dashboard.py`. For each test, note **what you saw** in the "Result" column, especially anything confusing, wrong or slow, then share it.

## How to take the rest: short sessions

Section 1 is done (2026-10-24: all working). Do the rest as sessions, one at a time, in this order. Each needs only the dashboard open. At the end of a session, paste your notes in the chat, even rough ones; fixes come in batches.

| Session | Covers | Time | Before you start |
|---|---|---|---|
| **S1 · Ratings you can trust** | §2 (2.1–2.4), §7.6, §7.7, and S1 below | ~30 min | Settings → About you: write your interests. Ratings changed on 2026-10-24 (score breakdown, minutes), so re-rate 10–20 videos first: Library → Rate |
| **S2 · Libraries and the task queue** | §7.1–7.5, §2.5–2.6 | ~20 min | Nothing |
| **S3 · Ask your library** | §6 | ~20 min | Ollama running (Settings → Local AI shows it) |
| **S4 · Local media** | §3 | ~30 min + waiting | Pick 3–5 videos without captions and 3–5 with slides; keep the laptop on power |
| **S5 · Cloud AI** | §5 | ~20 min | An API key (Claude or Gemini). Optional; skip if you only use local AI |
| **S6 · Setup and decisions** | §4 | ~15 min | Nothing |
| **S7 · Summaries and knowledge (Phase 3)** | S7 below | ~40 min + waiting | Ollama running; pick 4–5 videos of one category you know well |
| **S8 · Navigation, Settings and shortcuts** | S8 below | ~15 min | Nothing |
| **S9 · Failures, logs and always-on** | S9 below | ~15 min | Nothing |
| **S10 · Speak your interests** | S10 below | ~10 min | A microphone; local AI set up |
| **S11 · Home, Library ratings, Split** | S11 below | ~20 min | Local AI set up; a few rated videos |
| **S12 · Run anywhere** (one session per computer you have) | S12 below | ~20 min each | The computer to test; for S12.6–S12.8 Docker installed |
| **S25 · Night queue, Ask, rate limits, channel suggestions, paths** | S25 below | ~45 min + waiting for a night window | A cloud AI key (Gemini free tier for S25.7); a playlist of 3–10 videos; one channel with 3+ videos you watched |
| **S26 · Learning goals** | S26 below | ~15 min | A library with a few categories and some watched videos |
| **S27 · Sample library and first steps** | S27 below | ~20 min | Nothing; S27.5 needs an AI |
| **S28 · What can I do now?** | S28 below | ~10 min | Ideally a second computer without local AI |
| **S29 · Channel IDs, library delete** | S29 below | ~10 min | A synced playlist; a followed channel you can find a video of |
| **S30 · Daily review** | S30 below | ~5 min a day over 3 days | A few watched videos with summaries |
| **S31 · Watched on YouTube** | S31 below | ~10 min | A browser signed in to YouTube with watch history on; a few library videos you watched on YouTube |
| **S32 · Phone as a remote** | S32 below | ~20 min | Tailscale on this computer and a phone; HTTPS certificates on in the Tailscale admin console |
| **S33 · Weekly digest** | S33 below | ~5 min | A library used for a week (some videos added and watched) |
| **S34 · Learning from your choices** | S34 below | ~2 min, after a few days of use | Nothing |

### S28 · What can I do now? (2026-12-12)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S28.1 | True to this computer | Help → What can I do now? | Every line under Works now really works here; nothing that works is listed as needing a step | |
| S28.2 | Steps lead somewhere | Follow each link under Needs one step | Each opens the page where that step is done | |
| S28.3 | Check again | Do one step (e.g. choose an AI, or `ollama pull` an image model and set it for slides), then Check again | The item moves to Works now | |
| S28.4 | Another computer | Open the card on a laptop without Ollama or Whisper | Meaning search, transcription, slides and voice say what to install; nothing hangs | |

### S29 · Channel IDs and deleting a library (2026-12-19)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S29.1 | IDs arrive | Sync a playlist, then open a video of a channel you follow | The panel says "Following" (now matched by the channel's ID, not its name) | |
| S29.2 | Older videos | Fetch details for a video saved before this change, of a followed channel | Still "Following"; Followed channels → suggestions never list a channel you follow | |
| S29.3 | Delete a library | Make a library, follow a channel into it, add a goal and a learning path, then delete the library | Deleted; the channel is still followed (now in the first library); no goal or path from it is left | |

### S30 · Daily review (2026-12-19)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S30.1 | Good questions | Home → Daily review, answer today's 3 | Questions make sense on their own; answers are right; "Watch the answer from" opens the moment that explains it | |
| S30.2 | Spacing | Answer one "Not yet" today, then open Home tomorrow and in 3 days | The "Not yet" question is back tomorrow; one you knew is back after 3 days, not before | |
| S30.3 | Done for today | After 3 answers, reload Home | "Done for today"; no fourth question | |

### S31 · Watched on YouTube (2026-12-19)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S31.1 | Reads the history | Watch (open) 2 library videos on youtube.com, then Playlists → Check my YouTube history | The log says how many were read and found; Home shows both under Watched on YouTube? | |
| S31.2 | Read-only | Check YouTube afterwards | History, playlists and Watch Later unchanged | |
| S31.3 | Confirm and say no | Watched on one, Not watched on the other, then check the history again | The first is completed; the second is not suggested again | |
| S31.4 | Signed out / history paused | Try with a browser not signed in, and with YouTube history paused | A clear "Error:" line; nothing found, nothing breaks | |

### S32 · Phone as a remote (2026-12-19)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S32.1 | Refused until on | `tailscale serve --bg 8765`, open the `https://…ts.net` address on the phone with phone access off | "Forbidden host" | |
| S32.2 | Turn on, sign in | Settings → General → Open from my phone: name found by itself? Turn on, open the copied link once on the phone | The dashboard opens on the phone; a reload still works (cookie kept) | |
| S32.3 | Install as app | Android: Install app / iPhone: Add to Home Screen | YourTube icon on the home screen; opens full screen | |
| S32.4 | Use it | On the phone: Home, rate a video, Ask a question, stop a task | All work; the computer does the work | |
| S32.5 | Without the link | Open the ts.net address on another device in your tailnet without the link | "Open your dashboard link" page only | |
| S32.6 | Turn off | Turn off on the computer, reload on the phone | Refused straight away; the phone can't turn it back on | |

### S33 · Weekly digest (2026-12-19)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S33.1 | Right numbers | Home → This week after a normal week | New, finished and skipped match what you did; the finish date matches the one at the top of Home | |
| S33.2 | Markdown note | Download as Markdown, open it in your notes app | Readable; links open the videos; top picks and one review question are there | |
| S33.3 | Libraries | Switch library, and choose All | Each shows its own week; All leaves out the sample | |

### S34 · Learning from your choices (2026-12-19)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S34.1 | Counts grow | Use YourTube as usual for a few days, then Settings → Scoring → Learning from your choices | Decisions and opened videos go up; the bar fills slowly | |
| S34.2 | Nothing leaves | Settings → Storage (developer mode): the `video_events` table | Rows only for your real videos, none for sample ones | |

### S27 · Sample library and first steps (2026-12-12)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S27.1 | First run | Start a dashboard on an empty data folder (`YTKB_DATA_DIR=/tmp/yt-empty .venv/bin/python dashboard.py --port 8790`) | Home says Welcome to YourTube with 3 steps and Try the sample library; nothing else | |
| S27.2 | Load | Try the sample library | Within a few seconds: Sample library selected at the top, a banner saying the videos are made up, Home with times, Top picks and Today's session | |
| S27.3 | Look around | Open a few videos; Library sorted by AI score; search "starter"; Ask → the two earlier questions | Ratings with Why this score, summaries marked "written by hand", no player (a note instead), search hits with moments, answers whose citations open the right video; nothing tries to open YouTube | |
| S27.4 | Wording | Read the sample texts as a friend would | Clear that these are examples; nothing reads as a claim about a real channel or person; English reads naturally | |
| S27.5 | With an AI | Choose an AI, then Rate the unrated sample video ("Running shoes") and ask a new question | A real rating appears next to the hand-written ones; the answer cites sample videos | |
| S27.6 | Stays apart | With the sample open, add a real playlist | It goes into your own library, not the sample | |
| S27.7 | Remove | Remove the sample (banner or Playlists) | It asks first; afterwards the library menu, the sample answers and its goals are gone; your own videos are untouched | |
| S27.8 | Get started | In your own library before rating anything | Get started shows which of the 3 steps are done; Hide keeps it hidden after a reload | |
| S27.9 | Phone | Repeat S27.2 at phone width | Banner, steps and buttons fit without sideways scrolling | |

### S26 · Learning goals (2026-12-12)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S26.1 | Add a goal | Home → Goals → Add a goal → a name, a due date 2 weeks away, tick 1–2 categories → Add goal | The goal shows "N of M videos watched", time left at your speed, a status (On track / Behind) and a Next video from those categories | |
| S26.2 | Pace | Change Minutes a day and Days a week at the top of Home | The goal's status and finish date change at once; when Behind, the minutes it suggests do make the date if you set them | |
| S26.3 | Progress | Mark the Next video watched (its status button) | The count, time left and bar move; Next moves to the following video | |
| S26.4 | From the Library | Library → select 3 videos → Make a goal → name it → Add goal | Home opens with the form; the goal covers exactly those 3 videos | |
| S26.5 | Categories follow | Rename a linked category on the Categories page; then delete another linked one | The goal keeps covering the renamed category; the deleted one is gone from it (no error) | |
| S26.6 | Reached, past due | Edit a goal to a past due date; then Mark reached; then Reopen | Past the due date is shown; reached goals move to "N reached goals" with the date; Reopen brings it back | |
| S26.7 | Unsaved form | Start typing a new goal while a task finishes in the background | What you typed stays | |
| S26.8 | Phone | Open Home at phone width | Goal rows and the form fit without sideways scrolling | |

### S25 · Night queue, Ask, rate limits, channel suggestions, paths (2026-12-11)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S25.1 | Night tasks survive a restart | Settings → AI by task → Night queue: on, Longer than 10 min, Start at 5 min from now, End at 20 min from now → Summarise one video over 10 min → restart the dashboard (`bash scripts/service.sh restart`, or stop and start it) | The task list still shows it as Later with the same start time; the start line says "1 task waiting for the night queued again"; it starts on its own at the start time | |
| S25.2 | Night end | Same set-up with several long videos and an End at only a few minutes after Start at | At the end time the task stops, its log says "The night window has ended…", the finished summaries stay, and the rest shows as Later for the next night | |
| S25.3 | Missed while off | Queue a night task, stop the dashboard, start it again after the night window has ended | The task waits for the next night instead of running in the daytime | |
| S25.4 | Run now | Queue a night task → Run now in the task list during the day | It runs to the end even past the End at time | |
| S25.5 | Ask finds new text | Local meaning index (Settings → AI by task → Media). Add a note with an unusual word to a video, then Ask about that word at once (no Update index click) | The answer cites that video; Ask takes only a few seconds longer | |
| S25.6 | Ask with a cloud index | Cloud meaning index with "Update the meaning index automatically" off; add a note and Ask about it | No index update runs before Ask (it costs money); Ask shows "N pieces not in the meaning index yet · Update index" | |
| S25.7 | Rate limits shown | Gemini free key: Rate 20–30 videos in one batch → Settings → Cloud AI → Usage | "Rate limits" lists "Gemini · <model>: one request every N s"; after a dashboard restart it says no AI has asked to slow down | |
| S25.8 | Usage matches the console | After S25.7, compare today's Usage cost with the provider's console (Gemini, OpenAI or Claude) | Within a few percent; with Claude, note whether the console shows cache reads (our rating instructions may be too short for Claude to cache) | |
| S25.9 | New categories in your language | Settings → About you → Response language: another language (e.g. German) → Categories → Sort unsorted with AI on a library where 3+ videos fit no category | Proposed new category names and descriptions are in that language; existing and protected names are unchanged; keywords stay in the titles' language | |
| S25.10 | Channel suggestions | Mark 3+ videos of one channel watched → Playlists → Followed channels | "Suggested from what you watch" lists it with "N watched of M"; Follow adds it to the followed list (a task runs) and it leaves the suggestions | |
| S25.11 | Not interested | Not interested on another suggestion → reload, then restart the dashboard | It stays hidden | |
| S25.12 | Path from a playlist | Playlists → Learning path on a playlist of 3–10 videos (some without a course; real AI) | The path opens named after the playlist, in its order; videos without a course get one in one task | |
| S25.13 | Reorder and export | On that path: Reorder videos → move one up → Done reordering → Export Markdown | Weeks and the finish date change at once; the .md file has the same order and weeks as the page | |

### S1 extra checks (new ratings, 2026-10-24)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S1.1 | Why this score | Open a rated video → "Why this score" | Four factors with reasons you agree with; the formula line adds up to the score | |
| S1.2 | Minutes | Read the Minutes of 3 videos you have watched | You could decide watch / skip from them alone; timestamps jump to the right part | |
| S1.3 | Off-interest video | Find a good video outside your interests | It still scores well (interest only subtracts up to 2) | |
| S1.4 | Your formula | Settings → Scoring: change the interest penalty, save, re-rate one video | The new number follows the formula; Reset to default works | |
| S1.5 | Stop | Start Sort unsorted with AI, then Stop during batch 2 | It says Stopping…, ends before the next batch, and keeps the suggestions made so far | |
| S1.6 | Look and feel | Browse every page in light and dark | Clean fonts, styled dropdowns, tooltips (ⓘ) instead of paragraphs, readable categories; note anything still rough | |

### S7 checks (summaries and knowledge pages, 2026-10-28)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S7.1 | Summarise | Open a video you have watched → Summarise (1–2 min) | TL;DR, minutes, claims and quotes, questions, takeaways; accurate to what was said; timestamps land right | |
| S7.2 | Better than YouTube | Compare with YouTube's own summary of the same video | Ours is more useful for deciding and for revising; note what is missing | |
| S7.3 | Check yourself | Answer the questions before opening the answers | Questions test the important ideas; answers and times are right | |
| S7.4 | Related moments | Look at "Also in" chips under the minutes | They point to genuinely related parts of your other videos | |
| S7.5 | Learn more | Read the related videos and YouTube searches | Sensible prerequisites / deeper / other views; the searches fill real gaps | |
| S7.6 | Knowledge page | Summarise 4–5 videos of one category → Knowledge → Build → Open | A page you could study from; every point's chips open the right moment; Export note works in Obsidian | |
| S7.7 | Stale page | Summarise one more video of that category | The page shows Update; Update includes it | |
| S7.8 | Description | Open a video; then Settings → General → Show descriptions | Collapsed by default; open when the setting is on | |

### S8 checks (navigation, Settings and shortcuts, 2026-10-28)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S8.1 | Top bar | Visit each page from the top bar; then Search, Settings and Help icons | Six pages in the bar; the active one is marked; icons are easy to hit; nothing scrolls sideways on a phone-width window | |
| S8.2 | Ask pop-up | From Library, click the chat button → ask a question → a follow-up → click a cited moment → Open full page | Answer with chips; the moment plays; the full page continues the same conversation | |
| S8.3 | Ask about a video | Open a video → Ask about this video | The panel opens limited to that video; ✕ removes the limit | |
| S8.4 | Settings menu | Go through all seven sections in Settings | Each is clear on its own; Cloud AI and Local AI are separate, and AI by task can still mix them | |
| S8.5 | About you | Type 2 words in Interests → Save; then pick a language → Save | An error under the field and nothing saved; the language saves and new summaries use it | |
| S8.6 | Add category | Categories → Add category → name + keywords → Save; then Propose with AI | Inline row, no pop-up; the new category is protected, editable, and never offered for removal | |
| S8.7 | Keyboard only | Press `?`, then try every shortcut; Tab from the top of the page | All work, none fire while typing; "Skip to content" appears first; focus is always visible | |
| S8.8 | Old links | Open `#/ai` and `#/setup` | They land on Settings → Cloud AI and Help | |

### S9 checks (failures, logs and always-on, 2026-10-29)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S9.1 | Failed sync | Playlists → add a made-up link such as `https://www.youtube.com/playlist?list=PLzzzzzzzzzzzzzzzz` | A card with the cause, a fix, Try again, Dismiss, See details | |
| S9.2 | It sticks, then goes | Refresh the page; then Dismiss; refresh again | Still there after the first refresh; gone after Dismiss | |
| S9.3 | Retry works | Add a real playlist after a failed one, without restarting | It syncs (before the fix, everything failed until a restart) | |
| S9.4 | Remembered access | Sync your private playlist or Watch Later from its row | It uses the login it was added with; the row says "with your Chrome login" | |
| S9.5 | Logs | Help → Logs → Show recent problems; Download log | The failure is listed with cause and fix; no API key or `?t=` token in the file | |
| S9.6 | Always on | `bash scripts/service.sh install`; log out and in (or reboot) | The dashboard opens at http://127.0.0.1:8765 without starting anything | |
| S9.7 | Recovers | Imitate a crash: `pkill -9 -f dashboard.py`, wait 20 s | It is back (a normal stop with `systemctl --user stop yourtube` stays stopped) | |

### S10 checks (speak your interests, 2026-10-29)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S10.1 | Record | Settings → About you → 🎙 Record → talk 30–60 s about what you want to learn and skip → Stop | The browser asks for the mic once; the timer runs; the mic light goes off after Stop; your words appear in the box within ~15 s | |
| S10.2 | Your accent and terms | Say tool names and mixed Hindi/Gujarati/English if you use them | Text is close enough to fix by hand; note words it gets wrong | |
| S10.3 | Draft | Write my interests with AI | Four lines (Learn, Level, Skip, Goal); nothing invented; your existing interests that still apply are kept | |
| S10.4 | Use, not saved | Use this → leave the page without Save → come back | Interests are unchanged until you press Save | |
| S10.5 | Better ratings | Save the new interests, re-rate 5 videos (Library → Rate) | Scores and reasons match what you said better than before | |

### S11 checks (Home, Library ratings, Knowledge guide, Split, 2026-10-30)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S11.1 | Home | Open the dashboard; change minutes a day, days a week and speed | Lands on Home; the finish date changes; today's session, continue watching, top picks and "needs you" make sense | |
| S11.2 | Needs you | Click each link under Needs you | Each opens the right filtered view (suggestions, rating, playlists, knowledge, categories) | |
| S11.3 | Library ratings | Library → sort AI score → Watch / Skim / Skip chips → Skip the AI skips → Undo | Best first; chips filter with right counts; skip then undo restores the statuses | |
| S11.4 | Menu and old links | Use the five menu items; open `#/plan` and `#/triage`; press `G H`, `G ?` | Home and Library open; the shortcuts work | |
| S11.5 | Knowledge guide | Knowledge → Summarise 5 on a category you study → Build when it shows | The guide explains the steps; Build appears after 3 summaries | |
| S11.6 | Split | (Replaced by S15.3.) | | |
| S11.7 | Dropdowns | Look at every page in light and dark, desktop and phone | Same size dropdowns and fields, none inside headings, nothing misaligned | |

### S17 checks (storage, API reference, phone, task log, 2026-11-01)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S17.1 | Log with two tasks | Start a details fetch (or a sync), scroll its log up, then start something else (Settings → Local AI → Update index) | The first log stays visible and where you left it, also when the second task ends; Stop stops the task on this page | |
| S17.2 | Check for new videos | Playlists | Synced playlists say Check for new videos; Last synced shows "2 h ago" with the full date on hover | |
| S17.3 | Back up and restore | Settings → Storage → Back up now; change a note; Restore that backup | The note is back as before; a new "before restore" backup is listed; API keys still work | |
| S17.4 | Clear and exports | Export a CSV from the Library; Storage → download it again, delete it; Clear the media cache | Each works; confirms say what is lost | |
| S17.5 | API reference | Settings → General → Open the API reference; Try it out on GET /api/state | Answers with your library; the page works with the network cable out | |
| S17.6 | Phone | Open the dashboard at phone width (browser dev tools, 375 px) on every page, light and dark | No sideways scrolling; tables become cards; the video panel fills the screen; buttons easy to tap | |
| S17.7 | Phone options | Read docs/future/mobile-options.md and docs/future/mobile-remote-access.md | Decide: phone as a remote (Tailscale), an app on the phone, or nothing yet | |

### S16 checks (new look, Tools, things that reset, 2026-10-31)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S16.1 | New look | Every page, light and dark (moon/sun button at the top), desktop and phone | Bookmark logo and tab icon, serif page titles, ink-blue buttons; text easy to read; nothing cut off; on a phone the menu is its own row | |
| S16.2 | Tools, public and private | Tools → a public playlist, one of your private ones (with **Use my YouTube sign-in**), one video link, one made-up link → Calculate | Times at each speed; the private one only with sign-in; a clear error for the made-up link; nothing added to the library | |
| S16.3 | Range, compare, export | Set From/To; paste two playlists that share videos; Export CSV and Export only here; Add to library | Times change as you type; shared and only-here counts are right; the CSV opens in a spreadsheet; Add to library syncs it | |
| S16.4 | Note while a task runs | Start a sync or details fetch; open a video and type a note until the task finishes | The note stays in the box (and is saved), the cursor stays where you were | |
| S16.5 | Category edits while a task runs | Start a task; on Categories change keywords without saving until it finishes | Your edits stay, with a message that the page updated in the background | |
| S16.6 | Task log | During a long task, scroll the log up | It stays where you are; **Jump to latest** brings you back and it follows again | |

### S15 checks (simpler Categories page, 2026-10-31)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S15.1 | Fewer buttons | Open Categories | The top row has only Save and re-sort, Add category, Sort N unsorted videos with AI, and a Review link when suggestions wait | |
| S15.2 | Leftover proposal | Sort unsorted videos with AI when several fit no category | Suggestions for the ones that fit, and a box "New categories for N videos that fit none" to accept or dismiss | |
| S15.3 | Split into topics | On a category named like "A & B": Split into topics → confirm | A and B appear (existing ones reused); its videos get suggestions to review | |
| S15.4 | Empty library | Create a new library, add a playlist, open Categories | "Create categories from my interests"; it asks for About you first if that is empty | |

### S14 checks (local and cloud side by side, cloud media, 2026-10-31)

Needs at least one cloud key (Groq is cheapest for transcription). Note the costs your providers show afterwards.

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S14.1 | Lanes | Start a local transcription, then a rating with a cloud AI, then a sync | All three run at once (task panel: YouTube, This computer, Cloud), each with its own log; Stop on one leaves the others running | |
| S14.2 | Cloud transcription | Settings → AI by task → Media → Transcription: Groq → transcribe 2 videos without captions | The cost is shown first; the transcript reads well and times line up when you click a line; the video panel names `groq:whisper-large-v3-turbo` | |
| S14.3 | Gemini / OpenAI transcription | Repeat S14.2 with Gemini, then OpenAI | Both work; Gemini's times are close but may drift a little | |
| S14.4 | Cloud slides | Media → Slide reading: Claude or Gemini → Read slides for 1 video | Cost shown first; slides and on-screen text appear like the local ones | |
| S14.5 | Helper AI | Ratings on the local model + Helper: a cloud AI → Rate 20 videos | Finishes faster than local alone; the log ends "N by …, M by …" | |
| S14.6 | Cloud index | Media → Meaning search index: Gemini → Save → confirm | The index rebuilds; Ask and By meaning search still find the right moments; switching back to This computer is instant | |
| S14.7 | Local only | Settings → Local AI → Local only on, then try S14.2 | Everything runs on this computer; no cloud call is made | |

### S13 checks (remove a playlist from YourTube, 2026-10-31)

Try it on a small playlist you can sync again, or on a copy of the library.

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S13.1 | Counts | Add a note to one video of a small playlist → Playlists → **Remove** on it → read the dialog → Cancel | The dialog counts videos removed, kept for notes and shared with other playlists; Cancel changes nothing | |
| S13.2 | Remove | Remove again → OK | A notes .zip downloads; the playlist disappears; Library shows the noted video without a playlist, notes intact; other videos of that playlist are gone; nothing changed on YouTube | |
| S13.3 | Old answers | Open an old Ask answer that cited a removed video and click the citation | A message says the video was removed instead of an empty panel | |
| S13.4 | Add it back | Sync the same playlist again | Its videos come back (details, ratings and summaries are made again when you ask) | |

### S12 checks (run anywhere: restart, graphics cards, Docker, 2026-10-30)

Do the rows that match the computer in front of you, and note which computer (OS, graphics card) in the Result column.

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| S12.1 | Restart (Linux, macOS) | `bash scripts/service.sh install`, then `bash scripts/service.sh restart`, then `status` | Restarts without errors; the dashboard opens again with `open`. Before `install`, `restart` says the service isn't installed | |
| S12.2 | Restart (Windows) | `scripts\service.ps1 -Install`, then `-Restart`, then `-Status` | "YourTube dashboard restarted."; the dashboard opens with `-Open` | |
| S12.3 | Update | In a git checkout with the service installed: `bash scripts/service.sh update` | Pulls, refreshes dependencies, restarts; your library is unchanged | |
| S12.4 | Graphics card shown | Settings → Local AI → *Local AI on this computer* | The GPU line names your card (NVIDIA / Radeon / Apple M-chip / Intel) and the recommended model fits it. Intel and small laptop graphics say models run on the CPU | |
| S12.5 | Transcription on the GPU | `bash scripts/setup.sh --local-ai` (NVIDIA: CUDA libraries installed; Mac: mlx-whisper; AMD: follow "Graphics cards" in the guide), then transcribe one video without captions | The task's first line says "on the GPU" (on Intel and older laptops: "on the CPU"); the transcript looks right | |
| S12.6 | Docker start | `mkdir data && docker compose up -d --build`, then `docker compose exec yourtube python dashboard.py --print-url` and open the link | The dashboard opens; `data/` holds `yt_kb.db`, `settings.json` and `logs/` | |
| S12.7 | Docker playlists and AI | Add a public playlist; then a private one with `data/cookies.txt` (path `/data/cookies.txt`); rate a video with Ollama running on the host | Both sync; the rating uses the host's Ollama without typing an address (Linux: Ollama set to listen on Docker's bridge address, see Troubleshooting) | |
| S12.8 | Docker stays private | From another device on your network, open `http://<this computer's IP>:8765` | It doesn't connect | |

## 1. Library at real size ✓ done 2026-10-24

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| 1.1 | Big playlist sync | Playlists → paste a 250+ video playlist (or `WL`) → Detect my browser login → Sync | All videos arrive with durations; it finishes in about a minute or two | |
| 1.2 | Several playlists | Sync 2–3 different playlists, including one that shares videos with another | Shared videos appear once; the Playlists table shows each source | |
| 1.3 | Fetch details at scale | Playlists → Fetch details (200 per run) | Steady progress, about 5 s per video; if YouTube shows a bot check, it stops cleanly and a later run continues | |
| 1.4 | Search at scale | Search a few topics you know are in the videos | Relevant videos and the right moments; clicking a match jumps there | |

## 2. AI quality (local model)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| 2.1 | Interests | Settings → About you → write what you want to learn and what you don't → Save | Saved | |
| 2.2 | Ratings spread | Library → Rate (on a mixed playlist, after Fetch details) | A mix of Watch / Skim / Skip, not everything 8–9 | |
| 2.3 | Skip verdicts | Read 5–10 Skip reasons, and open a couple of the videos | You agree they're skippable; note any you disagree with | |
| 2.4 | Skim ranges | Click a Skim range on a few videos | It lands on the part the reason describes | |
| 2.5 | Categories | Categories → Sort N unsorted videos with AI → review suggestions (and any new categories it proposes) | Sensible categories; suggestions mostly right; note the wrong ones | |
| 2.6 | Pending suggestion | Library → AI suggestions → Graph RAG → Accept or Dismiss | Your call | |

## 3. Local media (Phase 2.5)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| 3.1 | Local transcription | Playlists → Local transcription → Transcribe (for videos without captions or with wrong-script captions) | English (or the right language) transcripts; about 2.5 min per hour of audio on the GPU | |
| 3.2 | Wrong-script (decided 2026-10-25: local automatically) | For transcribed videos that also have captions, compare both in the panel (switch) | Decide: should the local transcript be used **automatically** for wrong-script captions? | |
| 3.3 | Slides | Mark 3–5 slide-heavy videos (or accept the suggestions) → Read slides | The strip shows real slides and code, not talking heads; the on-screen text is mostly correct | |
| 3.4 | Laptop heat | During longer runs, watch temperature and noise | Pauses kick in when hot; the laptop stays usable | |

## 4. Setup and housekeeping

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| 4.1 | Setup guide | Read the Help page (? icon) as if you were a new user | Clear; note anything missing or confusing | |
| 4.2 | Windows script | On a Windows PC (if available): `scripts\setup.ps1 -LocalAI` | It sets up the app; report any error | |
| 4.3 | Test data (done 2026-10-25: removed) | Decide: remove the "Test Engineering Playlist" (`v1`–`v5`)? | Your call (removing it needs a one-off cleanup that you approve) | |
| 4.4 | Write-back | Decide: create real `[YourTube]` playlists on your YouTube account, or keep queue links? | Your call | |
| 4.5 | Notes export | Library → Export → Notes; open the zip in Obsidian or any Markdown app | Readable notes; timestamp links open the right moment | |

## 5. Cloud AI with your own keys

Local models are tested; these check the cloud providers. Use cheap models first (Claude Haiku, Gemini Flash-Lite). The automated part runs only when you give it keys, and never saves them:

```bash
YTKB_LIVE=1 ANTHROPIC_API_KEY=... GEMINI_API_KEY=... .venv/bin/python -m unittest tests.test_live -v
```

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| 5.1 | Automated live check | Run the command above with the keys you have (optionally `OPENAI_API_KEY` + `YTKB_LIVE_OPENAI_MODEL` for an OpenRouter model) | 4 tests pass per provider: connection, categories, a rating, an answer with a correct citation | |
| 5.2 | Add a key | AI → Your AIs → Claude (or Gemini) → paste key → Save and test | "Works"; after a reload the page says *A key is saved* and never shows the key | |
| 5.3 | Key from environment | Remove the saved key (Clear), start the dashboard with `ANTHROPIC_API_KEY=... .venv/bin/python dashboard.py` | The page says it uses the key from your environment | |
| 5.4 | Wrong key | Save an invalid key → Save and test | A clear error, nothing crashes | |
| 5.5 | Mixed routing | Which AI does what: Categories = local, Ratings = cloud, Questions = same as ratings | Each job uses the AI shown; Ask's hint names the cloud AI | |
| 5.6 | Cost estimate | Library → Rate a few videos with the cloud AI | The estimate appears before it starts and is in line with what the provider's billing page shows afterwards | |
| 5.7 | Cloud quality | Rate the same 5 videos with local and cloud; ask the same 3 questions with both | Note which is better: score spread, Skip reasons, answer accuracy and citations | |
| 5.8 | Cloud categories | Categories → Propose with AI and Sort unsorted with the cloud AI | Sensible results; compare with local | |
| 5.9 | Local only | AI → tick Local only | Cloud AIs show as blocked; rating or asking with a cloud AI gives a clear message; nothing is sent | |

## 7. Libraries, queue and settings (feedback round, 2026-10-23) · session S2

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| 7.1 | Create a library | Playlists → Libraries → type "Health" → Create; move one or two playlists to it with the Library column | The header switcher shows Health; Home, Library, Search and Ask show only its videos | |
| 7.2 | Its own categories | In Health: set Health interests in Settings → About you, then Categories → Create categories from my interests → Apply | Health categories don't appear in My library; ratings in Health judge against Health interests | |
| 7.3 | Queue | Start a transcription, then click Rate | Rate says "queued"; the header shows the running task and "+1 waiting"; Rate runs after | |
| 7.4 | Finished state | Let a sync finish | The header turns green "Finished: …" and the page shows a Finished banner; a failure shows red with the error | |
| 7.5 | Single video | Playlists → paste one video link → Sync | It appears in *Added one by one*, with details fetched | |
| 7.6 | Search two words | Search "saying no" (and a phrase of your own) | Videos with the exact phrase first, then "With the words apart" | |
| 7.7 | Skim | Rate a few long videos; click ▶ Skim | It starts at a useful part, not the intro | |

## 6. Ask your library (Phase 2)

| # | Test | Steps | Expect | Result |
|---|---|---|---|---|
| 6.1 | Questions | Ask → 5 questions on topics you know are in your videos (one in Hindi or another language) | Correct short answers, or "not covered" when they aren't | |
| 6.2 | Citations | Click the numbers in a few answers | Each opens the video at the moment that supports the sentence | |
| 6.3 | Follow-ups | Ask a follow-up like "and where does he show the code?" | "Searched for" makes sense; the answer continues the topic | |
| 6.4 | One video | Open a video → Ask about this video | Answers come only from that video | |
| 6.5 | Search by meaning | Search → tick By meaning → search an idea in other words | The right videos near the top, even without the same words | |
| 6.6 | Index status | AI → Local AI → Meaning-based search | Shows all pieces indexed; Update index and Rebuild work and show progress | |
| 6.7 | History | Reopen, filter, export and delete earlier questions | Works; the exported note's links open the right moments | |
