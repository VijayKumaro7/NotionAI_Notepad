import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { Mic, Square, Play, Trash2, Download, Volume2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { createInFlight } from "@/lib/inFlight";
import { downloadBlob } from "@/lib/exportService";
import { toast } from "sonner";

interface VoiceMemoProps {
  /** The note being recorded for; it may change while transcribing. */
  noteId: string;
  onTranscription: (text: string, timestamp: number) => void;
}

/**
 * Safari records `audio/mp4`, not webm, so derive the extension from the
 * type.
 */
function fileExtension(mimeType: string): string {
  const subtype = mimeType.split(";")[0].split("/")[1];
  if (subtype === "mp4") return "m4a";
  return subtype || "webm";
}

/**
 * Via FileReader: spreading bytes into String.fromCharCode throws on large
 * recordings.
 */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the recording"));
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(",");
      if (comma === -1) {
        reject(new Error("Could not read the recording"));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
  });
}

export function VoiceMemo({ noteId, onTranscription }: VoiceMemoProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordedAudio, setRecordedAudio] = useState<Blob | null>(null);
  const [audioURL, setAudioURL] = useState<string>("");
  const [duration, setDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  // Lets cleanup and `handleTranscribe` read the current URL without re-running
  // effects.
  const audioURLRef = useRef<string>("");
  // The note on screen *now*, which `handleTranscribe` compares with the note it
  // was started for: its own `noteId` is the value from the render it began in.
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  // `onstop` can fire after unmount; do not create a URL then.
  const isMountedRef = useRef(true);

  // The vanilla client, for an AbortSignal.
  const utils = trpc.useUtils();
  const inFlight = useMemo(createInFlight, []);

  /**
   * A blob URL pins the recording until revoked, so revoke wherever it is
   * discarded.
   */
  const clearRecording = useCallback(() => {
    // Deleting the recording discards whatever is being done with it too,
    // the same as Stop does explicitly — otherwise a transcription still in
    // flight lands and inserts text for a recording the person just deleted.
    if (inFlight.abandon()) setIsTranscribing(false);
    if (audioURLRef.current) URL.revokeObjectURL(audioURLRef.current);
    setRecordedAudio(null);
    setAudioURL("");
    setDuration(0);
  }, [inFlight]);

  useEffect(() => {
    audioURLRef.current = audioURL;
  }, [audioURL]);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      if (audioURLRef.current) URL.revokeObjectURL(audioURLRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      // Stop the recorder on unmount to release the microphone.
      if (mediaRecorderRef.current?.state !== "inactive") {
        mediaRecorderRef.current?.stop();
      }
    };
  }, []);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      setDuration(0);

      mediaRecorder.ondataavailable = event => {
        chunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = () => {
        // Unconditional: releasing the mic does not depend on whether
        // anything is still around to show the recording.
        stream.getTracks().forEach(track => track.stop());

        // May fire after unmount; create no URL then.
        if (!isMountedRef.current) return;

        // Safari records `audio/mp4`; label the Blob with the real type.
        const blob = new Blob(chunksRef.current, {
          type: mediaRecorder.mimeType || "audio/webm",
        });
        setRecordedAudio(blob);
        setAudioURL(URL.createObjectURL(blob));
      };

      mediaRecorder.start();
      setIsRecording(true);

      // Timer
      let seconds = 0;
      timerRef.current = setInterval(() => {
        seconds++;
        setDuration(seconds);
      }, 1000);
    } catch (error) {
      toast.error("Failed to access microphone");
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    }
  }, [isRecording]);

  const handleTranscribe = useCallback(async () => {
    if (!recordedAudio) return;

    // The recording being transcribed, so a newer one is not cleared.
    const transcribingURL = audioURLRef.current;
    const transcribingNoteId = noteId;

    // Outside the try, so the catch and finally can ask whether the attempt
    // they are cleaning up after is still the current one.
    const attempt = inFlight.start();
    setIsTranscribing(true);

    try {
      const audioBase64 = await blobToBase64(recordedAudio);
      // Drop the codecs parameter from the MIME type.
      const mimeType = (recordedAudio.type || "audio/webm").split(";")[0];

      const { text } = await utils.client.ai.transcribe.mutate(
        { audioBase64, mimeType },
        { signal: attempt.signal }
      );

      // A reply can arrive after Stop; only the awaited one may write.
      if (!inFlight.owns(attempt)) return;

      // If another note is open, insert nothing and keep the recording.
      if (noteIdRef.current !== transcribingNoteId) {
        toast.error(
          "That recording was made in another note, so it was not added here. Switch back to it to add the transcription."
        );
        return;
      }

      const timestamp = Date.now();
      const timestampStr = new Date(timestamp).toLocaleTimeString();
      onTranscription(`[${timestampStr}] ${text}`, timestamp);
      toast.success("Transcription completed");

      // Clear only the recording that was transcribed.
      if (audioURLRef.current === transcribingURL) {
        clearRecording();
      }
    } catch (error) {
      // This attempt's own signal, not whatever is current: a stop is
      // announced where it was asked for, so there is nothing to say here.
      if (attempt.signal.aborted) return;

      // And nothing to say either for an attempt the panel has moved on from.
      if (inFlight.owns(attempt)) {
        toast.error(
          error instanceof Error ? error.message : "Transcription failed"
        );
      }
    } finally {
      // Only the attempt still being waited on: one finishing late must not
      // switch off the button belonging to the one that replaced it.
      if (inFlight.settle(attempt)) setIsTranscribing(false);
    }
  }, [recordedAudio, noteId, onTranscription, utils, inFlight, clearRecording]);

  /** Stop a transcription; the server also aborts the paid provider call. */
  const stopTranscribing = useCallback(() => {
    // Letting go, not only aborting: the reply may already be on its way, and
    // an attempt the panel still holds is one it would use when it lands.
    if (!inFlight.abandon()) return;
    setIsTranscribing(false);
    // The catch never runs if the reply wins the race. Keep the recording.
    toast("Transcription stopped. The recording is still here.");
  }, [inFlight]);

  const handleDownload = useCallback(() => {
    if (!recordedAudio) return;
    // Shared helper: a detached anchor is a no-op in some browsers.
    const extension = fileExtension(recordedAudio.type || "audio/webm");
    downloadBlob(recordedAudio, `voice-memo-${Date.now()}.${extension}`);
  }, [recordedAudio]);

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div className="bg-card border border-border rounded-lg p-4 space-y-3">
      <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
        <Volume2 className="w-5 h-5 text-accent" />
        Voice Memo
      </h3>

      {!recordedAudio ? (
        <div className="space-y-3">
          {isRecording && (
            <div className="text-sm text-muted-foreground text-center py-2 bg-muted/20 rounded-lg">
              <div className="flex items-center justify-center gap-2 mb-1">
                <div className="w-2 h-2 bg-destructive rounded-full animate-pulse" />
                <span>Recording</span>
              </div>
              <span className="font-mono text-accent">
                {formatDuration(duration)}
              </span>
            </div>
          )}
          <button
            onClick={isRecording ? stopRecording : startRecording}
            className={`w-full ${isRecording ? "btn-notion-destructive" : "btn-notion"}`}
          >
            {isRecording ? (
              <>
                <Square className="w-4 h-4 mr-2" />
                Stop Recording
              </>
            ) : (
              <>
                <Mic className="w-4 h-4 mr-2" />
                Start Recording
              </>
            )}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-sm text-muted-foreground text-center py-2 bg-muted/20 rounded-lg">
            <div className="font-mono text-accent font-semibold">
              {formatDuration(duration)}
            </div>
          </div>
          {audioURL && (
            <audio
              src={audioURL}
              controls
              className="w-full rounded-lg bg-muted/20"
            />
          )}
          <div className="flex gap-2">
            {isTranscribing ? (
              // Replaces the button, so there is one control.
              <button
                onClick={stopTranscribing}
                className="flex-1 btn-notion-secondary"
              >
                <Square className="w-3 h-3 mr-2" />
                Stop transcribing
              </button>
            ) : (
              <button onClick={handleTranscribe} className="flex-1 btn-notion">
                <Play className="w-4 h-4 mr-2" />
                Transcribe
              </button>
            )}
            <button
              onClick={handleDownload}
              className="btn-notion-secondary btn-notion-sm"
              title="Download audio"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              onClick={clearRecording}
              className="btn-notion-secondary btn-notion-sm"
              title="Delete recording"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
