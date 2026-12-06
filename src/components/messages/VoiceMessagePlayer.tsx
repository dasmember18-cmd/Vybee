import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play } from 'lucide-react';
import { formatVoiceDurationLabel } from '../../lib/validation';

interface VoiceMessagePlayerProps {
  messageId: string;
  audioUrl: string;
  durationSec?: number;
  isMine: boolean;
}

const VOICE_PLAY_EVENT = 'vybe-voice-play';
const BAR_HEIGHTS = [38, 65, 50, 88, 72, 42, 92, 60, 48, 84, 68, 52, 78, 44, 64, 54, 70, 40];

export const VoiceMessagePlayer: React.FC<VoiceMessagePlayerProps> = ({
  messageId,
  audioUrl,
  durationSec = 0,
  isMine,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [resolvedDuration, setResolvedDuration] = useState(durationSec);

  useEffect(() => {
    setResolvedDuration(durationSec);
  }, [durationSec]);

  useEffect(() => {
    const onOtherVoicePlay = (event: Event) => {
      const custom = event as CustomEvent<{ messageId?: string }>;
      if (custom.detail?.messageId !== messageId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener(VOICE_PLAY_EVENT, onOtherVoicePlay);
    return () => window.removeEventListener(VOICE_PLAY_EVENT, onOtherVoicePlay);
  }, [messageId]);

  const effectiveDuration = useMemo(() => {
    if (resolvedDuration > 0 && Number.isFinite(resolvedDuration)) {
      return resolvedDuration;
    }
    return Math.max(1, durationSec);
  }, [resolvedDuration, durationSec]);

  const progressRatio = Math.min(1, Math.max(0, currentTime / Math.max(0.1, effectiveDuration)));

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setErrorText(null);

    if (!el.paused) {
      el.pause();
      return;
    }

    window.dispatchEvent(new CustomEvent(VOICE_PLAY_EVENT, { detail: { messageId } }));
    setLoading(true);
    try {
      await el.play();
    } catch {
      setErrorText('Audio playback failed.');
      setPlaying(false);
    } finally {
      setLoading(false);
    }
  };

  const handleSeek = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !effectiveDuration) return;
    const clamped = Math.min(1, Math.max(0, ratio));
    const nextSec = clamped * effectiveDuration;
    el.currentTime = nextSec;
    setCurrentTime(nextSec);
  };

  return (
    <div className="min-w-[205px] max-w-[260px] select-none py-0.5">
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onPlay={() => {
          setPlaying(true);
          setLoading(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={() => {
          const d = audioRef.current?.duration;
          if (d && Number.isFinite(d) && d > 0) {
            setResolvedDuration(d);
          }
        }}
        onTimeUpdate={() => {
          if (audioRef.current) {
            setCurrentTime(audioRef.current.currentTime);
          }
        }}
        onError={() => {
          setLoading(false);
          setPlaying(false);
          setErrorText('Unable to load audio.');
        }}
      />

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleTogglePlay();
          }}
          aria-label={playing ? 'Pause voice message' : 'Play voice message'}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition cursor-pointer ${
            isMine
              ? 'bg-white/22 text-white hover:bg-white/32'
              : 'bg-[#1677FF]/15 text-[#1677FF] hover:bg-[#1677FF]/25 dark:bg-[#00CFFF]/20 dark:text-[#72D5FF]'
          }`}
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : playing ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Voice message progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
              handleSeek(ratio);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') handleSeek(progressRatio + 0.1);
              if (e.key === 'ArrowLeft') handleSeek(progressRatio - 0.1);
            }}
            className="flex h-7 items-center gap-[3px] cursor-pointer"
          >
            {BAR_HEIGHTS.map((height, idx) => {
              const barRatio = (idx + 1) / BAR_HEIGHTS.length;
              const active = progressRatio >= barRatio - 0.03;
              return (
                <span
                  key={idx}
                  style={{ height: `${Math.max(22, height)}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    active
                      ? isMine
                        ? 'bg-white'
                        : 'bg-[#1677FF] dark:bg-[#00CFFF]'
                      : isMine
                        ? 'bg-white/35'
                        : 'bg-[#1677FF]/25 dark:bg-[#72D5FF]/25'
                  }`}
                />
              );
            })}
          </div>

          <div
            className={`mt-0.5 flex items-center justify-between text-[10px] font-mono ${
              isMine ? 'text-white/80' : 'text-[#4D6687] dark:text-[#98B2D1]'
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <Mic className="h-2.5 w-2.5" />
              <span>
                {playing || currentTime > 0
                  ? `${formatVoiceDurationLabel(currentTime)} / ${formatVoiceDurationLabel(effectiveDuration)}`
                  : formatVoiceDurationLabel(effectiveDuration)}
              </span>
            </span>
          </div>
        </div>
      </div>

      {errorText && (
        <p className={`mt-1 text-[10px] ${isMine ? 'text-red-100' : 'text-red-500'}`}>
          {errorText}
        </p>
      )}
    </div>
  );
};
