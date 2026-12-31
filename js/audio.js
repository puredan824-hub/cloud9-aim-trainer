(() => {
  'use strict';

  // 只在玩家手势后开启音频，所有音色由振荡器和一段本地噪声合成。
  class RangeAudio {
    constructor() {
      this.context = null;
      this.muted = false;
    }

    unlock() {
      if (!this.context) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        this.context = new AudioContextClass();
        this.output = this.context.createGain();
        this.output.gain.value = this.muted ? 0 : 0.22;
        this.output.connect(this.context.destination);
        this.noise = this.context.createBuffer(1, Math.ceil(this.context.sampleRate * 0.065), this.context.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    }

    toggle() {
      this.muted = !this.muted;
      this.unlock();
      if (this.context) this.output.gain.setTargetAtTime(this.muted ? 0 : 0.22, this.context.currentTime, 0.015);
      return this.muted;
    }

    tone(time, start, end, duration, volume, wave = 'triangle') {
      const voice = this.context.createOscillator();
      const envelope = this.context.createGain();
      voice.type = wave;
      voice.frequency.setValueAtTime(start, time);
      voice.frequency.exponentialRampToValueAtTime(end, time + duration);
      envelope.gain.setValueAtTime(0.0001, time);
      envelope.gain.exponentialRampToValueAtTime(volume, time + 0.006);
      envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      voice.connect(envelope);
      envelope.connect(this.output);
      voice.start(time);
      voice.stop(time + duration);
    }

    shot(time) {
      const source = this.context.createBufferSource();
      const filter = this.context.createBiquadFilter();
      const envelope = this.context.createGain();
      source.buffer = this.noise;
      filter.type = 'bandpass';
      filter.frequency.value = 950;
      envelope.gain.setValueAtTime(0.31, time);
      envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.052);
      source.connect(filter);
      filter.connect(envelope);
      envelope.connect(this.output);
      source.start(time);
      this.tone(time, 143, 69, 0.06, 0.22);
    }

    play(cue, tier = 1) {
      if (this.muted || !this.context || this.context.state !== 'running') return;
      const t = this.context.currentTime;
      const pitch = 2 ** ((tier - 1) / 12);
      switch (cue) {
        case 'shot': this.shot(t); break;
        case 'hit': this.tone(t, 430 * pitch, 625 * pitch, 0.095, 0.24); break;
        case 'head':
          this.tone(t, 700 * pitch, 1020 * pitch, 0.06, 0.26, 'square');
          this.tone(t + 0.027, 1190 * pitch, 1170 * pitch, 0.095, 0.13, 'sine');
          break;
        case 'gold':
          [660, 880, 1320].forEach((hz, i) => this.tone(t + 0.052 * i, hz * pitch, hz * pitch * 1.004, 0.18, 0.19, 'sine'));
          break;
        case 'decoy':
          this.tone(t, 223, 105, 0.2, 0.24, 'sawtooth');
          this.tone(t + 0.04, 123, 73, 0.14, 0.17);
          break;
        case 'level':
          [520, 784, 1046].forEach((hz, i) => this.tone(t + 0.04 * i, hz, hz, 0.1, 0.14));
          break;
        case 'count': this.tone(t, 880, 845, 0.14, 0.21); break;
        case 'finish':
          [392, 523, 659, 784].forEach((hz, i) => this.tone(t + 0.078 * i, hz, hz, 0.23, 0.19));
          break;
      }
    }
  }

  window.RangeAudio = RangeAudio;
})();
