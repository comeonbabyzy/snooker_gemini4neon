// =========================================================================
// 2. Web Audio 程序化斯诺克真实音效合成器
// =========================================================================
export class SnookerAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.lastBallHitTime = 0;
  }

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // 酚醛树脂球清脆撞击声
  playBallHit(speed) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastBallHitTime < 0.012) return;
    this.lastBallHitTime = now;

    const gainVal = Math.min(0.65, Math.max(0.03, speed * 0.17));
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2150 + Math.random() * 260, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.028);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(4200 + Math.random() * 400, now);
    osc2.frequency.exponentialRampToValueAtTime(1400, now + 0.016);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.Q.setValueAtTime(1.4, now);

    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.045);
    osc2.stop(now + 0.03);
  }

  // 皮头击打母球声
  playCueStrike(power) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.min(0.6, 0.1 + power * 0.45);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520 + power * 280, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.055);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // 橡胶库边反弹沉闷弹性声
  playCushionHit(speed) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.min(0.42, Math.max(0.02, speed * 0.11));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155 + Math.min(70, speed * 12), now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.085);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  // 球落袋击打皮口与坠网声
  playPocketDrop() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(i === 0 ? 190 : 125, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.11);
      gain.gain.setValueAtTime(i === 0 ? 0.34 : 0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  // 犯规提示低音
  playFoul() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.linearRampToValueAtTime(145, now + 0.22);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }
}

