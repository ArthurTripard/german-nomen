# Nomen — German noun trainer

A phone-first, offline PWA for drilling the 1,000 most common German nouns (A1–A2) in short sessions.
No build step and no dependencies: plain HTML, CSS and ES modules.

## Run locally

```powershell
python -m http.server 5173
```

Then open http://localhost:5173. The service worker needs `localhost` or HTTPS.

## Put it on your phone

The app must be served over **HTTPS** to install and work offline. Any static host works, for example:

- **GitHub Pages:** push this folder to a repo, then go to Settings → Pages and deploy from the branch root.
- **Netlify / Cloudflare Pages:** drag and drop the folder.

Open the URL on your phone, then:

- **Android Chrome:** ⋮ → *Add to Home screen*
- **iOS Safari:** Share → *Add to Home Screen*

Open the app once while online so everything gets cached. After that it works with no connection.

**Audio** uses the phone's built-in German voice through the Web Speech API. If no German voice is installed, the Settings screen says so:

- **Android:** Settings → Text-to-speech → Google → install German
- **iOS:** Settings → Accessibility → Spoken Content → Voices → German

## How it works

| Card | Shown | Graded |
|---|---|---|
| Intro | article + noun, plural, translation, sentence, audio | not graded |
| Gender | noun → tap der / die / das | auto-graded |
| Meaning | noun → pick 1 of 4 translations (distractors from the same topic and frequency band) | auto-graded |
| Recall | translation → think of the article + noun → reveal → "I was wrong" / "I knew it" | self-graded |

- **Unlocking recall cards:** a recall card is unlocked once that word's gender and meaning cards are both mature, meaning stability ≥ 21 days. At most 10 are unlocked per day.
- **Scheduler:** FSRS-5 with its default parameters ([js/fsrs.js](js/fsrs.js)). Each card type has its own schedule.
- **Auto-grading:**

  | Answer | Grade |
  |---|---|
  | Wrong | Again (the card comes back about 4 cards later in the same session) |
  | Correct and slow | Hard |
  | Correct | Good |
  | Correct and very fast, on a card already in review | Easy |

  The time limits are in `SPEED` in [js/app.js](js/app.js). If the app was backgrounded mid-card, a correct answer counts as Good.
- **Session order:** due reviews first, then new words up to the daily limit (10 by default, adjustable in Settings). A new day starts at 04:00.
- **Audio:** plays only after you answer, plus on the intro card. The example sentence is read too if you turn that on.
- **Look:** a dark gothic theme with Grimm in an arched window that follows the clock: a sun and drifting clouds from 07:00 to 19:00, a moon and stars the rest of the time (`SUN_UP` / `SUN_DOWN` in [js/app.js](js/app.js)). Grimm is a black cat mascot drawn as inline SVG ([js/cat.js](js/cat.js)). His moods (idle, happy, sad, asleep) are animated in [css/styles.css](css/styles.css) and stay still when the phone asks for reduced motion. The fonts (Grenze Gotisch, EB Garamond, Alegreya Sans) load from Google Fonts on the first online launch, then the service worker caches them for offline use.
- **Storage:** everything is saved in IndexedDB on the device, with no account. Settings → Export / Import makes a JSON backup.

## Data

[data/nouns.json](data/nouns.json) is generated from `tools/batches/*.json` by:

```powershell
node tools/build_data.mjs
```

That script also validates articles, topics and required fields.

Each entry looks like this:

```json
{"id":1,"a":"das","n":"Jahr","p":"Jahre","en":"year","fr":"l'année","t":"time",
 "s":"Das Jahr hat zwölf Monate.","se":"The year has twelve months.","sf":"L'année a douze mois."}
```

- `id` is the frequency rank.
- `p` is null when the noun has no plural in normal use.
- `t` is a topic tag, used to pick wrong options for meaning cards.

The list is curated for beginners: plural-only nouns (Leute, Eltern…) and nouns with ambiguous gender were left out. It is generated content, so if you spot a wrong entry, fix it in the batch file and re-run the build.

After changing app files, bump `CACHE` in [sw.js](sw.js) so installed copies pick up the update right away. Otherwise they update on the next launch.
