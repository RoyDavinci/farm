import { PermissionsAndroid, Platform } from 'react-native';

// Load the native module only when a user explicitly starts/accepts a call.
// Existing Expo clients can continue using chat until rebuilt with WebRTC.
const rtc = () => require('react-native-webrtc');

/** Asks for the microphone (Android shows its own prompt) and returns the call's audio stream. */
export async function getCallAudio() {
  if (Platform.OS === 'android') {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Microphone for calls',
      message: 'Ahia uses your microphone only during voice calls you start or accept.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    if (result !== PermissionsAndroid.RESULTS.GRANTED)
      throw new Error(
        result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
          ? 'Microphone access is off for Ahia. Turn it on in your phone’s Settings → Apps → Ahia → Permissions to make calls.'
          : 'Allow microphone access to make or answer a call.',
      );
  }
  try {
    return await rtc().mediaDevices.getUserMedia({ audio: true, video: false });
  } catch {
    throw new Error(
      'Ahia couldn’t use your microphone. Check microphone access for Ahia in your phone’s Settings, then try again.',
    );
  }
}
export const makeCallPeer = (iceServers: any[], iceTransportPolicy: 'relay' | 'all' = 'relay') =>
  new (rtc().RTCPeerConnection)({ iceServers, iceTransportPolicy });
export const callDescription = (value: any) => new (rtc().RTCSessionDescription)(value);
export const callCandidate = (value: any) => new (rtc().RTCIceCandidate)(value);

/**
 * Camera and microphone for a video call. `back` uses the rear camera (a rider showing the
 * goods); otherwise the front camera.
 */
export async function getCallVideo(back: boolean) {
  if (Platform.OS === 'android') {
    const result = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.CAMERA,
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    ]);
    if (Object.values(result).some((r) => r !== PermissionsAndroid.RESULTS.GRANTED))
      throw new Error('Allow camera and microphone access to make or answer a video call.');
  }
  try {
    return await rtc().mediaDevices.getUserMedia({
      audio: true,
      video: { facingMode: back ? 'environment' : 'user', width: 640, height: 480, frameRate: 20 },
    });
  } catch {
    throw new Error(
      'Ahia couldn’t use your camera. Check camera access for Ahia in your phone’s Settings, then try again.',
    );
  }
}
/** Flips between the front and back camera during a call. */
export function switchCamera(stream: any) {
  stream?.getVideoTracks?.().forEach((t: any) => t._switchCamera?.());
}
