import { useEffect, useRef } from 'react';
export default function CallVideo({
  stream,
  small,
  mirror,
}: {
  stream: any;
  small?: boolean;
  mirror?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) {
      video.current.srcObject = stream;
      void video.current.play().catch(() => {});
    }
  }, [stream]);
  return (
    <video
      ref={video}
      autoPlay
      playsInline
      muted={small}
      aria-label={small ? 'Your camera' : 'Video call'}
      style={{
        width: small ? 96 : '100%',
        height: small ? 128 : 360,
        objectFit: 'cover',
        borderRadius: small ? 10 : 12,
        background: '#0e3220',
        transform: mirror ? 'scaleX(-1)' : undefined,
      }}
    />
  );
}
