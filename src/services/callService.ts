import AgoraRTC, {
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type ICameraVideoTrack,
  type IMicrophoneAudioTrack,
  type IRemoteAudioTrack,
  type IRemoteVideoTrack,
} from 'agora-rtc-sdk-ng';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  extractReadableFirestoreError,
  handleFirestoreError,
  OperationType,
} from '../lib/firestoreError';
import { DISPLAY_NAME_MAX } from '../lib/validation';
import {
  CallEndReason,
  CallSessionRecord,
  CallStatus,
  CallType,
  ChatParticipantMeta,
} from '../types/vybe';
import { getSortedParticipants } from './chatService';
import { FirestoreUserProfile, mapTimestampToMs } from './userService';

// Keep SDK logs minimal in production UI
AgoraRTC.setLogLevel(3);

export interface CallingServerStatus {
  agoraConfigured: boolean;
  voiceCloudUploadConfigured: boolean;
}

export interface AgoraTokenResponse {
  appId: string;
  token: string;
  channelName: string;
  uid: string;
  expiresInSec: number;
}

export async function computeCallChannelName(callId: string): Promise<string> {
  const bytes = new TextEncoder().encode(callId);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `vybe_${hex.slice(0, 32)}`;
}

export async function fetchCallingServerStatus(): Promise<CallingServerStatus> {
  const res = await fetch('/api/calls/status', { cache: 'no-store' });
  if (!res.ok) {
    return { agoraConfigured: false, voiceCloudUploadConfigured: false };
  }
  const data = (await res.json()) as Partial<CallingServerStatus>;
  return {
    agoraConfigured: Boolean(data.agoraConfigured),
    voiceCloudUploadConfigured: Boolean(data.voiceCloudUploadConfigured),
  };
}

export async function requestCallToken(params: {
  callId: string;
  channelName: string;
  peerUid: string;
}): Promise<AgoraTokenResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be signed in to place or join calls.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Verify your email address before placing or joining calls.');
  }

  const idToken = await currentUser.getIdToken(true);
  const res = await fetch('/api/calls/token', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      callId: params.callId,
      channelName: params.channelName,
      peerUid: params.peerUid,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<AgoraTokenResponse> & {
    error?: string;
    code?: string;
  };

  if (!res.ok || !payload.token || !payload.appId || !payload.channelName) {
    throw new Error(
      payload.error || 'Unable to obtain a secure call token from the server.'
    );
  }

  return {
    appId: payload.appId,
    token: payload.token,
    channelName: payload.channelName,
    uid: payload.uid || currentUser.uid,
    expiresInSec: Number(payload.expiresInSec ?? 3600),
  };
}

function mapParticipantMeta(raw: unknown): ChatParticipantMeta {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    username: String(obj.username ?? 'vybe_user'),
    displayName: String(obj.displayName ?? 'VYBE User'),
    photoURL: typeof obj.photoURL === 'string' ? obj.photoURL : '',
  };
}

function mapCallSessionDoc(id: string, d: Record<string, unknown>): CallSessionRecord {
  const callType: CallType = d.callType === 'video' ? 'video' : 'voice';
  const rawStatus = String(d.status ?? 'ended');
  const validStatuses: CallStatus[] = [
    'calling',
    'ringing',
    'connected',
    'declined',
    'missed',
    'canceled',
    'ended',
  ];
  const status: CallStatus = validStatuses.includes(rawStatus as CallStatus)
    ? (rawStatus as CallStatus)
    : 'ended';

  const rawReason = String(d.endReason ?? '');
  const validReasons: CallEndReason[] = [
    '',
    'completed',
    'declined',
    'missed',
    'canceled',
    'failed',
  ];
  const endReason: CallEndReason = validReasons.includes(rawReason as CallEndReason)
    ? (rawReason as CallEndReason)
    : 'completed';

  return {
    id: String(d.id ?? id),
    chatId: String(d.chatId ?? ''),
    participantIds: Array.isArray(d.participantIds) ? d.participantIds.map(String) : [],
    callerId: String(d.callerId ?? ''),
    calleeId: String(d.calleeId ?? ''),
    callerMeta: mapParticipantMeta(d.callerMeta),
    calleeMeta: mapParticipantMeta(d.calleeMeta),
    callType,
    channelName: String(d.channelName ?? ''),
    status,
    endReason,
    durationSec: Number(d.durationSec ?? 0),
    answeredAtMs: Number(d.answeredAtMs ?? 0),
    endedAtMs: Number(d.endedAtMs ?? 0),
    createdAt: mapTimestampToMs(d.createdAt),
    updatedAt: mapTimestampToMs(d.updatedAt),
  };
}

