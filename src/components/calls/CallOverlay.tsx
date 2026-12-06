import React, { useEffect, useRef } from 'react';
import {
  AlertCircle,
  Loader2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCalls } from '../../context/CallContext';
import { formatVoiceDurationLabel } from '../../lib/validation';
import { CallSessionRecord } from '../../types/vybe';

function getCallStatusHeadline(call: CallSessionRecord, elapsedSec: number): string {
  switch (call.status) {
    case 'calling':
      return 'Calling...';
    case 'ringing':
      return 'Ringing...';
    case 'connected':
      return `Connected · ${formatVoiceDurationLabel(elapsedSec)}`;
    case 'declined':
      return 'Call declined';
    case 'missed':
      return 'No answer';
    case 'canceled':
      return 'Call canceled';
    case 'ended':
      return 'Call ended';
    default:
      return 'Call ended';
  }
}

export const CallOverlay: React.FC = () => {
  const { firebaseUser } = useAuth();
  const {
    activeCall,
    incomingCall,
    isJoining,
    isMuted,
    isSpeakerOn,
    isCameraEnabled,
    elapsedSec,
    callError,
    localVideoTrack,
    remoteVideoTrack,
    clearCallError,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMute,
    toggleSpeaker,
    toggleCamera,
  } = useCalls();

  const remoteVideoRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = remoteVideoRef.current;
    if (!container || !remoteVideoTrack) return;
    remoteVideoTrack.play(container);
    return () => {
      try {
        remoteVideoTrack.stop();
      } catch {
        // Ignore stop cleanup
      }
    };
  }, [remoteVideoTrack]);

  useEffect(() => {
    const container = localVideoRef.current;
    if (!container || !localVideoTrack || !isCameraEnabled) return;
    localVideoTrack.play(container);
    return () => {
      try {
        localVideoTrack.stop();
      } catch {
        // Ignore stop cleanup
      }
    };
  }, [localVideoTrack, isCameraEnabled]);

  const peerMeta = React.useMemo(() => {
    const targetCall = activeCall || incomingCall;
    if (!targetCall || !firebaseUser) return null;
    return targetCall.callerId === firebaseUser.uid
      ? targetCall.calleeMeta
      : targetCall.callerMeta;
  }, [activeCall, incomingCall, firebaseUser]);

  return (
    <>
      {/* Call Error Banner Toast */}
      {callError && !activeCall && !incomingCall && (
        <div
          role="alert"
          className="fixed bottom-24 left-1/2 z-50 flex w-[92%] max-w-md -translate-x-1/2 items-start gap-2.5 rounded-2xl border border-red-500/35 bg-[#101C30]/95 p-3.5 text-xs text-red-100 shadow-2xl backdrop-blur-xl lg:bottom-6"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="flex-1 leading-relaxed">{callError}</p>
          <button
            type="button"
            onClick={clearCallError}
            aria-label="Dismiss call error"
            className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Incoming Call Modal */}
      {incomingCall && !activeCall && peerMeta && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Incoming call"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#060D1A]/85 p-4 backdrop-blur-xl"
        >
          <div className="w-full max-w-sm rounded-3xl border border-[#72D5FF]/25 bg-gradient-to-b from-[#13233D] to-[#0B1629] p-7 text-center text-[#F5FAFF] shadow-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#00CFFF]/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#72D5FF]">
              {incomingCall.callType === 'video' ? (
                <>
                  <Video className="h-3.5 w-3.5" />
                  <span>Incoming Video Call</span>
                </>
              ) : (
                <>
                  <Phone className="h-3.5 w-3.5" />
                  <span>Incoming Voice Call</span>
                </>
              )}
            </span>

            <div className="mx-auto mt-6 flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-[#00CFFF]/15 text-3xl font-bold text-[#72D5FF] ring-4 ring-[#00CFFF]/30">
              {peerMeta.photoURL ? (
                <img
                  src={peerMeta.photoURL}
                  alt={peerMeta.displayName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                peerMeta.displayName.charAt(0).toUpperCase()
              )}
            </div>

            <h2 className="mt-4 text-xl font-bold">{peerMeta.displayName}</h2>
            <p className="mt-0.5 font-mono text-xs text-[#98B2D1]">@{peerMeta.username}</p>
            <p className="mt-3 text-xs font-medium text-[#72D5FF] animate-pulse">
              Ringing...
            </p>

            <div className="mt-8 flex items-center justify-center gap-6">
              <button
                type="button"
                disabled={isJoining}
                onClick={() => void declineIncomingCall()}
                aria-label="Decline call"
                className="flex flex-col items-center gap-2 cursor-pointer"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-500">
                  <PhoneOff className="h-6 w-6" />
                </span>
                <span className="text-xs font-semibold text-red-300">Decline</span>
              </button>

              <button
                type="button"
                disabled={isJoining}
                onClick={() => void acceptIncomingCall()}
                aria-label="Accept call"
                className="flex flex-col items-center gap-2 cursor-pointer"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition hover:bg-emerald-400">
                  {isJoining ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : incomingCall.callType === 'video' ? (
                    <Video className="h-6 w-6" />
                  ) : (
                    <Phone className="h-6 w-6" />
                  )}
                </span>
                <span className="text-xs font-semibold text-emerald-300">Accept</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Call Overlay (Calling / Ringing / Connected / Ended) */}
      {activeCall && peerMeta && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Active call"
          className="fixed inset-0 z-50 flex flex-col justify-between bg-[#07101F]/95 text-[#F5FAFF] backdrop-blur-xl"
        >
          {/* Remote Video Stream Background (when video call or remote video track available) */}
          {(activeCall.callType === 'video' || Boolean(remoteVideoTrack)) && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div
                ref={remoteVideoRef}
                className="h-full w-full bg-[#091426] [&>div]:h-full [&>div]:w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
              />
              {!remoteVideoTrack && (
                <div className="absolute inset-0 bg-gradient-to-b from-[#0E1E38]/90 via-[#081224]/95 to-[#060D1A]" />
              )}
            </div>
          )}

          {/* Local Self-Preview Picture-in-Picture */}
          {isCameraEnabled && localVideoTrack && (
            <div className="absolute right-4 top-16 z-20 h-36 w-24 overflow-hidden rounded-2xl border border-[#72D5FF]/35 bg-[#101C30] shadow-xl sm:right-6 sm:top-20 sm:h-44 sm:w-32">
              <div
                ref={localVideoRef}
                className="h-full w-full [&>div]:h-full [&>div]:w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
              />
            </div>
          )}

          {/* Top Status Header */}
          <header className="relative z-10 flex items-center justify-between px-5 pt-5">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium backdrop-blur-md">
              <span
                className={`h-2 w-2 rounded-full ${
                  activeCall.status === 'connected'
                    ? 'bg-emerald-400'
                    : activeCall.status === 'calling' || activeCall.status === 'ringing'
                      ? 'bg-[#00CFFF] animate-pulse'
                      : 'bg-red-400'
                }`}
              />
              <span className="capitalize">{activeCall.status}</span>
            </div>

            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-mono text-[#98B2D1] backdrop-blur-md">
              {activeCall.callType === 'video' ? 'Video Call' : 'Voice Call'}
            </span>
          </header>

          {/* Center Peer Identity (always visible until remote video renders) */}
          <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
            {!remoteVideoTrack && (
              <>
                <div className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-full bg-[#00CFFF]/15 text-4xl font-bold text-[#72D5FF] ring-4 ring-[#00CFFF]/25">
                  {peerMeta.photoURL ? (
                    <img
                      src={peerMeta.photoURL}
                      alt={peerMeta.displayName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    peerMeta.displayName.charAt(0).toUpperCase()
                  )}
                </div>
                <h2 className="mt-5 text-2xl font-bold tracking-tight">
                  {peerMeta.displayName}
                </h2>
                <p className="mt-1 font-mono text-xs text-[#98B2D1]">@{peerMeta.username}</p>
              </>
            )}

            <p className="mt-4 rounded-full bg-black/35 px-4 py-1.5 text-sm font-medium text-[#E0F7FF] backdrop-blur-md">
              {isJoining ? 'Connecting audio...' : getCallStatusHeadline(activeCall, elapsedSec)}
            </p>
          </div>

          {/* Bottom Controls Bar */}
          <footer className="relative z-10 pb-10 pt-4">
            <div className="mx-auto flex max-w-md items-center justify-center gap-4 px-4">
              <button
                type="button"
                onClick={() => void toggleMute()}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`flex h-14 w-14 flex-col items-center justify-center rounded-full transition cursor-pointer ${
                  isMuted
                    ? 'bg-white text-[#0B1629]'
                    : 'bg-white/15 text-white hover:bg-white/25 backdrop-blur-md'
                }`}
              >
                {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={() => void toggleSpeaker()}
                aria-label={isSpeakerOn ? 'Turn off speaker' : 'Turn on speaker'}
                className={`flex h-14 w-14 flex-col items-center justify-center rounded-full transition cursor-pointer ${
                  isSpeakerOn
                    ? 'bg-[#00CFFF]/25 text-[#72D5FF] ring-1 ring-[#72D5FF]/50 backdrop-blur-md'
                    : 'bg-white/15 text-white/75 hover:bg-white/25 backdrop-blur-md'
                }`}
              >
                {isSpeakerOn ? (
                  <Volume2 className="h-5 w-5" />
                ) : (
                  <VolumeX className="h-5 w-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void toggleCamera()}
                aria-label={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'}
                className={`flex h-14 w-14 flex-col items-center justify-center rounded-full transition cursor-pointer ${
                  isCameraEnabled
                    ? 'bg-white/15 text-white hover:bg-white/25 backdrop-blur-md'
                    : 'bg-white text-[#0B1629]'
                }`}
              >
                {isCameraEnabled ? (
                  <Video className="h-5 w-5" />
                ) : (
                  <VideoOff className="h-5 w-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void endActiveCall()}
                aria-label="End call"
                className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-500 cursor-pointer"
              >
                <PhoneOff className="h-6 w-6" />
              </button>
            </div>

            <div className="mx-auto mt-2 flex max-w-md justify-center gap-4 px-4 text-center text-[11px] text-[#98B2D1]">
              <span className="w-14">{isMuted ? 'Muted' : 'Mute'}</span>
              <span className="w-14">Speaker</span>
              <span className="w-14">{isCameraEnabled ? 'Camera' : 'Cam Off'}</span>
              <span className="w-14 text-red-300">End</span>
            </div>
          </footer>
        </div>
      )}
    </>
  );
};
