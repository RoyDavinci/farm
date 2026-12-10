import { View } from 'react-native';
// Native WebRTC draws video with its own view.
export default function CallVideo({
  stream,
  small,
  mirror,
}: {
  stream: any;
  small?: boolean;
  mirror?: boolean;
}) {
  const { RTCView } = require('react-native-webrtc');
  return (
    <View style={small ? styles.small : styles.big}>
      <RTCView
        streamURL={stream?.toURL?.()}
        style={{ flex: 1 }}
        objectFit="cover"
        mirror={!!mirror}
        zOrder={small ? 1 : 0}
      />
    </View>
  );
}
const styles = {
  big: {
    width: '100%',
    height: 360,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#0e3220',
  },
  small: {
    width: 96,
    height: 128,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#0e3220',
  },
} as const;
