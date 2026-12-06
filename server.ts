import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import agoraToken from 'agora-token';

const { RtcTokenBuilder, RtcRole } = agoraToken;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
  projectId?: string;
};

if (!firebaseConfig.projectId) {
  throw new Error('Missing projectId in firebase-applet-config.json');
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  firebaseUser?: DecodedIdToken;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_CHANNEL_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;
const ALLOWED_AUDIO_MIME_REGEX =
  /^audio\/(webm|mp4|mpeg|mp3|ogg|wav|aac|x-m4a|3gpp)(?:;.*)?$/i;

async function requireVerifiedFirebaseUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Invalid Authorization Bearer token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.uid) {
      res.status(401).json({ error: 'Invalid Firebase user token.' });
      return;
    }
    if (!decoded.email_verified) {
      res.status(403).json({
        error: 'Verify your email address before using media uploads, calling, or voice messaging.',
      });
      return;
    }
    req.firebaseUser = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication token is invalid or expired.' });
  }
}

function cleanEnvSecret(value: string | undefined): string {
  return (value ?? '').trim().replace(/^['"]|['"]$/g, '').trim();
}

function getAgoraCredentials(): { appId: string; appCertificate: string } | null {
  const appId = cleanEnvSecret(process.env.AGORA_APP_ID);
  const appCertificate = cleanEnvSecret(process.env.AGORA_APP_CERTIFICATE);
  if (!appId || !appCertificate) return null;
  return { appId, appCertificate };
}

function getCloudinaryCredentials(): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} | null {
  let cloudName = cleanEnvSecret(process.env.CLOUDINARY_CLOUD_NAME);
  let apiKey = cleanEnvSecret(process.env.CLOUDINARY_API_KEY);
  let apiSecret = cleanEnvSecret(process.env.CLOUDINARY_API_SECRET);

  const rawUrl = cleanEnvSecret(process.env.CLOUDINARY_URL);
  if ((!cloudName || !apiKey || !apiSecret) && rawUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(rawUrl);
      cloudName = cloudName || decodeURIComponent(parsed.hostname || '');
      apiKey = apiKey || decodeURIComponent(parsed.username || '');
      apiSecret = apiSecret || decodeURIComponent(parsed.password || '');
    } catch {
      // Ignore malformed CLOUDINARY_URL
    }
  }

  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

const TINY_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

interface CloudinaryVerifyResult {
  checkedAtMs: number;
  ok: boolean;
  httpStatus: number;
  code: string;
  message: string;
}

let cachedCloudinaryVerify: CloudinaryVerifyResult | null = null;

async function verifyCloudinaryUploadPermission(): Promise<CloudinaryVerifyResult> {
  const now = Date.now();
  if (cachedCloudinaryVerify) {
    const ttlMs = cachedCloudinaryVerify.ok ? 60_000 : 5_000;
    if (now - cachedCloudinaryVerify.checkedAtMs < ttlMs) {
      return cachedCloudinaryVerify;
    }
  }

  const creds = getCloudinaryCredentials();
  if (!creds) {
    return {
      checkedAtMs: now,
      ok: false,
      httpStatus: 503,
      code: 'CLOUDINARY_NOT_CONFIGURED',
      message:
        'Cloudinary media storage is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in your server environment secrets.',
    };
  }

  try {
    const timestamp = Math.floor(now / 1000);
    const folder = 'vybe/_healthcheck';
    const publicId = `probe_${now}`;
    const signatureBase = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${creds.apiSecret}`;
    const signature = crypto.createHash('sha1').update(signatureBase).digest('hex');

    const form = new FormData();
    form.append('file', TINY_PNG_DATA_URI);
    form.append('api_key', creds.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);

    const uploadRes = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(creds.cloudName)}/image/upload`,
      { method: 'POST', body: form }
    );
    const payload = (await uploadRes.json().catch(() => ({}))) as {
      public_id?: string;
      secure_url?: string;
      error?: { message?: string };
    };

    if (uploadRes.ok && payload.secure_url) {
      // Best-effort cleanup of the 1x1 healthcheck pixel
      const destroyTs = Math.floor(Date.now() / 1000);
      const targetPublicId = payload.public_id || `${folder}/${publicId}`;
      const destroySigBase = `public_id=${targetPublicId}&timestamp=${destroyTs}${creds.apiSecret}`;
      const destroySig = crypto.createHash('sha1').update(destroySigBase).digest('hex');
      const destroyForm = new FormData();
      destroyForm.append('public_id', targetPublicId);
      destroyForm.append('api_key', creds.apiKey);
      destroyForm.append('timestamp', String(destroyTs));
      destroyForm.append('signature', destroySig);
      void fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(creds.cloudName)}/image/destroy`,
        { method: 'POST', body: destroyForm }
      ).catch(() => {});

      const okResult: CloudinaryVerifyResult = {
        checkedAtMs: now,
        ok: true,
        httpStatus: uploadRes.status,
        code: 'OK',
        message: 'Signed Cloudinary upload succeeded.',
      };
      cachedCloudinaryVerify = okResult;
      return okResult;
    }

    const rawMsg = payload.error?.message || `Cloudinary upload returned HTTP ${uploadRes.status}.`;
    const isForbiddenCreate =
      uploadRes.status === 403 ||
      rawMsg.toLowerCase().includes('missing permissions') ||
      rawMsg.includes('actions=["create"]');
    const isAuthError =
      uploadRes.status === 401 ||
      rawMsg.toLowerCase().includes('invalid signature') ||
      rawMsg.toLowerCase().includes('unknown api_key');

    const failResult: CloudinaryVerifyResult = {
      checkedAtMs: now,
      ok: false,
      httpStatus: uploadRes.status,
      code: isForbiddenCreate
        ? 'CLOUDINARY_PERMISSION_DENIED'
        : isAuthError
          ? 'CLOUDINARY_INVALID_CREDENTIALS'
          : 'CLOUDINARY_UPLOAD_REJECTED',
      message: rawMsg,
    };
    cachedCloudinaryVerify = failResult;
    return failResult;
  } catch (err) {
    return {
      checkedAtMs: now,
      ok: false,
      httpStatus: 502,
      code: 'CLOUDINARY_UNREACHABLE',
      message: err instanceof Error ? err.message : 'Unable to reach Cloudinary upload API.',
    };
  }
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');

  const isProd = process.env.NODE_ENV === 'production';

  // Always serve Digital Asset Links cleanly as application/json (HTTP 200)
  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    const distFile = path.resolve(__dirname, 'dist/.well-known/assetlinks.json');
    const publicFile = path.resolve(__dirname, 'public/.well-known/assetlinks.json');
    const filePath = isProd && fs.existsSync(distFile) ? distFile : publicFile;
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'assetlinks.json not found' });
      return;
    }
    res.status(200);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(fs.readFileSync(filePath, 'utf8'));
  });

  // Public capability check (returns booleans only, never credentials)
  app.get('/api/calls/status', (_req: Request, res: Response) => {
    res.json({
      agoraConfigured: Boolean(getAgoraCredentials()),
      voiceCloudUploadConfigured: Boolean(getCloudinaryCredentials()),
    });
  });

  // Securely mint short-lived Agora RTC tokens on the server
  app.post(
    '/api/calls/token',
    express.json({ limit: '16kb' }),
    requireVerifiedFirebaseUser,
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.firebaseUser;
      if (!user) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const body = (req.body ?? {}) as {
        callId?: unknown;
        channelName?: unknown;
        peerUid?: unknown;
      };
      const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
      const channelName = typeof body.channelName === 'string' ? body.channelName.trim() : '';
      const peerUid = typeof body.peerUid === 'string' ? body.peerUid.trim() : '';

      if (!VALID_ID_REGEX.test(callId) || !VALID_CHANNEL_REGEX.test(channelName)) {
        res.status(400).json({ error: 'Invalid callId or channelName.' });
        return;
      }
      if (!VALID_ID_REGEX.test(peerUid) || peerUid === user.uid) {
        res.status(400).json({ error: 'Invalid call peer.' });
        return;
      }

      const expectedChannel = `vybe_${crypto
        .createHash('sha256')
        .update(callId)
        .digest('hex')
        .slice(0, 32)}`;
      if (channelName !== expectedChannel) {
        res.status(400).json({ error: 'Channel name does not match call identifier.' });
        return;
      }

      const creds = getAgoraCredentials();
      if (!creds) {
        res.status(503).json({
          code: 'AGORA_NOT_CONFIGURED',
          error:
            'Voice & video calling requires AGORA_APP_ID and AGORA_APP_CERTIFICATE to be configured in server environment secrets.',
        });
        return;
      }

      const expireSeconds = 3600;
      const token = RtcTokenBuilder.buildTokenWithUserAccount(
        creds.appId,
        creds.appCertificate,
        channelName,
        user.uid,
        RtcRole.PUBLISHER,
        expireSeconds,
        expireSeconds
      );

      res.json({
        appId: creds.appId,
        token,
        channelName,
        uid: user.uid,
        expiresInSec: expireSeconds,
      });
    }
  );

  // Public Cloudinary media storage capability check (booleans, server clock & size limits only, never credentials)
  app.get('/api/media/status', (_req: Request, res: Response) => {
    res.json({
      cloudinaryConfigured: Boolean(getCloudinaryCredentials()),
      serverTimeMs: Date.now(),
      maxImageBytes: 20 * 1024 * 1024,
      maxVideoBytes: 100 * 1024 * 1024,
      maxVoiceBytes: 10 * 1024 * 1024,
    });
  });

  // Authenticated preflight verification of Cloudinary upload permission
  app.post(
    '/api/media/verify',
    requireVerifiedFirebaseUser,
    async (_req: AuthenticatedRequest, res: Response) => {
      const check = await verifyCloudinaryUploadPermission();
      if (!check.ok) {
        res.status(check.httpStatus >= 400 ? check.httpStatus : 502).json({
          ok: false,
          code: check.code,
          error: check.message,
          serverTimeMs: Date.now(),
        });
        return;
      }
      res.json({
        ok: true,
        code: 'OK',
        serverTimeMs: Date.now(),
      });
    }
  );

  // Securely sign Cloudinary upload parameters on the server (API secret never leaves server.ts)
  app.post(
    '/api/media/sign',
    express.json({ limit: '16kb' }),
    requireVerifiedFirebaseUser,
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.firebaseUser;
      if (!user) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const cloudinary = getCloudinaryCredentials();
      if (!cloudinary) {
        res.status(503).json({
          code: 'CLOUDINARY_NOT_CONFIGURED',
          error:
            'Cloudinary media storage is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in your server environment secrets.',
        });
        return;
      }

      const body = (req.body ?? {}) as {
        purpose?: unknown;
        resourceType?: unknown;
        targetId?: unknown;
        index?: unknown;
      };

      const purpose = typeof body.purpose === 'string' ? body.purpose.trim() : '';
      const rawResourceType =
        typeof body.resourceType === 'string' ? body.resourceType.trim() : '';
      const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
      const rawIndex = typeof body.index === 'number' ? Math.floor(body.index) : 0;

      if (!['post', 'story', 'avatar', 'voice'].includes(purpose)) {
        res.status(400).json({ error: 'Invalid upload purpose.' });
        return;
      }

      let resourceType: 'image' | 'video';
      if (purpose === 'avatar') {
        resourceType = 'image';
      } else if (purpose === 'voice') {
        resourceType = 'video';
      } else if (rawResourceType === 'image' || rawResourceType === 'video') {
        resourceType = rawResourceType;
      } else {
        res.status(400).json({ error: 'Invalid media resourceType.' });
        return;
      }

      let folder = '';
      let publicId = '';
      const nowMs = Date.now();
      const rand = crypto.randomBytes(3).toString('hex');

      if (purpose === 'avatar') {
        folder = `vybe/avatars/${user.uid}`;
        publicId = `avatar_${nowMs}_${rand}`;
      } else if (purpose === 'story') {
        if (!VALID_ID_REGEX.test(targetId)) {
          res.status(400).json({ error: 'Invalid story identifier.' });
          return;
        }
        folder = `vybe/stories/${user.uid}/${targetId}`;
        publicId = `story_${nowMs}_${rand}`;
      } else if (purpose === 'post') {
        if (!VALID_ID_REGEX.test(targetId)) {
          res.status(400).json({ error: 'Invalid post identifier.' });
          return;
        }
        const safeIndex = Math.max(0, Math.min(9, rawIndex));
        folder = `vybe/posts/${user.uid}/${targetId}`;
        publicId = `media_${nowMs}_${safeIndex}_${rand}`;
      } else {
        // voice
        if (!VALID_ID_REGEX.test(targetId) || !targetId.split('_').includes(user.uid)) {
          res.status(403).json({ error: 'You are not a participant of this chat.' });
          return;
        }
        folder = `vybe/voice/${targetId}`;
        publicId = `voice_${user.uid}_${nowMs}_${rand}`;
      }

      const timestamp = Math.floor(nowMs / 1000);
      const signatureBase = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${cloudinary.apiSecret}`;
      const signature = crypto.createHash('sha1').update(signatureBase).digest('hex');

      res.json({
        cloudName: cloudinary.cloudName,
        apiKey: cloudinary.apiKey,
        timestamp,
        signature,
        folder,
        publicId,
        resourceType,
        serverTimeMs: nowMs,
        uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/${resourceType}/upload`,
      });
    }
  );

  // Authenticated voice message upload fallback (Cloudinary) when Firebase Storage is unavailable
  app.post(
    '/api/voice/upload',
    requireVerifiedFirebaseUser,
    express.raw({
      type: ['audio/*', 'application/octet-stream'],
      limit: '10mb',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.firebaseUser;
      if (!user) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const chatId = String(req.headers['x-chat-id'] ?? '').trim();
      const rawMime = String(
        req.headers['x-audio-mime'] ?? req.headers['content-type'] ?? 'audio/webm'
      ).trim();

      if (!VALID_ID_REGEX.test(chatId) || !chatId.split('_').includes(user.uid)) {
        res.status(403).json({ error: 'You are not a participant of this chat.' });
        return;
      }

      if (!ALLOWED_AUDIO_MIME_REGEX.test(rawMime)) {
        res.status(400).json({ error: 'Unsupported audio format for voice message.' });
        return;
      }

      const audioBuffer = req.body;
      if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
        res.status(400).json({ error: 'Voice recording is empty.' });
        return;
      }
      if (audioBuffer.length > 10 * 1024 * 1024) {
        res.status(413).json({ error: 'Voice message exceeds 10 MB size limit.' });
        return;
      }

      const cloudinary = getCloudinaryCredentials();
      if (!cloudinary) {
        res.status(503).json({
          code: 'VOICE_STORAGE_NOT_CONFIGURED',
          error:
            'Voice message cloud storage is not configured. Enable Firebase Storage or add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in server environment secrets.',
        });
        return;
      }

      try {
        const timestamp = Math.floor(Date.now() / 1000);
        const folder = `vybe/voice/${chatId}`;
        const publicId = `voice_${user.uid}_${Date.now()}`;
        const signatureBase = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${cloudinary.apiSecret}`;
        const signature = crypto.createHash('sha1').update(signatureBase).digest('hex');

        const baseMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm';
        const ext = baseMime.includes('mp4') || baseMime.includes('m4a')
          ? 'm4a'
          : baseMime.includes('ogg')
            ? 'ogg'
            : baseMime.includes('mpeg') || baseMime.includes('mp3')
              ? 'mp3'
              : 'webm';

        const form = new FormData();
        form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: baseMime }), `${publicId}.${ext}`);
        form.append('api_key', cloudinary.apiKey);
        form.append('timestamp', String(timestamp));
        form.append('folder', folder);
        form.append('public_id', publicId);
        form.append('signature', signature);

        const uploadRes = await fetch(
          `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/video/upload`,
          {
            method: 'POST',
            body: form,
          }
        );

        const payload = (await uploadRes.json().catch(() => ({}))) as {
          secure_url?: string;
          error?: { message?: string };
        };

        if (!uploadRes.ok || !payload.secure_url) {
          res.status(502).json({
            error: payload.error?.message || 'Cloud voice upload failed.',
          });
          return;
        }

        res.json({
          url: payload.secure_url,
          mimeType: baseMime,
          bytes: audioBuffer.length,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unexpected server error during audio upload.',
        });
      }
    }
  );

  // Reject unknown API routes as JSON instead of falling through to SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`VYBE server listening on http://0.0.0.0:${port}`);
  });
}

void createServer();
