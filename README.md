# Princess Detector

A small Expo app that detects the configured `princess` class and draws a box around each matching object. The JavaScript API forwards images to Ultralytics while keeping its API key off the client. Images are held in memory for inference only; this project does not store images or other user data. Results stay visible until you choose another image or press **Clear photo**.

## Setup

Use Node.js 22.13 or newer. Install the root app and configure both environment files:

```powershell
cd "C:\path\to\detection"
npm install
Copy-Item .env.example .env
npm --prefix backend install
Copy-Item backend\.env.example backend\.env
```

Set the model URL and API key in `backend\.env`. Then run the API from the project root in one terminal:

```powershell
cd "C:\path\to\detection"
npm run api
```

In another terminal, run the app:

```powershell
cd "C:\path\to\detection"
npm start
```

The detector API must be running for image detection. The app checks it when opened and has a **Retry** button if it is unavailable. Open the web app with `w` in the Expo terminal, or scan the QR code with Expo Go. For a physical phone, set `EXPO_PUBLIC_API_URL` in the root `.env` to your computer's LAN address, such as `http://192.168.1.25:8000`. For the Android emulator use `http://10.0.2.2:8000`.

The backend expects the full Ultralytics predict URL and a private API key in `backend/.env`. Set `TARGET_CLASS` to the exact class name produced by your model. Add the deployed website origin to `CLIENT_ORIGINS` when hosting the app.

## Install on a phone

This project includes a Progressive Web App (PWA). Deploy the Expo web build to an HTTPS website, open it in a supported mobile browser, and tap **Install app**. Android Chrome can show the native install prompt. On iPhone or iPad, open the site in Safari and use **Share → Add to Home Screen**; iOS does not allow websites to open that system action directly from a button.

Run `npm run web` for local browser development or `npx expo export --platform web` to create the deployable `dist` folder. A physical phone needs a publicly reachable HTTPS website and an API URL it can reach; localhost on the phone refers to the phone itself. The PWA service worker is network-only and does not cache photos, predictions, or API responses.

## API

- `GET /health` reports whether model credentials are configured.
- `POST /predict` accepts a multipart `file` and optional `confidence` (0.01–1.0). It returns normalized `[x1, y1, x2, y2]` boxes for the configured class.

The API buffers uploads in memory, enforces file type, size, and request-rate limits, and does not write image data to disk or a database. The image picker or operating system may use temporary cache, and Ultralytics' handling follows its own policy. Rate limits are not authentication; add access control before exposing the API publicly.
