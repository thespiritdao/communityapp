// src/features/conference/hooks/useConferenceRoom.ts
//
// Core hook for joining and participating in a LiveKit conference room.
// Handles token fetch, LiveKit connection state, and participant lifecycle.
// The LiveKit Room object manages all WebRTC internally — no manual
// offer/answer/ICE needed (unlike the 1:1 useVideoCall hook).

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Room,
  RoomEvent,
  RemoteParticipant,
  LocalParticipant,
  Participant,
  Track,
  ConnectionState,
  VideoPresets,
  createLocalTracks,
  type LocalTrack,
} from 'livekit-client';
import {
  getJoinToken,
  leaveRoom,
  startRoom,
  subscribeToParticipants,
} from '../services/conferenceService';
import type {
  ConferenceRoom,
  ConferenceParticipant,
  ParticipantRole,
  TokenResponse,
} from '../types/conference';

export interface UseConferenceRoomOptions {
  room: ConferenceRoom;
  walletAddress: string;
  /** Requested role — server will override to 'host' if you are the host wallet */
  requestedRole?: ParticipantRole;
  onMeetingEnded?: () => void;
}

export interface UseConferenceRoomReturn {
  // Connection
  connectionState: ConnectionState;
  isConnecting: boolean;
  isConnected: boolean;
  error: string | null;

  // LiveKit objects
  livekitRoom: Room | null;
  localParticipant: LocalParticipant | null;
  remoteParticipants: RemoteParticipant[];
  dominantSpeaker: Participant | null;

  // Granted role (server may upgrade/downgrade the requested role)
  role: ParticipantRole;
  canPublish: boolean;

  // DB participants (for host panel / raise-hand queue)
  dbParticipants: ConferenceParticipant[];

  // Media controls
  isAudioMuted: boolean;
  isVideoOff: boolean;
  toggleAudio: () => Promise<void>;
  toggleVideo: () => Promise<void>;

  // Room actions
  join: () => Promise<void>;
  leave: () => Promise<void>;
  /** Server-assigned wallet identity (from JWT, may differ from EVM address) */
  identity: string;
}

