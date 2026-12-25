import { useEffect, useRef, useState } from 'react';
import { Sheet } from './ui';

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** Camera QR reader for the counter sticker. Uses the browser's built-in detector, so it ships no library. */
export function Scanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    (async () => {
      try {
        const Detector = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        const detector = new Detector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const hits = await detector.detect(video.current);
            if (hits[0]) return onResult(hits[0].rawValue);
          } catch {
            /* frame not ready */
          }
          setTimeout(tick, 250);
        };
        void tick();
      } catch {
        setError('Could not open the camera. Type the code printed under the QR instead.');
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);

  return (
    <Sheet title="Scan the counter sticker" onClose={onClose}>
      {error ? (
        <div className="banner warn">{error}</div>
      ) : (
        <video ref={video} playsInline muted style={{ width: '100%', borderRadius: 12, background: '#000', aspectRatio: '1', objectFit: 'cover' }} />
      )}
    </Sheet>
  );
}
