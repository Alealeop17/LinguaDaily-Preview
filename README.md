# Lingua Daily — Preview

Standalone learning preview for Spanish and English. Changes are developed on a separate branch and must be reviewed before the default branch or existing Netlify site is updated.

## Practice

- **Слова** — vocabulary and mnemonic cards. The decks with associations store position and review marks separately by language and lesson.
- **Пишу** — conjugation drills and sentence translation. Grammar mistakes return to their respective review queues. Spanish lesson 1 has two independent blocks of 100 sentences. Written progress uses the `lingua-daily-iphone-preview-v12` browser storage key.
- **Разговорный** — live voice tutoring through OpenAI Realtime and WebRTC. The preview has a ten-minute call limit, an explicit audio recovery button and automatic microphone cleanup when the page goes into the background. A brief network interruption pauses the microphone while the connection recovers. The call closes if the connection stays unavailable for eight seconds. Recent transcripts stay in page memory.

Manual word playback uses voices installed on the device. Voice selection is saved per language, with a shared playback speed. Realtime uses separate style, voice and speed settings. The preview access code stays in page memory, and voice corrections enter written review after the learner confirms them.

## Local verification

Requires Node.js 20 or newer.

```sh
npm test
npm start
```

Open `http://localhost:8787/` to inspect the writing interface. Live voice chat needs HTTPS and a configured OpenAI project, plus microphone permissions.

## Voice preview configuration

The server and client must run on the same HTTPS origin. Configure these **server-only** environment variables on Render or a similar host:

- `OPENAI_API_KEY` — server-only key; never put it in HTML or commit it.
- `PREVIEW_ACCESS_CODE` — separate preview access passphrase, entered in the UI and never stored in localStorage.
- `ALLOWED_ORIGIN` — public HTTPS origin of the preview, e.g. `https://lingua-daily-iphone-preview.onrender.com` (this URL is also the default).
- `OPENAI_REALTIME_MODEL` — optional model override (default `gpt-realtime-2.1`).

The browser POSTs to the same-origin `/api/realtime/token`, receives a short-lived client credential, then establishes WebRTC with OpenAI. The long-lived API key stays on the server. There is an explicit preview code, hourly server rate limit, and ten-minute client-side preview cap. API usage may incur separate costs. The page applies browser CSP, frame restrictions, and same-origin microphone policy.

The automated suite exercises the HTTP token endpoint with mocked OpenAI responses and the browser flows with simulated media and WebRTC. GitHub Actions runs the Node suite and the static build on Node.js 22 and 24, and runs a separate WebKit smoke test at four phone widths. The test substitutes speech voices and verifies the utterances sent to the browser. Native iPhone Safari playback and a live Realtime call are separate release checks.

## Netlify preparation

Run `npm run build:static` and use `dist` as the publish directory for a static preview. The build outputs the web page, Netlify headers and robots policy. The shipped headers disable microphone access and network connections in the static build. Static hosting supports words, conjugation and written practice. The conversation tab explains that voice tutoring needs a server and omits the access-code and microphone controls. Enabling voice tutoring on Netlify requires a separately configured same-origin token endpoint, matching security headers and a voice-enabled build. A full Netlify release with Realtime would require a server-side integration and a review of rate limiting across instances.

Confirm the production origin and the actual Netlify build settings before enabling a deployment. Browser progress belongs to its origin. Version 12 saves the exercise bank with each block. When a bank changes, progress, queued mistakes and the open draft follow uniquely matching, unchanged exercises. A changed or removed exercise requires fresh practice. Each block is restored independently.

On first use, the app imports a compatible v11 save against the current exercise bank and leaves the original browser entry intact. Because v11 stored numeric indexes without a bank version, import assumes the save was created against the current bank. Restoring a v11 save from an earlier bank accurately still requires identifying its source version.
