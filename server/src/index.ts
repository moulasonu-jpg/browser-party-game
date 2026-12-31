import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server, Room } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { AccessToken } from 'livekit-server-sdk';
import { MapSchema, Schema, type } from '@colyseus/schema';

const PORT = Number(process.env.PORT || 2567);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const LIVEKIT_URL = process.env.LIVEKIT_URL || '';
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || '';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || '';

const zones = ['Plaza', 'Campfire', 'Cinema', 'Food Court', 'DJ Stage'] as const;
type Zone = typeof zones[number];

class Player extends Schema {
  @type('string') sessionId = '';
  @type('string') name = 'Guest';
  @type('string') characterId = 'avatar-01';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  @type('number') rotationY = 0;
  @type('string') animation = 'idle';
  @type('string') zone = 'Plaza';
}
class VideoState extends Schema {
  @type('string') videoId = 'jfKfPfyJRdk';
  @type('number') startedAt = 0;
  @type('boolean') isPlaying = false;
  @type('number') seekSeconds = 0;
  @type('number') serverNow = Date.now();
}
class PartyState extends Schema {
  @type({ map: Player }) players = new MapSchema<Player>();
  @type('number') onlineCount = 0;
  @type({ map: VideoState }) videos = new MapSchema<VideoState>();
}

const badWords = ['fuck','shit','bitch','asshole','bastard','piss','cunt'];
function cleanMessage(input: unknown, max = 180) {
  const raw = String(input ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let output = raw;
  for (const word of badWords) output = output.replace(new RegExp(`\\b${word}\\b`, 'gi'), '•••');
  return output;
}
function isZone(value: unknown): value is Zone { return zones.includes(value as Zone); }

class PartyRoom extends Room<PartyState> {
  maxClients = 6;
  private shoutouts = new Set<string>();

  onCreate() {
    this.setState(new PartyState());
    for (const zone of ['Cinema', 'DJ Stage']) {
      const video = new VideoState();
      video.videoId = zone === 'Cinema' ? 'aqz-KE-bpKQ' : 'jfKfPfyJRdk';
      video.startedAt = Date.now();
      video.isPlaying = false;
      video.seekSeconds = 0;
      video.serverNow = Date.now();
      this.state.videos.set(zone, video);
    }
    this.setSimulationInterval(() => { this.updateCount(); this.state.videos.forEach(v => v.serverNow = Date.now()); }, 500);
    this.onMessage('move', (client, input: any) => {
      const p = this.state.players.get(client.sessionId); if (!p) return;
      const dx = Number(input?.dx), dz = Number(input?.dz), yaw = Number(input?.rotationY);
      if (!Number.isFinite(dx) || !Number.isFinite(dz) || !Number.isFinite(yaw)) return;
      const length = Math.hypot(dx, dz) || 1;
      const speed = Math.min(0.13, Math.hypot(dx, dz));
      p.x = Math.max(-30, Math.min(30, p.x + dx / length * speed));
      p.z = Math.max(-30, Math.min(30, p.z + dz / length * speed));
      p.rotationY = yaw;
      p.animation = speed > 0.015 ? 'walk' : 'idle';
    });
    this.onMessage('zone', (client, data: any) => {
      const p = this.state.players.get(client.sessionId); if (!p || !isZone(data?.zone)) return;
      p.zone = data.zone;
      const spawn: Record<Zone, [number, number, number]> = {
        Plaza:[0,0,0], Campfire:[10,0,10], Cinema:[-12,0,8], 'Food Court':[12,0,-10], 'DJ Stage':[-10,0,-10]
      };
      [p.x,p.y,p.z] = spawn[data.zone as Zone];
    });
    this.onMessage('chat', (client, data: any) => {
      const p = this.state.players.get(client.sessionId); if (!p) return;
      const message = cleanMessage(data?.message);
      if (!message) return;
      this.broadcast('chat', { id: crypto.randomUUID(), sessionId: client.sessionId, name: p.name, message, time: Date.now() });
    });
    this.onMessage('shoutout', (client, data: any) => {
      const p = this.state.players.get(client.sessionId); if (!p || this.shoutouts.has(client.sessionId)) return;
      const message = cleanMessage(data?.message, 90); if (!message) return;
      this.shoutouts.add(client.sessionId);
      this.broadcast('shoutout', { sessionId: client.sessionId, name: p.name, message, time: Date.now() });
    });
    this.onMessage('admin:video', (client, data: any) => {
      if (!ADMIN_TOKEN || data?.token !== ADMIN_TOKEN) return;
      const zone = data.zone;
      if (zone !== 'Cinema' && zone !== 'DJ Stage') return;
      const video = this.state.videos.get(zone); if (!video) return;
      const videoId = String(data.videoId || '').trim();
      if (videoId && !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return;
      if (videoId) video.videoId = videoId;
      video.isPlaying = Boolean(data.isPlaying);
      video.seekSeconds = Math.max(0, Number(data.seekSeconds) || 0);
      video.startedAt = Date.now() - video.seekSeconds * 1000;
      video.serverNow = Date.now();
      this.broadcast('video:update', { zone, videoId: video.videoId, startedAt: video.startedAt, isPlaying: video.isPlaying, seekSeconds: video.seekSeconds, serverNow: video.serverNow });
    });
  }
  onJoin(client: any, options: any) {
    const p = new Player();
    p.sessionId = client.sessionId;
    p.name = cleanMessage(options?.name || 'Guest', 22) || 'Guest';
    p.characterId = String(options?.characterId || 'avatar-01').slice(0, 24);
    p.x = Math.random() * 3 - 1.5; p.z = Math.random() * 3 - 1.5;
    this.state.players.set(client.sessionId, p); this.updateCount();
  }
  onLeave(client: any) {
    this.state.players.delete(client.sessionId); this.shoutouts.delete(client.sessionId); this.updateCount();
  }
  private updateCount() { this.state.onlineCount = this.clients.length; }
}
async function main() {
  const app = express();
  app.use(cors({ origin: CLIENT_ORIGIN.split(',').map(s => s.trim()), methods: ['GET','POST'] }));
  app.use(express.json());
  app.get('/health', (_req, res) => res.json({ ok: true, room: 'party_room', maxClients: 6 }));
  app.post('/api/livekit-token', async (req, res) => {
    const zone = req.body?.zone;
    if (zone !== 'Campfire') return res.status(403).json({ error: 'Voice is only available in Campfire.' });
    if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !LIVEKIT_URL) return res.status(503).json({ error: 'LiveKit is not configured.' });
    const identity = String(req.body?.identity || '').slice(0, 80);
    const name = String(req.body?.name || 'Guest').slice(0, 30);
    if (!identity) return res.status(400).json({ error: 'Missing identity.' });
    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { identity, name, ttl: '2h' });
    token.addGrant({ roomJoin: true, room: 'campfire-main', canPublish: true, canSubscribe: true });
    res.json({ token: await token.toJwt(), url: LIVEKIT_URL, room: 'campfire-main' });
  });
  const httpServer = createServer(app);
  const gameServer = new Server({ transport: new WebSocketTransport({ server: httpServer }) });
  gameServer.define('party_room', PartyRoom);
  httpServer.listen(PORT, () => console.log(`Party server listening on ${PORT}`));
}
main().catch(err => { console.error(err); process.exit(1); });