export async function createCallSession(params: {
  callerProfile: FirestoreUserProfile;
  calleeUid: string;
  calleeMeta: ChatParticipantMeta;
  callType: CallType;
}): Promise<CallSessionRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.callerProfile.uid) {
    throw new Error('You must be signed in to start a call.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Verify your email address before starting calls.');
  }
  if (!params.calleeUid || params.calleeUid === currentUser.uid) {
    throw new Error('Invalid call recipient.');
  }

  const participants = getSortedParticipants(currentUser.uid, params.calleeUid);
  const chatId = `${participants[0]}_${participants[1]}`;
  const callRef = doc(collection(db, 'calls'));
  const callId = callRef.id;
  const channelName = await computeCallChannelName(callId);

  const callerMeta: ChatParticipantMeta = {
    username: params.callerProfile.username,
    displayName: params.callerProfile.displayName.slice(0, DISPLAY_NAME_MAX) || 'VYBE User',
    photoURL: params.callerProfile.photoURL ?? '',
  };
  const calleeMeta: ChatParticipantMeta = {
    username: params.calleeMeta.username,
    displayName: params.calleeMeta.displayName.slice(0, DISPLAY_NAME_MAX) || 'VYBE User',
    photoURL: params.calleeMeta.photoURL ?? '',
  };

  const docPayload = {
    id: callId,
    chatId,
    participantIds: participants,
    callerId: currentUser.uid,
    calleeId: params.calleeUid,
    callerMeta,
    calleeMeta,
    callType: params.callType,
    channelName,
    status: 'calling' as CallStatus,
    endReason: '' as CallEndReason,
    durationSec: 0,
    answeredAtMs: 0,
    endedAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(callRef, docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `calls/${callId}`);
  }

  return {
    ...docPayload,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function subscribeToCallSession(
  callId: string,
  onUpdate: (call: CallSessionRecord | null) => void,
  onError?: (err: string) => void
): () => void {
  const ref = doc(db, 'calls', callId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapCallSessionDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      onError?.(extractReadableFirestoreError(error, 'Lost connection to call session.'));
    }
  );
}

export function subscribeToUserCalls(
  myUid: string,
  onUpdate: (calls: CallSessionRecord[]) => void,
  onError?: (err: string) => void
): () => void {
  const q = query(
    collection(db, 'calls'),
    where('participantIds', 'array-contains', myUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapCallSessionDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(list);
    },
    (error) => {
      onError?.(extractReadableFirestoreError(error, 'Unable to load call history.'));
    }
  );
}

export async function markCallRinging(callId: string): Promise<void> {
  await updateDoc(doc(db, 'calls', callId), {
    status: 'ringing',
    updatedAt: serverTimestamp(),
  });
}

export async function acceptCallSession(callId: string): Promise<void> {
  await updateDoc(doc(db, 'calls', callId), {
    status: 'connected',
    answeredAtMs: Math.floor(Date.now()),
    updatedAt: serverTimestamp(),
  });
}

export async function declineCallSession(callId: string): Promise<void> {
  await updateDoc(doc(db, 'calls', callId), {
    status: 'declined',
    endReason: 'declined',
    endedAtMs: Math.floor(Date.now()),
    updatedAt: serverTimestamp(),
  });
}

export async function cancelOrMissCallSession(
  callId: string,
  reason: 'canceled' | 'missed'
): Promise<void> {
  await updateDoc(doc(db, 'calls', callId), {
    status: reason,
    endReason: reason,
    endedAtMs: Math.floor(Date.now()),
    updatedAt: serverTimestamp(),
  });
}

export async function endConnectedCallSession(params: {
  callId: string;
  answeredAtMs: number;
  reason?: 'completed' | 'failed';
}): Promise<void> {
  const durationSec =
    params.answeredAtMs > 0
      ? Math.max(0, Math.min(86400, Math.round((Date.now() - params.answeredAtMs) / 1000)))
      : 0;
  await updateDoc(doc(db, 'calls', params.callId), {
    status: 'ended',
    endReason: params.reason ?? 'completed',
    durationSec,
    endedAtMs: Math.floor(Date.now()),
    updatedAt: serverTimestamp(),
  });
}

export interface AgoraEngineCallbacks {
  onRemoteJoined: () => void;
  onRemoteLeft: () => void;
  onRemoteVideoChanged: (track: IRemoteVideoTrack | null) => void;
  onError: (message: string) => void;
}

export class AgoraCallEngine {
  private client: IAgoraRTCClient | null = null;
  private localAudioTrack: IMicrophoneAudioTrack | null = null;
  private localVideoTrack: ICameraVideoTrack | null = null;
  private remoteAudioTrack: IRemoteAudioTrack | null = null;
  private remoteVideoTrack: IRemoteVideoTrack | null = null;
  private speakerEnabled = true;
  private cleanedUp = false;

