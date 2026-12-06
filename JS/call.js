const Call = {
  room: null,

  async join({ url, token, onChange, onDisconnected }) {
    const LK = window.LivekitClient;
    const room = new LK.Room({ adaptiveStream: true, dynacast: true });
    this.room = room;
    const refresh = () => onChange(this.snapshot());

    room
      .on(LK.RoomEvent.ParticipantConnected, refresh)
      .on(LK.RoomEvent.ParticipantDisconnected, refresh)
      .on(LK.RoomEvent.TrackMuted, refresh)
      .on(LK.RoomEvent.TrackUnmuted, refresh)
      .on(LK.RoomEvent.LocalTrackPublished, refresh)
      .on(LK.RoomEvent.ActiveSpeakersChanged, refresh)
      .on(LK.RoomEvent.ConnectionStateChanged, refresh)
      .on(LK.RoomEvent.AudioPlaybackStatusChanged, refresh)
      .on(LK.RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === 'audio') document.body.appendChild(track.attach());
        refresh();
      })
      .on(LK.RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((el) => el.remove());
        refresh();
      })
      .on(LK.RoomEvent.Disconnected, () => {
        refresh();
        if (onDisconnected) onDisconnected();
      });

    // Must run inside the tap that started the join (browser audio rules)
    room.startAudio().catch(() => {});

    await room.connect(url, token);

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
    const everyone = [room.localParticipant, ...room.remoteParticipants.values()];
    return {
      state: room.state,
      canPlayAudio: room.canPlaybackAudio,
      micOn: room.localParticipant.isMicrophoneEnabled,
      participants: everyone.map((p) => {
        let host = false;
        try { host = JSON.parse(p.metadata || '{}').role === 'host'; } catch {}
        return {
          name: p.name || 'Participant',
          you: p === room.localParticipant,
          host,
          muted: !p.isMicrophoneEnabled,
          speaking: p.isSpeaking
        };
      })
    };
  },

  render(snap, ui) {
    const LABEL = {
      connecting: 'Connecting…',
      connected: 'Connected',
      reconnecting: 'Reconnecting…',
      disconnected: 'Disconnected'
    };
    ui.state.textContent = LABEL[snap.state] || snap.state;
    ui.mic.textContent = snap.micOn ? 'Mute' : 'Unmute';
    ui.sound.hidden = snap.canPlayAudio;
    ui.list.replaceChildren();
    for (const p of snap.participants) {
      const row = document.createElement('div');
      row.className = 'item';
      row.textContent =
        p.name + (p.you ? ' (you)' : '') + (p.host ? ' · Agency host' : '') +
        (p.muted ? ' · 🔇 muted' : ' · 🎙️') + (p.speaking ? ' · speaking' : '');
      ui.list.append(row);
    }
  },

  async toggleMic() {
    const lp = this.room.localParticipant;
    await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled);
  },

  startAudio() { return this.room.startAudio(); },

  leave() { if (this.room) this.room.disconnect(); }
};
