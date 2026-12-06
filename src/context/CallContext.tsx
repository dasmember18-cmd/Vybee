import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ICameraVideoTrack, IRemoteVideoTrack } from 'agora-rtc-sdk-ng';
import { useAuth } from './AuthContext';
import {
  acceptCallSession,
  AgoraCallEngine,
  cancelOrMissCallSession,
  createCallSession,
  declineCallSession,
  endConnectedCallSession,
  fetchCallingServerStatus,
  markCallRinging,
  requestCallToken,
  subscribeToCallSession,
  subscribeToUserCalls,
} from '../services/callService';
import { CallSessionRecord, CallType, ChatParticipantMeta } from '../types/vybe';

interface CallContextValue {
  callHistory: CallSessionRecord[];
  activeCall: CallSessionRecord | null;
  incomingCall: CallSessionRecord | null;
  agoraConfigured: boolean | null;
  isJoining: boolean;
  isMuted: boolean;
  isSpeakerOn: boolean;
  isCameraEnabled: boolean;
  elapsedSec: number;
  callError: string | null;
  localVideoTrack: ICameraVideoTrack | null;
  remoteVideoTrack: IRemoteVideoTrack | null;
  clearCallError: () => void;
  startCall: (params: {
    calleeUid: string;
    calleeMeta: ChatParticipantMeta;
    callType: CallType;
  }) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
  toggleCamera: () => Promise<void>;
}

const CallContext = createContext<CallContextValue | null>(null);

