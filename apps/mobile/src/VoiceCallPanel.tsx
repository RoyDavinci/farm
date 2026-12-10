import { useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { request } from './request';
import {
  getCallAudio,
  getCallVideo,
  makeCallPeer,
  callDescription,
  callCandidate,
  switchCamera,
} from './voiceRtc';
import CallAudio from './CallAudio';
import CallVideo from './CallVideo';
import { Button, s } from './ui';
/**
 * A private call in a chat (voice), or between a rider and the buyer during a delivery (video, so
 * the rider can show the goods and the buyer can see who is at the door).
 */
export default function VoiceCallPanel({
  conversationId,
  deliveryId,
  userId,
  isRider = false,
}: {
  conversationId?: string;
  deliveryId?: string;
  userId: string;
  isRider?: boolean;
}) {
  const subject = deliveryId || conversationId || '';
  const activePath = deliveryId ? '/deliveries/{id}/call' : '/conversations/{id}/call';
  const [config, setConfig] = useState<any>(null),
    [call, setCall] = useState<any>(null),
    [remote, setRemote] = useState<any>(null),
    [status, setStatus] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [muted, setMuted] = useState(false),
    [local, setLocal] = useState<any>(null),
    [cameraOff, setCameraOff] = useState(false);
  const current = useRef<any>(null),
    peer = useRef<any>(null),
    audio = useRef<any>(null),
    seen = useRef(new Set<string>()),
    pendingIce = useRef<any[]>([]),
    polling = useRef(false),
    offerHandled = useRef(false),
    mounted = useRef(true);
  const change = (c: any) => {
    current.current = c;
    if (mounted.current) setCall(c);
  };
  function stop() {
    if (peer.current) {
      peer.current.onconnectionstatechange = null;
      peer.current.onicecandidate = null;
      peer.current.ontrack = null;
    }
    peer.current?.close();
    peer.current = null;
    audio.current?.getTracks().forEach((t: any) => t.stop());
    audio.current = null;
    seen.current.clear();
    pendingIce.current = [];
    offerHandled.current = false;
    if (mounted.current) {
      setRemote(null);
      setLocal(null);
      setCameraOff(false);
      setMuted(false);
      setStatus('');
    }
  }
  async function end(action: 'end' | 'decline' = 'end') {
    const c = current.current;
    stop();
    change(null);
    if (c)
      await request('post', '/voice/{id}/action', { params: { id: c.id }, body: { action } }).catch(
        () => {},
      );
  }
  const media = (video: boolean) => (video ? getCallVideo(isRider) : getCallAudio());
  async function setup(id: string, existingStream?: any, video = false) {
    const stream = existingStream || (await media(video));
    if (!mounted.current) {
      stream.getTracks().forEach((t: any) => t.stop());
      throw new Error('Conversation closed.');
    }
    audio.current = stream;
    if (mounted.current && video) setLocal(stream);
    const pc = makeCallPeer(config.ice_servers, config.ice_transport_policy);
    peer.current = pc;
    stream.getTracks().forEach((t: any) => pc.addTrack(t, stream));
    pc.ontrack = (e: any) => {
      if (mounted.current && e.streams?.[0]) setRemote(e.streams[0]);
    };
    pc.onicecandidate = (e: any) => {
      if (e.candidate)
        void request('post', '/voice/{id}/signals', {
          params: { id },
          body: { kind: 'ice', payload: e.candidate.toJSON() },
        }).catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (!mounted.current) return;
      setStatus(pc.connectionState || 'connecting');
      if (['failed', 'closed'].includes(pc.connectionState)) {
        setError('Connection ended. A configured relay may be needed on this network.');
        void end();
      }
    };
    return pc;
  }
  async function signals() {
    const c = current.current;
    if (!c || !peer.current || polling.current) return;
    polling.current = true;
    try {
      const data = await request('get', '/voice/{id}/signals', { params: { id: c.id } });
      if (current.current?.id !== c.id || !peer.current) return;
      if (data.status === 'ENDED') {
        stop();
        change(null);
        return;
      }
      for (const signal of data.signals) {
        if (seen.current.has(signal.id)) continue;
        const pc = peer.current;
        if (!pc) break;
        if (signal.kind === 'offer' && !offerHandled.current) {
          await pc.setRemoteDescription(callDescription(signal.payload));
          offerHandled.current = true;
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await request('post', '/voice/{id}/signals', {
            params: { id: c.id },
            body: { kind: 'answer', payload: { type: 'answer', sdp: answer.sdp } },
          });
        } else if (signal.kind === 'answer' && !offerHandled.current) {
          await pc.setRemoteDescription(callDescription(signal.payload));
          offerHandled.current = true;
        } else if (signal.kind === 'ice') {
          if (pc.remoteDescription) await pc.addIceCandidate(callCandidate(signal.payload));
          else pendingIce.current.push(signal.payload);
        }
        seen.current.add(signal.id);
        if (pc.remoteDescription && pendingIce.current.length) {
          for (const ice of pendingIce.current) await pc.addIceCandidate(callCandidate(ice));
          pendingIce.current = [];
        }
      }
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
      stop();
      change(null);
    } finally {
      polling.current = false;
    }
  }
  useEffect(() => {
    mounted.current = true;
    void request('get', '/voice/config')
      .then(setConfig)
      .catch((e) => setError(e.message));
    const tick = async () => {
      try {
        const active = await request('get', activePath as any, {
          params: { id: subject },
        });
        if (!mounted.current) return;
        if (active) {
          if (current.current?.id !== active.id) {
            stop();
            change(active);
          } else change(active);
          await signals();
        } else if (current.current) {
          stop();
          change(null);
        }
      } catch (e) {
        if (mounted.current) {
          setError((e as Error).message);
          stop();
          change(null);
        }
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 2000);
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && peer.current) void end();
    });
    return () => {
      mounted.current = false;
      clearInterval(timer);
      app.remove();
      const c = current.current;
      const wasConnected = !!audio.current;
      stop();
      current.current = null;
      if (c && wasConnected)
        void request('post', '/voice/{id}/action', {
          params: { id: c.id },
          body: { action: 'end' },
        }).catch(() => {});
    };
  }, [subject]);
  async function start(video: boolean) {
    setBusy(true);
    setError('');
    try {
      const stream = await media(video);
      audio.current = stream;
      if (video) setLocal(stream);
      const result: any = deliveryId
        ? await request('post', '/deliveries/{id}/call', {
            params: { id: deliveryId },
            body: { video },
          })
        : await request('post', '/conversations/{id}/call', {
            params: { id: subject },
          });
      change({ id: result.id, caller_id: userId, status: 'RINGING', video });
      const pc = await setup(result.id, stream, video),
        offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await request('post', '/voice/{id}/signals', {
        params: { id: result.id },
        body: { kind: 'offer', payload: { type: 'offer', sdp: offer.sdp } },
      });
      setStatus('Calling…');
    } catch (e) {
      setError((e as Error).message);
      await end();
    } finally {
      setBusy(false);
    }
  }
  async function accept() {
    if (!call) return;
    setBusy(true);
    setError('');
    try {
      await setup(call.id, undefined, !!call.video);
      await request('post', '/voice/{id}/action', {
        params: { id: call.id },
        body: { action: 'accept' },
      });
      change({ ...call, status: 'ACCEPTED' });
      await signals();
    } catch (e) {
      setError((e as Error).message);
      await end();
    } finally {
      setBusy(false);
    }
  }
  if (!config?.enabled) return null;
  const incoming = call && call.caller_id !== userId && call.status === 'RINGING';
  const video = !!call?.video;
  return (
    <View style={s.locationBox}>
      <Text style={s.bold}>
        {deliveryId ? (isRider ? 'Call your customer' : 'Call your rider') : 'Private voice call'}
      </Text>
      <Text style={s.fine}>
        {deliveryId
          ? isRider
            ? 'Show the customer their goods on video before you hand over, or call if you can’t find them. '
            : 'See your goods on video before you accept them, or check who is at your door. '
          : ''}
        {config.notice} Your camera and microphone start only after you start or accept. Leaving the
        app ends the call.
      </Text>
      {!!error && <Text style={s.fine}>{error}</Text>}
      {!call ? (
        <>
          {!!deliveryId && (
            <Button
              title={isRider ? 'Video call: show the goods' : 'Video call my rider'}
              disabled={busy}
              onPress={() => void start(true)}
            />
          )}
          <Button
            secondary
            title={deliveryId ? 'Voice call only' : 'Start voice call'}
            disabled={busy}
            onPress={() => void start(false)}
          />
        </>
      ) : (
        <>
          <Text style={s.body}>
            {incoming
              ? `Incoming ${video ? 'video' : 'voice'} call`
              : status || call.status.toLowerCase()}
          </Text>
          {video && (remote || local) && (
            <View style={{ gap: 6 }}>
              {remote ? (
                <CallVideo stream={remote} />
              ) : (
                <Text style={s.fine}>Waiting for the other side’s camera…</Text>
              )}
              {local && !cameraOff && <CallVideo stream={local} small mirror={!isRider} />}
            </View>
          )}
          {incoming ? (
            <>
              <Button
                title={video ? 'Accept & turn on camera' : 'Accept & enable microphone'}
                disabled={busy}
                onPress={() => void accept()}
              />
              <Button
                secondary
                title="Decline call"
                disabled={busy}
                onPress={() => void end('decline')}
              />
            </>
          ) : (
            <>
              <Button
                secondary
                title={muted ? 'Unmute microphone' : 'Mute microphone'}
                disabled={busy || !audio.current}
                onPress={() => {
                  const next = !muted;
                  audio.current?.getAudioTracks().forEach((t: any) => {
                    t.enabled = !next;
                  });
                  setMuted(next);
                }}
              />
              {video && (
                <>
                  <Button
                    secondary
                    title={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                    disabled={busy || !audio.current}
                    onPress={() => {
                      const next = !cameraOff;
                      audio.current?.getVideoTracks?.().forEach((t: any) => {
                        t.enabled = !next;
                      });
                      setCameraOff(next);
                    }}
                  />
                  <Button
                    secondary
                    title="Switch camera"
                    disabled={busy || !audio.current || cameraOff}
                    onPress={() => switchCamera(audio.current)}
                  />
                </>
              )}
              <Button secondary title="End call" onPress={() => void end()} />
            </>
          )}
        </>
      )}
      {remote && !video && <CallAudio stream={remote} />}
    </View>
  );
}
