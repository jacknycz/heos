import { useState } from "react";
import { ActivityIndicator, Platform, Pressable } from "react-native";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
// expo-file-system's default export was rewritten at SDK 54 (new File/Directory class API);
// /legacy keeps the readAsStringAsync/EncodingType shape this file already relies on.
import * as FileSystem from "expo-file-system/legacy";
import { Ionicons } from "@expo/vector-icons";
import { apiPost } from "../api/client";
import { AI_DISCLOSURE, useOptionalAuth } from "../auth/AuthContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { neutral, danger } from "../theme/palette";

type Status = "idle" | "recording" | "transcribing";

// expo-audio gives back a native file:// URI on iOS/Android (readable via expo-file-system) but a
// blob: URI on web, which expo-file-system can't read at all — that needs fetch + FileReader
// instead. Returns a full data URL either way so the caller doesn't need to know the difference.
async function recordingToDataUrl(uri: string): Promise<string> {
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  return `data:audio/m4a;base64,${base64}`;
}

// A mic button that records a short clip, uploads it as a base64 data URL (same pattern as
// receipt photos — see ReceiptsField), and hands the transcribed text back to the caller.
// Icon color is swapped by plain state, not animated — an animated Ionicons `color` crashed on
// web last time this was tried (see Accordion's icon handling for the same workaround).
export function VoiceInputButton({ onTranscript }: { onTranscript: (text: string) => void }) {
  const [status, setStatus] = useState<Status>("idle");
  // Optional because the /design page shows this button outside AuthProvider; there's no user
  // to ask there, so it skips the prompt.
  const auth = useOptionalAuth();
  // Recordings go to OpenAI for transcription, so the first tap asks permission (App Store
  // guideline 5.1.2) before anything is recorded; the server refuses without it too.
  const [askingConsent, setAskingConsent] = useState(false);
  const [error, setError] = useState(false);
  // useAudioRecorder is a hook, not an imperative constructor — one recorder instance per
  // mounted button, reused across record/stop cycles. The hook owns disposing it on unmount.
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  async function onMicPress() {
    if (auth?.user && !auth.user.aiConsentAt) {
      setAskingConsent(true);
      return;
    }
    await startRecording();
  }

  async function allowAndRecord() {
    setAskingConsent(false);
    try {
      await auth?.grantAiConsent();
    } catch {
      setError(true);
      return;
    }
    await startRecording();
  }

  async function startRecording() {
    setError(false);
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) return;
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setStatus("recording");
  }

  async function stopRecording() {
    setStatus("transcribing");
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) return;
      const audio = await recordingToDataUrl(uri);
      const { text } = await apiPost<{ text: string }>("/transcribe", { audio });
      if (text) onTranscript(text);
    } catch {
      // Was silently swallowed before; the icon turning red at least says it didn't work.
      setError(true);
    } finally {
      setStatus("idle");
    }
  }

  if (status === "transcribing") {
    return <ActivityIndicator size="small" color={neutral[500]} />;
  }

  return (
    <>
      <Pressable
        onPress={status === "recording" ? stopRecording : onMicPress}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={status === "recording" ? "Stop recording" : "Dictate"}
      >
        <Ionicons
          name={status === "recording" ? "stop-circle" : error ? "alert-circle-outline" : "mic-outline"}
          size={20}
          color={status === "recording" || error ? danger[600] : neutral[500]}
        />
      </Pressable>
      <ConfirmDialog
        visible={askingConsent}
        title="Use voice input?"
        message={AI_DISCLOSURE}
        confirmLabel="Allow"
        confirmVariant="primary"
        cancelLabel="Not now"
        onConfirm={allowAndRecord}
        onCancel={() => setAskingConsent(false)}
      />
    </>
  );
}