  async join(params: {
    tokenData: AgoraTokenResponse;
    callType: CallType;
    callbacks: AgoraEngineCallbacks;
  }): Promise<{ localVideoTrack: ICameraVideoTrack | null }> {
    this.cleanedUp = false;
    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    this.client = client;

    client.on('user-joined', () => {
      if (!this.cleanedUp) {
        params.callbacks.onRemoteJoined();
      }
    });

    client.on('user-published', async (user: IAgoraRTCRemoteUser, mediaType) => {
      if (this.cleanedUp || !this.client) return;
      try {
        await this.client.subscribe(user, mediaType);
        if (mediaType === 'audio' && user.audioTrack) {
          this.remoteAudioTrack = user.audioTrack;
          this.remoteAudioTrack.setVolume(this.speakerEnabled ? 100 : 50);
          this.remoteAudioTrack.play();
        }
        if (mediaType === 'video' && user.videoTrack) {
          this.remoteVideoTrack = user.videoTrack;
          params.callbacks.onRemoteVideoChanged(user.videoTrack);
        }
      } catch (err) {
        params.callbacks.onError(
          err instanceof Error ? err.message : 'Failed to receive remote media stream.'
        );
      }
    });

    client.on('user-unpublished', (_user: IAgoraRTCRemoteUser, mediaType) => {
      if (mediaType === 'video') {
        this.remoteVideoTrack = null;
        params.callbacks.onRemoteVideoChanged(null);
      }
      if (mediaType === 'audio') {
        this.remoteAudioTrack = null;
      }
    });

    client.on('user-left', () => {
      this.remoteVideoTrack = null;
      this.remoteAudioTrack = null;
      params.callbacks.onRemoteVideoChanged(null);
      params.callbacks.onRemoteLeft();
    });

    await client.join(
      params.tokenData.appId,
      params.tokenData.channelName,
      params.tokenData.token,
      params.tokenData.uid
    );

    if (this.cleanedUp) {
      await this.leave();
      return { localVideoTrack: null };
    }

    const audioTrack = await AgoraRTC.createMicrophoneAudioTrack({
      encoderConfig: 'speech_standard',
    });
    this.localAudioTrack = audioTrack;

    if (params.callType === 'video') {
      const videoTrack = await AgoraRTC.createCameraVideoTrack({
        encoderConfig: '480p_1',
      });
      this.localVideoTrack = videoTrack;
      await client.publish([audioTrack, videoTrack]);
      return { localVideoTrack: videoTrack };
    }

    await client.publish([audioTrack]);
    return { localVideoTrack: null };
  }

  async setMuted(muted: boolean): Promise<void> {
    if (this.localAudioTrack) {
      await this.localAudioTrack.setMuted(muted);
    }
  }

  async setCameraEnabled(enabled: boolean): Promise<ICameraVideoTrack | null> {
    if (this.localVideoTrack) {
      await this.localVideoTrack.setEnabled(enabled);
      return this.localVideoTrack;
    }
    if (enabled && this.client && !this.cleanedUp) {
      const videoTrack = await AgoraRTC.createCameraVideoTrack({
        encoderConfig: '480p_1',
      });
      this.localVideoTrack = videoTrack;
      await this.client.publish([videoTrack]);
      return videoTrack;
    }
    return null;
  }

  async setSpeaker(speakerOn: boolean): Promise<void> {
    this.speakerEnabled = speakerOn;
    if (!this.remoteAudioTrack) return;

    this.remoteAudioTrack.setVolume(speakerOn ? 100 : 50);

    try {
      const devices = await AgoraRTC.getPlaybackDevices(true);
      if (devices.length > 1) {
        const preferred = speakerOn
          ? devices.find((d) => /speaker|default|external/i.test(d.label))
          : devices.find((d) => /earpiece|headset|communications/i.test(d.label));
        if (preferred?.deviceId) {
          await this.remoteAudioTrack.setPlaybackDevice(preferred.deviceId);
        }
      }
    } catch {
      // Browser audio sink selection not supported on this device; volume scaling already applied
    }
  }

  getLocalVideoTrack(): ICameraVideoTrack | null {
    return this.localVideoTrack;
  }

  getRemoteVideoTrack(): IRemoteVideoTrack | null {
    return this.remoteVideoTrack;
  }

  async leave(): Promise<void> {
    this.cleanedUp = true;
    const audio = this.localAudioTrack;
    const video = this.localVideoTrack;
    const client = this.client;

    this.localAudioTrack = null;
    this.localVideoTrack = null;
    this.remoteAudioTrack = null;
    this.remoteVideoTrack = null;
    this.client = null;

    if (audio) {
      try {
        audio.stop();
        audio.close();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (video) {
      try {
        video.stop();
        video.close();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (client) {
      try {
        await client.leave();
      } catch {
        // Ignore leave errors
      }
    }
  }
}
