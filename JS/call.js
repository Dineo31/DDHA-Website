const Call = {
  room: null,
  tiles: new Map(),
  audioOnly: false,
  note: '',
  emit: () => {},

  async join({ url, token, onChange, onDisconnected }) {
    const LK = window.LivekitClient;
    const room = new LK.Room({
      adaptiveStream: true,
      dynacast: true,
      // Low-resolution defaults to suit weak connections
      videoCaptureDefaults: { resolution: LK.VideoPresets.h360.resolution },
      publishDefaults: {
        simulcast: true,
        videoEncoding: { maxBitrate: 350000, maxFramerate: 15 }
      }
    });
    this.room = room;
    this.tiles = new Map();
    this.audioOnly = false;
    this.note = '';
    const refresh = () => onChange(this.snapshot());
    this.emit = refresh;

    room
      .on(LK.RoomEvent.ParticipantConnected, refresh)
      .on(LK.RoomEvent.ParticipantDisconnected, refresh)
      .on(LK.RoomEvent.TrackMuted, refresh)
      .on(LK.RoomEvent.TrackUnmuted, refresh)
      .on(LK.RoomEvent.LocalTrackPublished, refresh)
      .on(LK.RoomEvent.LocalTrackUnpublished, refresh)
      .on(LK.RoomEvent.TrackUnpublished, refresh)
      .on(LK.RoomEvent.ActiveSpeakersChanged, refresh)
      .on(LK.RoomEvent.ConnectionStateChanged, refresh)
      .on(LK.RoomEvent.AudioPlaybackStatusChanged, refresh)
      .on(LK.RoomEvent.RecordingStatusChanged, refresh)
      .on(LK.RoomEvent.TrackPublished, (pub) => {
        if (this.audioOnly && pub.kind === 'video') pub.setSubscribed(false);
        refresh();
      })
      .on(LK.RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        if (participant === room.localParticipant &&
            (quality === 'poor' || quality === 'lost') && !this.audioOnly) {
          this.setAudioOnly(true, true);
        }
        refresh();
      })
      .on(LK.RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === 'audio') document.body.appendChild(track.attach());
        refresh();
      })
      .on(LK.RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind === 'audio') track.detach().forEach((el) => el.remove());
        refresh();
      })
      .on(LK.RoomEvent.Disconnected, () => {
        refresh();
        if (onDisconnected) onDisconnected();
      });

    // Must run inside the tap that started the join (browser audio rules)
    room.startAudio().catch(() => {});

    await room.connect(url, token);
    this.keepAwake();

    let micBlocked = false;
    try {
      await room.localParticipant.setMicrophoneEnabled(true);
    } catch {
      micBlocked = true;
    }
    refresh();
    return { micBlocked };
  },

  snapshot() {
    const room = this.room;
    const lp = room.localParticipant;
    const everyone = [lp, ...room.remoteParticipants.values()];
    return {
      state: room.state,
      quality: lp.connectionQuality,
      canPlayAudio: room.canPlaybackAudio,
      micOn: lp.isMicrophoneEnabled,
      recording: room.isRecording,
      camOn: lp.isCameraEnabled,
      audioOnly: this.audioOnly,
      note: this.note,
      participants: everyone.map((p) => {
        let host = false;
        try { host = JSON.parse(p.metadata || '{}').role === 'host'; } catch {}
        return {
          name: p.name || 'Participant',
          you: p === lp,
          host,
          muted: !p.isMicrophoneEnabled,
          speaking: p.isSpeaking
        };
      })
    };
  },

  // Show a tile for every camera that is currently on
  syncVideos(container) {
    if (!container || !this.room) return;
    const room = this.room;
    const wanted = new Map();
    const everyone = [room.localParticipant, ...room.remoteParticipants.values()];
    for (const p of everyone) {
      for (const pub of p.videoTrackPublications.values()) {
        if (pub.source !== 'camera') continue;
        const visible = pub.track && !pub.isMuted &&
          (p === room.localParticipant || pub.isSubscribed);
        if (visible) wanted.set(pub.trackSid, { pub, name: p.name || 'Participant' });
      }
    }

    for (const [sid, t] of this.tiles) {
      const w = wanted.get(sid);
      if (!w || w.pub.track !== t.pub.track) {
        try { t.pub.track?.detach(t.video); } catch {}
        t.tile.remove();
        this.tiles.delete(sid);
      }
    }

    for (const [sid, w] of wanted) {
      if (this.tiles.has(sid)) continue;
      const video = document.createElement('video');
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;
      w.pub.track.attach(video);

      const tile = document.createElement('div');
      tile.className = 'vtile';
      const label = document.createElement('span');
      label.textContent = w.name;
      tile.append(video, label);
      container.append(tile);
      this.tiles.set(sid, { tile, video, pub: w.pub });
    }
  },

  render(snap, ui) {
    const LABEL = {
      connecting: 'Connecting…',
      connected: 'Connected',
      reconnecting: 'Reconnecting…',
      disconnected: 'Disconnected'
    };
    const QUALITY = { excellent: 'excellent', good: 'good', poor: 'weak', lost: 'lost' };

    let stateText = LABEL[snap.state] || snap.state;
    if (snap.state === 'connected' && QUALITY[snap.quality]) {
      stateText += ' · connection: ' + QUALITY[snap.quality];
    }
    ui.state.textContent = stateText;

    ui.mic.textContent = snap.micOn ? 'Mute' : 'Unmute';
    ui.sound.hidden = snap.canPlayAudio;
    if (ui.cam) {
      ui.cam.textContent = snap.camOn ? 'Camera off' : 'Camera on';
      ui.cam.disabled = snap.audioOnly;
    }
    if (ui.data) {
      ui.data.textContent = snap.audioOnly ? 'Allow video again' : 'Audio-only mode';
    }
    if (ui.note) ui.note.textContent = snap.note;
    if (ui.rec) ui.rec.hidden = !snap.recording;

    ui.list.replaceChildren();
    for (const p of snap.participants) {
      const row = document.createElement('div');
      row.className = 'item';
      row.textContent =
        p.name + (p.you ? ' (you)' : '') + (p.host ? ' · Agency host' : '') +
        (p.muted ? ' · 🔇 muted' : ' · 🎙️') + (p.speaking ? ' · speaking' : '');
      ui.list.append(row);
    }

    this.syncVideos(ui.videos);
  },

  async toggleMic() {
    const lp = this.room.localParticipant;
    await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled);
  },

  // Camera is only ever switched on by the person tapping the button
  async toggleCamera() {
    const lp = this.room.localParticipant;
    await lp.setCameraEnabled(!lp.isCameraEnabled);
    this.emit();
  },

  // Audio-only: own camera off, and other people's video is not downloaded
  async setAudioOnly(on, auto = false) {
    this.audioOnly = on;
    this.note = on && auto
      ? 'Weak connection: video was paused to keep your voice clear.'
      : '';
    const room = this.room;
    if (on) {
      try { await room.localParticipant.setCameraEnabled(false); } catch {}
    }
    for (const p of room.remoteParticipants.values()) {
      for (const pub of p.videoTrackPublications.values()) pub.setSubscribed(!on);
    }
    this.emit();
  },

    // Keep the phone screen on during the call (where the browser supports it)
  async keepAwake() {
    if (!('wakeLock' in navigator)) return;
    const acquire = async () => {
      try { this.wake = await navigator.wakeLock.request('screen'); } catch {}
    };
    await acquire();
    if (!this.wakeBound) {
      this.wakeBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.room &&
            this.room.state === 'connected') acquire();
      });
    }
  },

  startAudio() { return this.room.startAudio(); },

    leave() {
    if (this.wake) { try { this.wake.release(); } catch {} }
    if (this.room) this.room.disconnect();
    }
};
