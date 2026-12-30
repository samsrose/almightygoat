// Retro 8-bit chiptune Web Audio synthesizer for Minicraft+ Skyward
// Crunchy pickaxe clinks, wood chops, sword swishes, item blips, ladder clacks,
// boss roars, quest fanfares, plus toggleable Overworld/Cave/Sky/Boss chiptune music!

export type SfxKind =
  | 'chop'
  | 'mine'
  | 'swing'
  | 'hit'
  | 'hurt'
  | 'pickup'
  | 'craft'
  | 'place'
  | 'ladder'
  | 'arrow'
  | 'chest'
  | 'boss_roar'
  | 'quest'
  | 'eat'
  | 'click'

export type MusicTheme = 'overworld' | 'cave' | 'sky' | 'boss'

const MELODIES: Record<MusicTheme, number[]> = {
  overworld: [
    120, 240, 280, 0, 180, 0, 190, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  sky: [
    659, 784, 988, 1047, 988, 784, 880, 659, 784, 988, 1175, 1047, 988, 784, 0, 0,
  ],
  cave: [
    220, 0, 261, 247, 220, 0, 196, 0, 220, 293, 261, 220, 196, 174, 165, 0,
  ],
  boss: [
    330, 330, 392, 440, 330, 311, 293, 261, 330, 392, 494, 440, 392, 349, 330, 247,
  ],
}

class RetroAudioEngine {
  private ctx: AudioContext | null = null
  private muted = false
  private musicEnabled = true
  private musicTheme: MusicTheme = 'overworld'
  private musicStep = 0
  private musicTimer: ReturnType<typeof setInterval> | null = null

  unlock(): void {
    if (typeof window === 'undefined') return
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      if (!AC) return
      this.ctx = new AC()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    this.ensureMusicLoop()
  }

  setMuted(muted: boolean): void {
    this.muted = muted
  }

  isMuted(): boolean {
    return this.muted
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled
    if (!enabled && this.musicTimer) {
      clearInterval(this.musicTimer)
      this.musicTimer = null
    } else if (enabled) {
      this.ensureMusicLoop()
    }
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled
  }

  setMusicTheme(theme: MusicTheme): void {
    if (this.musicTheme !== theme) {
      this.musicTheme = theme
      this.musicStep = 0
    }
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainVal: number,
    delay = 0,
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return
    const now = this.ctx.currentTime + delay
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(Math.max(40, freq), now)
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        now + duration,
      )
    }
    gain.gain.setValueAtTime(gainVal, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    osc.connect(gain)
    gain.connect(this.ctx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.01)
  }

  private noise(duration: number, gainVal: number, filterFreq = 1200): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return
    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * duration))
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = filterFreq
    const gain = this.ctx.createGain()
    const now = this.ctx.currentTime
    gain.gain.setValueAtTime(gainVal, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.ctx.destination)
    src.start(now)
  }

  play(sfx: SfxKind): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return
    switch (sfx) {
      case 'chop':
        this.tone(180, 95, 0.07, 'square', 0.1)
        this.noise(0.05, 0.08, 700)
        break
      case 'mine':
        this.tone(920, 420, 0.06, 'square', 0.09)
        this.tone(1320, 880, 0.05, 'triangle', 0.06, 0.02)
        break
      case 'swing':
        this.noise(0.07, 0.08, 1800)
        this.tone(440, 210, 0.06, 'triangle', 0.07)
        break
      case 'hit':
        this.tone(190, 70, 0.09, 'sawtooth', 0.13)
        this.noise(0.06, 0.1, 600)
        break
      case 'hurt':
        this.tone(240, 95, 0.15, 'sawtooth', 0.14)
        this.tone(180, 80, 0.12, 'square', 0.1, 0.05)
        break
      case 'pickup':
        this.tone(620, 940, 0.07, 'square', 0.08)
        break
      case 'craft':
        this.tone(523, 523, 0.06, 'square', 0.08)
        this.tone(659, 659, 0.06, 'square', 0.08, 0.06)
        this.tone(784, 1047, 0.12, 'square', 0.09, 0.12)
        break
      case 'place':
        this.tone(260, 190, 0.06, 'triangle', 0.1)
        break
      case 'ladder':
        this.tone(330, 440, 0.05, 'square', 0.08)
        this.tone(440, 587, 0.07, 'square', 0.08, 0.05)
        break
      case 'arrow':
        this.tone(720, 320, 0.08, 'triangle', 0.08)
        break
      case 'chest':
        this.tone(220, 310, 0.08, 'square', 0.08)
        this.tone(310, 250, 0.08, 'triangle', 0.07, 0.07)
        break
      case 'boss_roar':
        this.tone(140, 58, 0.38, 'sawtooth', 0.18)
        this.tone(105, 48, 0.42, 'square', 0.14, 0.06)
        this.noise(0.32, 0.14, 340)
        break
      case 'quest':
        this.tone(523, 523, 0.08, 'square', 0.1)
        this.tone(659, 659, 0.08, 'square', 0.1, 0.08)
        this.tone(784, 784, 0.08, 'square', 0.1, 0.16)
        this.tone(1047, 1047, 0.22, 'square', 0.11, 0.24)
        break
      case 'eat':
        this.tone(320, 420, 0.05, 'triangle', 0.08)
        this.tone(420, 520, 0.06, 'triangle', 0.08, 0.06)
        break
      case 'click':
        this.tone(640, 480, 0.03, 'square', 0.05)
        break
    }
  }

  private ensureMusicLoop(): void {
    if (this.musicTimer || !this.musicEnabled || typeof window === 'undefined') {
      return
    }
    this.musicTimer = setInterval(() => {
      if (
        this.muted ||
        !this.musicEnabled ||
        !this.ctx ||
        this.ctx.state !== 'running'
      ) {
        return
      }
      const notes = MELODIES[this.musicTheme]
      const note = notes[this.musicStep % notes.length]
      const bass = notes[(this.musicStep + 4) % notes.length]
      this.musicStep++
      if (note > 0) {
        const oscType: OscillatorType =
          this.musicTheme === 'cave' ? 'triangle' : 'square'
        this.tone(note, note, 0.16, oscType, 0.022)
      }
      if (bass > 0 && this.musicStep % 2 === 0) {
        this.tone(bass / 2, bass / 2, 0.2, 'triangle', 0.026)
      }
    }, 240)
  }
}

export const audio = new RetroAudioEngine()
