# Man vs Myopia

A web app for measuring your own visual acuity at home, to track myopia over time.

![A test in progress: three Landolt C optotypes, the live LogMAR estimate, and the QUEST+ posterior with the fitted psychometric function](docs/test-in-progress.png)

## How it works

- **Adaptive testing.** [QUEST+](https://doi.org/10.1167/17.3.10) (Watson, 2017, *Journal of Vision* 17(3):10) picks each size to most reduce uncertainty in your LogMAR estimate, learning as it goes how sharply your reading falls off near your limit, and starting from what that eye's earlier tests showed. A test ends when the 95% interval is 0.05 LogMAR wide or after 30 letters per eye, and the interval is shown with the result. See `app/src/lib/UserLogMARGuessingEngine.ts`.
- **Spoken answers.** Optotypes are Landolt Cs. You say the compass direction of the opening ("north", "southeast"); Chrome speech recognition scores it.
- **Calibration.** You measure an on-screen reference to set px/cm, set a viewing distance, and can log room lux from a light meter.
- **Storage.** Per-eye results are saved to your account in Firestore.

![Results history with per-eye LogMAR, accuracy, duration, letters, and calibration](docs/results-history.png)

## Run locally

```
cd app
npm install
npx firebase-tools emulators:start   # Auth :9099, Firestore :8080; needs Java
npm run dev                          # in a second terminal
```

Or run the whole flow unattended, with a simulated user in a headless browser: `make e2e`.

Contributing, checks and the deploy path are in [`AGENTS.md`](AGENTS.md).

A personal tool built for one person's n=1 experiment. Not medical advice.
