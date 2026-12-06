import OpusMediaRecorder from 'opus-media-recorder';
import encoderWorkerUrl from 'opus-media-recorder/encoderWorker.umd.js?url';
import oggOpusEncoderWasmUrl from 'opus-media-recorder/OggOpusEncoder.wasm?url';

type VoiceRecorderConstructor = new (
  stream: MediaStream,
  options: MediaRecorderOptions,
  workerOptions: {
    encoderWorkerFactory: () => Worker;
    OggOpusEncoderWasmPath: string;
  },
) => MediaRecorder;

export function createWhatsAppVoiceRecorder(stream: MediaStream): MediaRecorder {
  const Recorder = OpusMediaRecorder as unknown as VoiceRecorderConstructor;
  return new Recorder(
    stream,
    { mimeType: 'audio/ogg' },
    {
      encoderWorkerFactory: () => new Worker(encoderWorkerUrl),
      OggOpusEncoderWasmPath: oggOpusEncoderWasmUrl,
    },
  );
}