function playGentleRingtoneBeep(): () => void {
  if (typeof window === 'undefined') return () => {};
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let stopped = false;
  let ctx: AudioContext | null = null;
  let timer: number | null = null;

  const triggerPulse = () => {
    if (stopped) return;
    try {
      if (!ctx) {
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.14);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.04, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    } catch {
      // Autoplay policy may block before user gesture; non-fatal
    }
  };

  triggerPulse();
  timer = window.setInterval(triggerPulse, 2600);

  return () => {
    stopped = true;
    if (timer !== null) window.clearInterval(timer);
    if (ctx) {
      void ctx.close().catch(() => {});
      ctx = null;
    }
  };
}

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const isEligible = Boolean(firebaseUser && profile && isEmailVerified);

  const [callHistory, setCallHistory] = useState<CallSessionRecord[]>([]);
  const [activeCall, setActiveCall] = useState<CallSessionRecord | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSessionRecord | null>(null);
  const [agoraConfigured, setAgoraConfigured] = useState<boolean | null>(null);

  const [isJoining, setIsJoining] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [callError, setCallError] = useState<string | null>(null);

  const [localVideoTrack, setLocalVideoTrack] = useState<ICameraVideoTrack | null>(null);
  const [remoteVideoTrack, setRemoteVideoTrack] = useState<IRemoteVideoTrack | null>(null);

  const engineRef = useRef<AgoraCallEngine | null>(null);
  const activeCallRef = useRef<CallSessionRecord | null>(null);
  activeCallRef.current = activeCall;
  const ringingMarkedIdsRef = useRef<Set<string>>(new Set());
  const dismissTimerRef = useRef<number | null>(null);
  const missedTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (missedTimerRef.current !== null) {
      window.clearTimeout(missedTimerRef.current);
      missedTimerRef.current = null;
    }
  }, []);

  const cleanupEngine = useCallback(async () => {
    const eng = engineRef.current;
    engineRef.current = null;
    setLocalVideoTrack(null);
    setRemoteVideoTrack(null);
    if (eng) {
      await eng.leave();
    }
  }, []);

  // Check calling backend configuration once signed in
  useEffect(() => {
    if (!isEligible) {
      setAgoraConfigured(null);
      return;
    }
    let cancelled = false;
    void fetchCallingServerStatus()
      .then((status) => {
        if (!cancelled) setAgoraConfigured(status.agoraConfigured);
      })
      .catch(() => {
        if (!cancelled) setAgoraConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isEligible]);

  // Subscribe to call history & incoming call notifications
  useEffect(() => {
    if (!isEligible || !firebaseUser) {
      setCallHistory([]);
      setIncomingCall(null);
      setActiveCall(null);
      ringingMarkedIdsRef.current.clear();
      clearTimers();
      void cleanupEngine();
      return;
    }

    const myUid = firebaseUser.uid;
    return subscribeToUserCalls(myUid, (calls) => {
      setCallHistory(calls);

      const currentActiveId = activeCallRef.current?.id;
      const now = Date.now();
      const pendingIncoming = calls.find(
        (c) =>
          c.calleeId === myUid &&
          (c.status === 'calling' || c.status === 'ringing') &&
          c.id !== currentActiveId &&
          now - c.createdAt < 120_000
      );

      if (pendingIncoming) {
        setIncomingCall(pendingIncoming);
        if (
          pendingIncoming.status === 'calling' &&
          !ringingMarkedIdsRef.current.has(pendingIncoming.id)
        ) {
          ringingMarkedIdsRef.current.add(pendingIncoming.id);
          void markCallRinging(pendingIncoming.id).catch(() => {});
        }
      } else {
        setIncomingCall(null);
      }
    });
  }, [isEligible, firebaseUser, clearTimers, cleanupEngine]);

  // Gentle ringtone while incoming call modal is visible
  useEffect(() => {
    if (!incomingCall) return;
    return playGentleRingtoneBeep();
  }, [incomingCall?.id]);

  // Subscribe to live state of current active call
  const activeCallId = activeCall?.id ?? null;
  useEffect(() => {
    if (!activeCallId) return;

    return subscribeToCallSession(activeCallId, (updated) => {
      if (!updated) {
        clearTimers();
        void cleanupEngine();
        setActiveCall(null);
        return;
      }

      setActiveCall(updated);

      if (
        updated.status === 'ended' ||
        updated.status === 'declined' ||
        updated.status === 'missed' ||
        updated.status === 'canceled'
      ) {
        clearTimers();
        void cleanupEngine();
        dismissTimerRef.current = window.setTimeout(() => {
          setActiveCall((curr) => (curr?.id === updated.id ? null : curr));
        }, 2000);
      }
    });
  }, [activeCallId, clearTimers, cleanupEngine]);

  // Connected duration timer
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected') {
      setElapsedSec(0);
      return;
    }
    const baseMs = activeCall.answeredAtMs || Date.now();
    const tick = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.id, activeCall?.status, activeCall?.answeredAtMs]);

  const startCall = useCallback(
    async (params: {
      calleeUid: string;
      calleeMeta: ChatParticipantMeta;
      callType: CallType;
    }) => {
      if (!firebaseUser || !profile || !isEmailVerified) {
        setCallError('Sign in with a verified email to start calls.');
        return;
      }
      if (activeCallRef.current) {
        setCallError('Finish your current call before starting a new one.');
        return;
      }

      setCallError(null);
      setIsJoining(true);
      setIsMuted(false);
      setIsSpeakerOn(true);
      setIsCameraEnabled(params.callType === 'video');

      let createdSession: CallSessionRecord | null = null;
      try {
        const status = await fetchCallingServerStatus();
        setAgoraConfigured(status.agoraConfigured);
        if (!status.agoraConfigured) {
          throw new Error(
            'Calling is not configured yet. Add AGORA_APP_ID and AGORA_APP_CERTIFICATE to server environment secrets to enable live Agora RTC calls.'
          );
        }

        createdSession = await createCallSession({
          callerProfile: profile,
          calleeUid: params.calleeUid,
          calleeMeta: params.calleeMeta,
          callType: params.callType,
        });

        clearTimers();
        setActiveCall(createdSession);

        const tokenData = await requestCallToken({
          callId: createdSession.id,
          channelName: createdSession.channelName,
          peerUid: params.calleeUid,
        });

        const engine = new AgoraCallEngine();
        engineRef.current = engine;

        const { localVideoTrack: localTrack } = await engine.join({
          tokenData,
          callType: params.callType,
          callbacks: {
            onRemoteJoined: () => {},
            onRemoteLeft: () => {
              const curr = activeCallRef.current;
              if (curr && curr.status === 'connected') {
                void endConnectedCallSession({
                  callId: curr.id,
                  answeredAtMs: curr.answeredAtMs,
                  reason: 'completed',
                }).catch(() => {});
              }
            },
            onRemoteVideoChanged: (track) => {
              setRemoteVideoTrack(track);
            },
            onError: (msg) => setCallError(msg),
          },
        });

        setLocalVideoTrack(localTrack);

        // Auto-timeout ringing calls after 45 seconds
        const createdId = createdSession.id;
        missedTimerRef.current = window.setTimeout(() => {
          const curr = activeCallRef.current;
          if (
            curr &&
            curr.id === createdId &&
            (curr.status === 'calling' || curr.status === 'ringing')
          ) {
            void cancelOrMissCallSession(createdId, 'missed').catch(() => {});
          }
        }, 45_000);
      } catch (err) {
        await cleanupEngine();
        if (createdSession) {
          await cancelOrMissCallSession(createdSession.id, 'canceled').catch(() => {});
        }
        setActiveCall(null);
        setCallError(
          err instanceof Error ? err.message : 'Unable to start call. Please try again.'
        );
      } finally {
        setIsJoining(false);
      }
    },
    [firebaseUser, profile, isEmailVerified, clearTimers, cleanupEngine]
  );

  const acceptIncomingCall = useCallback(async () => {
    if (!incomingCall || !firebaseUser) return;
    const callToJoin = incomingCall;

    setCallError(null);
    setIsJoining(true);
    setIsMuted(false);
    setIsSpeakerOn(true);
    setIsCameraEnabled(callToJoin.callType === 'video');

    try {
      const tokenData = await requestCallToken({
        callId: callToJoin.id,
        channelName: callToJoin.channelName,
        peerUid: callToJoin.callerId,
      });

      const engine = new AgoraCallEngine();
      engineRef.current = engine;

      const { localVideoTrack: localTrack } = await engine.join({
        tokenData,
        callType: callToJoin.callType,
        callbacks: {
          onRemoteJoined: () => {},
          onRemoteLeft: () => {
            const curr = activeCallRef.current;
            if (curr && curr.status === 'connected') {
              void endConnectedCallSession({
                callId: curr.id,
                answeredAtMs: curr.answeredAtMs,
                reason: 'completed',
              }).catch(() => {});
            }
          },
          onRemoteVideoChanged: (track) => {
            setRemoteVideoTrack(track);
          },
          onError: (msg) => setCallError(msg),
        },
      });

      setLocalVideoTrack(localTrack);
      setIncomingCall(null);
      setActiveCall({
        ...callToJoin,
        status: 'connected',
        answeredAtMs: Date.now(),
      });
      await acceptCallSession(callToJoin.id);
    } catch (err) {
      await cleanupEngine();
      setCallError(
        err instanceof Error ? err.message : 'Unable to connect to call.'
      );
    } finally {
      setIsJoining(false);
    }
  }, [incomingCall, firebaseUser, cleanupEngine]);

  const declineIncomingCall = useCallback(async () => {
    if (!incomingCall) return;
    const id = incomingCall.id;
    setIncomingCall(null);
    try {
      await declineCallSession(id);
    } catch {
      // Non-fatal
    }
  }, [incomingCall]);

  const endActiveCall = useCallback(async () => {
    const curr = activeCallRef.current;
    clearTimers();
    await cleanupEngine();
    if (!curr || !firebaseUser) {
      setActiveCall(null);
      return;
    }

    try {
      if (curr.status === 'calling' || curr.status === 'ringing') {
        if (curr.callerId === firebaseUser.uid) {
          await cancelOrMissCallSession(curr.id, 'canceled');
        } else {
          await declineCallSession(curr.id);
        }
      } else if (curr.status === 'connected') {
        await endConnectedCallSession({
          callId: curr.id,
          answeredAtMs: curr.answeredAtMs,
          reason: 'completed',
        });
      }
    } catch {
      setActiveCall(null);
    }
  }, [firebaseUser, clearTimers, cleanupEngine]);

  const toggleMute = useCallback(async () => {
    const next = !isMuted;
    setIsMuted(next);
    await engineRef.current?.setMuted(next);
  }, [isMuted]);

  const toggleSpeaker = useCallback(async () => {
    const next = !isSpeakerOn;
    setIsSpeakerOn(next);
    await engineRef.current?.setSpeaker(next);
  }, [isSpeakerOn]);

  const toggleCamera = useCallback(async () => {
    const next = !isCameraEnabled;
    setIsCameraEnabled(next);
    const updatedTrack = await engineRef.current?.setCameraEnabled(next);
    setLocalVideoTrack(next ? updatedTrack ?? null : null);
  }, [isCameraEnabled]);

  const clearCallError = useCallback(() => setCallError(null), []);

  const value = useMemo<CallContextValue>(
    () => ({
      callHistory,
      activeCall,
      incomingCall,
      agoraConfigured,
      isJoining,
      isMuted,
      isSpeakerOn,
      isCameraEnabled,
      elapsedSec,
      callError,
      localVideoTrack,
      remoteVideoTrack,
      clearCallError,
      startCall,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMute,
      toggleSpeaker,
      toggleCamera,
    }),
    [
      callHistory,
      activeCall,
      incomingCall,
      agoraConfigured,
      isJoining,
      isMuted,
      isSpeakerOn,
      isCameraEnabled,
      elapsedSec,
      callError,
      localVideoTrack,
      remoteVideoTrack,
      clearCallError,
      startCall,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMute,
      toggleSpeaker,
      toggleCamera,
    ]
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
};

export function useCalls(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCalls must be used within a CallProvider');
  }
  return ctx;
}
