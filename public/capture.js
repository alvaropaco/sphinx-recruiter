class InterviewCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(Math.round(sampleRate * 0.8));
    this.offset = 0;
    this.capturing = false;
    this.targetRate = sampleRate;
    this.phase = 0;
    this.accumulator = 0;
    this.inputCount = 0;
    this.cutoffFrame = Infinity;
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'configure' && data.rate === 16000 && data.size === 32000) {
        this.targetRate = data.rate;
        this.samples = new Int16Array(data.size);
      }
      if (data === 'start') this.capturing = true;
      if (data?.type === 'deadline') this.cutoffFrame = Math.ceil(data.time * sampleRate);
      if (data === 'pause') {
        this.capturing = false;
        this.flush();
      }
      if (data === 'stop') {
        this.capturing = false;
        this.flush();
        this.port.postMessage({ type: 'stopped' });
      }
    };
  }

  flush() {
    if (this.offset === 0) return;
    const buffer = this.samples.slice(0, this.offset).buffer;
    this.port.postMessage({ type: 'chunk', buffer }, [buffer]);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || !this.capturing) return true;
    const count = Math.min(input.length, Math.max(0, this.cutoffFrame - currentFrame));
    for (let index = 0; index < count; index++) {
      this.accumulator += input[index];
      this.inputCount++;
      this.phase += this.targetRate;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      const value = this.accumulator / this.inputCount;
      this.accumulator = 0;
      this.inputCount = 0;
      const bounded = Math.max(-1, Math.min(1, value));
      this.samples[this.offset++] = bounded * (bounded < 0 ? 32768 : 32767);
      if (this.offset === this.samples.length) this.flush();
    }
    if (count < input.length) {
      this.capturing = false;
      this.flush();
    }
    return true;
  }
}

registerProcessor('interview-capture', InterviewCapture);
