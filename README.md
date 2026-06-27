# Snap2Plan

Snap2Plan turns screenshots into structured action cards: appointments, events, returns, travel details, shopping pickups, reminders, places, and checklist items.

## What is included

- Mobile-first screenshot capture flow
- Browser OCR with local Tesseract worker files
- Editable extracted text before analysis
- Editable result fields before saving
- Category-based saved cards
- Timeline view
- Google Calendar handoff
- PWA manifest and service worker
- Vercel deployment config
- Capacitor config for future App Store and Google Play builds

## Local preview

Open `index.html` directly, or run a local server from this folder.

```bash
npx serve .
```

## Build for Vercel and native wrappers

```bash
npm run build
```

The build output is written to `www/`. Vercel is configured to deploy `www/`.

## Native app path

This project is prepared for Capacitor. After installing dependencies, use:

```bash
npm run build
npx cap sync
```

Android can be opened with Android Studio after `npx cap add android`. iOS requires macOS/Xcode, so that final App Store build cannot be completed on this Windows machine.

## Privacy direction

The current MVP keeps saved items in local browser storage. OCR runs in the browser. A production release should add a clear privacy policy, data deletion controls, and an explicit notice before any cloud OCR or AI parsing provider is used.