export function useConferenceRoom({
  room,
  walletAddress,
  requestedRole = 'attendee',
  onMeetingEnded,
}: UseConferenceRoomOptions): UseConferenceRoomReturn {
  const [connectionState, setConnectionState] = useState<ConnectionState>(ConnectionState.Disconnected);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [livekitRoom, setLivekitRoom] = useState<Room | null>(null);
  const [localParticipant, setLocalParticipant] = useState<LocalParticipant | null>(null);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([]);
  const [dominantSpeaker, setDominantSpeaker] = useState<Participant | null>(null);

  const [role, setRole] = useState<ParticipantRole>(requestedRole);
  const [canPublish, setCanPublish] = useState(false);

  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);

  const [dbParticipants, setDbParticipants] = useState<ConferenceParticipant[]>([]);

  const livekitRoomRef = useRef<Room | null>(null);
  const tokenRef = useRef<TokenResponse | null>(null);
  const onMeetingEndedRef = useRef(onMeetingEnded);
  // Server-assigned identity (wallet from JWT, not EVM address from CDP hook).
  // Set after token fetch; used for leave() so it matches what the server recorded.
  const identityRef = useRef<string>(walletAddress);
  const [identity, setIdentity] = useState<string>(walletAddress);
  useEffect(() => { onMeetingEndedRef.current = onMeetingEnded; }, [onMeetingEnded]);

  // Stable refs for join() so it never changes identity due to prop changes
  const roomRef = useRef(room);
  const walletAddressRef = useRef(walletAddress);
  const requestedRoleRef = useRef(requestedRole);
  useEffect(() => { roomRef.current = room; }, [room]);
  useEffect(() => { walletAddressRef.current = walletAddress; }, [walletAddress]);
  useEffect(() => { requestedRoleRef.current = requestedRole; }, [requestedRole]);

  // ── DB participant subscription ──────────────────────────────────────────
  // room.id is a stable primitive — subscribe once on mount.
  const roomId = room.id;
  useEffect(() => {
    const unsub = subscribeToParticipants(roomId, setDbParticipants);
    return unsub;
  }, [roomId]);

  // ── Sync remote participants from LiveKit room ────────────────────────────
  const syncRemoteParticipants = useCallback((lkRoom: Room) => {
    setRemoteParticipants(Array.from(lkRoom.remoteParticipants.values()));
  }, []);

  // ── Join ─────────────────────────────────────────────────────────────────
  const join = useCallback(async () => {
    if (isConnecting || connectionState === ConnectionState.Connected) return;
    setIsConnecting(true);
    setError(null);

    // Read current values from refs so this callback never needs to be
    // recreated when room/walletAddress/requestedRole change identity.
    const currentRoom = roomRef.current;
    const currentWallet = walletAddressRef.current;
    const currentRole = requestedRoleRef.current;

    try {
      // 1. Fetch LiveKit token from our API
      const tokenResponse = await getJoinToken(currentRoom.room_name, currentWallet, currentRole);
      tokenRef.current = tokenResponse;
      setRole(tokenResponse.role);
      setCanPublish(tokenResponse.canPublish);
      // Use the server-assigned identity (JWT wallet) as the canonical identity
      const serverIdentity = tokenResponse.identity ?? currentWallet;
      identityRef.current = serverIdentity;
      setIdentity(serverIdentity);

      // 2. Create LiveKit Room instance
      const lkRoom = new Room({
        adaptiveStream: true,
        dynacast: true,          // simulcast — sends multiple quality layers
        publishDefaults: {
          simulcast: true,
          videoSimulcastLayers: [
            VideoPresets.h180,
            VideoPresets.h360,
            VideoPresets.h720,
          ],
        },
      });
      livekitRoomRef.current = lkRoom;
      setLivekitRoom(lkRoom);

      // 3. Wire up LiveKit events
      lkRoom
        .on(RoomEvent.ConnectionStateChanged, (state: ConnectionState) => {
          setConnectionState(state);
          if (state === ConnectionState.Connected) {
            setLocalParticipant(lkRoom.localParticipant);
            syncRemoteParticipants(lkRoom);
          }
        })
        .on(RoomEvent.ParticipantConnected, () => syncRemoteParticipants(lkRoom))
        .on(RoomEvent.ParticipantDisconnected, () => syncRemoteParticipants(lkRoom))
        .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
          // Dominant speaker = first non-local speaker, or local if they're the only one
          const remote = speakers.find(s => s !== lkRoom.localParticipant);
          setDominantSpeaker(remote ?? speakers[0] ?? null);
        })
        .on(RoomEvent.TrackSubscribed, () => syncRemoteParticipants(lkRoom))
        .on(RoomEvent.TrackUnsubscribed, () => syncRemoteParticipants(lkRoom))
        .on(RoomEvent.Disconnected, () => {
          setConnectionState(ConnectionState.Disconnected);
          setRemoteParticipants([]);
          setDominantSpeaker(null);
          // Do NOT call onMeetingEnded here — LiveKit fires Disconnected during
          // SFU renegotiation (e.g. when a second participant joins), which
          // would incorrectly unmount the overlay and close the peer connection.
          // onMeetingEnded is only called by explicit leave() or host metadata.
        })
        .on(RoomEvent.RoomMetadataChanged, (metadata: string) => {
          // Host sets metadata to 'ended' when ending the meeting
          try {
            const parsed = JSON.parse(metadata);
            if (parsed?.status === 'ended') onMeetingEndedRef.current?.();
          } catch { /* ignore malformed metadata */ }
        })
        // Local participant permission changes (host promotes/demotes)
        .on(RoomEvent.LocalTrackPublished, () => {
          setCanPublish(true);
        });

      // 4. Connect to LiveKit
      await lkRoom.connect(tokenResponse.wsUrl, tokenResponse.token);

      // 5. Publish local tracks if permitted
      if (tokenResponse.canPublish) {
        // A missing or blocked camera/mic must not stop anyone joining
        // (and, for the host, must not stop the room going live).
        // Try camera + mic, then mic only, then join as a listener.
        let tracks: LocalTrack[] = [];
        try {
          tracks = (await createLocalTracks({ audio: true, video: true })) as LocalTrack[];
        } catch (e) {
          console.warn('Camera + mic unavailable, trying mic only', e);
          try {
            tracks = (await createLocalTracks({ audio: true, video: false })) as LocalTrack[];
          } catch (e2) {
            console.warn('Mic unavailable, joining without camera or mic', e2);
          }
        }
        let hasAudio = false;
        let hasVideo = false;
        for (const track of tracks) {
          try {
            await lkRoom.localParticipant.publishTrack(track);
            if (track.kind === Track.Kind.Audio) hasAudio = true;
            if (track.kind === Track.Kind.Video) hasVideo = true;
          } catch (e) {
            console.warn('Could not publish local track', e);
            track.stop();
          }
        }
        setIsAudioMuted(!hasAudio);
        setIsVideoOff(!hasVideo);
      }

      // 6. If host is starting the meeting, mark room as live
      if (tokenResponse.role === 'host' && currentRoom.status === 'scheduled') {
        await startRoom(currentRoom.id);
      }

    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to join room';
      console.error('❌ Conference join error:', err);
      setError(msg);
      livekitRoomRef.current?.disconnect();
      livekitRoomRef.current = null;
      setLivekitRoom(null);
    } finally {
      setIsConnecting(false);
    }
  }, [isConnecting, connectionState, syncRemoteParticipants]);

  // ── Leave ────────────────────────────────────────────────────────────────
  const leave = useCallback(async () => {
    const lkRoom = livekitRoomRef.current;
    if (lkRoom) {
      lkRoom.disconnect();
      livekitRoomRef.current = null;
      setLivekitRoom(null);
    }
    await leaveRoom(roomRef.current.id, identityRef.current).catch(console.error);
    setConnectionState(ConnectionState.Disconnected);
    setRemoteParticipants([]);
    setDominantSpeaker(null);
  }, []);

  // ── Media controls ───────────────────────────────────────────────────────
  const toggleAudio = useCallback(async () => {
    const lkRoom = livekitRoomRef.current;
    if (!lkRoom) return;
    const lp = lkRoom.localParticipant;
    try {
      // Turning on with no track asks for the mic again, so this doubles as a retry.
      await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled);
    } catch (e) {
      console.warn('Microphone unavailable', e);
    }
    setIsAudioMuted(!lp.isMicrophoneEnabled);
  }, []);

  const toggleVideo = useCallback(async () => {
    const lkRoom = livekitRoomRef.current;
    if (!lkRoom) return;
    const lp = lkRoom.localParticipant;
    try {
      await lp.setCameraEnabled(!lp.isCameraEnabled);
    } catch (e) {
      console.warn('Camera unavailable', e);
    }
    setIsVideoOff(!lp.isCameraEnabled);
  }, []);

  // ── Cleanup on unmount ───────────────────────────────────────────────────
  // Also mark the participant as left in DB so the room doesn't stay "live"
  // with ghost participants when the user closes the tab/window.
  useEffect(() => {
    return () => {
      livekitRoomRef.current?.disconnect();
      livekitRoomRef.current = null;
      // Fire-and-forget DB cleanup — best effort on unmount
      leaveRoom(roomRef.current.id, identityRef.current).catch(() => {});
    };
  }, []);

  return {
    connectionState,
    isConnecting,
    isConnected: connectionState === ConnectionState.Connected,
    error,
    livekitRoom,
    localParticipant,
    remoteParticipants,
    dominantSpeaker,
    role,
    canPublish,
    dbParticipants,
    isAudioMuted,
    isVideoOff,
    toggleAudio,
    toggleVideo,
    join,
    leave,
    identity,
  };
}
