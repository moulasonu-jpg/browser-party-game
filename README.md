# Browser 3D Virtual Party

A deployable starter for a browser-based 3D hangout. The Vite frontend is designed for Vercel; the Colyseus + LiveKit token server runs separately on a Node host (Render, Railway, Fly.io, etc.).

## Included

- Colyseus `party_room`, capped at 6 clients, server-authoritative movement and zone state.
- Player fields: `sessionId`, `name`, `characterId`, `x`, `y`, `z`, `rotationY`, `animation`, `zone`.
- Client-side interpolation for remote avatars; disconnect cleanup and online count.
- Public text chat with server-side basic profanity filtering, local mute and block controls.
- One short DJ shoutout per connected player.
- Zone menu: Plaza, Campfire, Cinema, Food Court, DJ Stage.
- LiveKit token endpoint; mic permission is requested only after Enable Mic is clicked. Campfire-only voice membership.
- Server-stored DJ/cinema YouTube playback state and admin-only controls.
- Loading/reconnect UI and mobile performance mode.
- No hosted/downloaded media files; YouTube embeds only.

## Local development

Requirements: Node.js 20+ and npm.

1. Copy `server/.env.example` to `server/.env` and fill the LiveKit values.
2. Copy `client/.env.example` to `client/.env` and set the local Colyseus URL.
3. From this folder run:

   ```bash
   npm install
   npm run dev
   ```

4. Open the Vite URL shown in the terminal (normally `http://localhost:5173`).

Admin panel: open `?admin=YOUR_ADMIN_TOKEN`. Set the same `ADMIN_TOKEN` in the server environment. Do not expose the token in a public link or commit it.

## Deploy the Colyseus server

This repository's `server/` folder is a standalone Node service.

1. Create a new Node web service on Render/Railway/Fly.io from this repository.
2. Set **Root Directory** to `server` (or configure the platform to run from the repository root with `npm install` and `npm start --workspace server`).
3. Build command: `npm install && npm run build`
4. Start command: `npm start`
5. Add environment variables:
   - `PORT` (platform-provided; do not hardcode)
   - `CLIENT_ORIGIN` = your Vercel production URL, e.g. `https://your-party.vercel.app`
   - `LIVEKIT_URL` = your LiveKit WebSocket URL (`wss://...`)
   - `LIVEKIT_API_KEY`
   - `LIVEKIT_API_SECRET`
   - `ADMIN_TOKEN` = a long random secret
6. Deploy and copy the service's secure WebSocket URL. If the host gives `https://party-api.example.com`, use `wss://party-api.example.com`.
7. Confirm the server health endpoint: `https://YOUR_SERVER/health`.

## Deploy the frontend to Vercel

1. Import this repository into Vercel.
2. Set **Root Directory** to `client`.
3. Framework preset: **Vite**.
4. Build command: `npm run build`; output directory: `dist`.
5. Add environment variable `VITE_COLYSEUS_URL` = `wss://YOUR_SERVER` (include `wss://`, not `https://`).
6. Deploy. Add the resulting Vercel URL to the server's `CLIENT_ORIGIN`, then redeploy the server.
7. If you use a Vercel preview deployment, add its exact origin to `CLIENT_ORIGIN` or configure a safe preview-origin allowlist before testing.

## LiveKit setup

1. Create a LiveKit Cloud project (or run your own LiveKit server).
2. Copy its WebSocket URL, API key and API secret into the server environment variables above.
3. The browser never receives the API secret. The Colyseus server issues a short-lived room token only after the player explicitly clicks **Enable Mic** while in Campfire.
4. Room name is fixed to `campfire-main`.

## Admin video controls

The admin panel is shown only when the URL contains `?admin=...` matching `ADMIN_TOKEN` on the server. Set a unique token and keep it private. Admin actions are also checked by the server. Enter a YouTube video ID, then select Play / Pause. Playback is synchronized by server timestamp; clients joining later seek to the current position.

## Important production hardening

This is a functional starter, not a fully moderated public social platform. Before opening it publicly:
- Replace the sample profanity list with a maintained moderation service / locale-aware policy.
- Add persistent identity/authentication and rate limits (chat, shoutouts, movement, admin attempts).
- Add durable storage if playback state and moderation records must survive server restarts.
- Configure TLS/WSS and exact CORS origins on the chosen host.
- Set server resource limits and horizontal-scaling strategy. Colyseus room state is in-memory; one room is intended to run on one authoritative process.
- LiveKit credentials must be server-only. Never use `VITE_` for secrets.
- A client-side block hides messages from the blocked player on that device; it is not a server-wide ban.

## Environment variable reference

### `server/.env`
`PORT`, `CLIENT_ORIGIN`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `ADMIN_TOKEN`

### `client/.env`
`VITE_COLYSEUS_URL`
