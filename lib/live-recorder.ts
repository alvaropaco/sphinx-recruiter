import { loadChunks, removeChunk, saveChunk, type Chunk } from './audio-queue';

// One recorder per oral answer. Chunks are persisted before upload and removed only
// after the server confirms receipt, so a transient disconnect can be retried.
export class LiveRecorder {
  private stream?: MediaStream;
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private gain?: GainNode;
  private readonly segment = crypto.randomUUID();
  private part = 0;
  private readonly pending = new Set<Promise<void>>();
  private readonly memory = new Map<string, Chunk>();
  private sending?: Promise<void>;
  private stopped?: () => void;
  private closing?: Promise<void>;
  private readonly scope: string;

  constructor(private invite: string, private id: string, private stage: number,
    private deadline: number, private offset: number, private report: (message: string) => void) {
    this.scope = 'live-recording:' + id + ':' + stage;
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
      this.context = new AudioContext();
      await this.context.audioWorklet.addModule('/capture.js');
      await this.context.resume();
      if (this.deadline <= Date.now() + this.offset) throw new Error('prazo');
      const source = this.context.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.context, 'interview-capture');
      this.gain = this.context.createGain();
      this.gain.gain.value = 0;
      source.connect(this.node).connect(this.gain).connect(this.context.destination);
      this.node.port.onmessage = ({ data }) => {
        if (data.type === 'stopped') { this.stopped?.(); return; }
        if (data.type !== 'chunk') return;
        const part = this.part++;
        const item: Chunk = { key: this.scope + ':' + this.segment + ':' + part, scope: this.scope,
          stage: this.stage, segment: this.segment, part, rate: this.context!.sampleRate,
          data: data.buffer, createdAt: Date.now() };
        this.memory.set(item.key, item);
        const saving = saveChunk(item).then(() => {}).catch(() => {
          this.report('Não foi possível guardar o áudio neste dispositivo. Verifique o armazenamento.');
        });
        this.pending.add(saving);
        void saving.finally(() => { this.pending.delete(saving); void this.flush().catch(() => {}); });
      };
      this.node.onprocessorerror = () => {
        this.report('A gravação foi interrompida. Reconecte à sala para continuar.');
      };
      this.stream.getAudioTracks().forEach(track => { track.onended = () => {
        this.report('O microfone foi desconectado. Reconecte à sala para continuar.');
      }; });
      this.node.port.postMessage({ type: 'deadline', time: this.context.currentTime +
        (this.deadline - Date.now() - this.offset) / 1000 });
      this.node.port.postMessage('start');
      void this.flush().catch(() => {});
    } catch (error) { await this.close(); throw error; }
  }

  async flush() {
    if (this.sending) return this.sending;
    this.sending = (async () => {
      const chunks = new Map<string, Chunk>();
      const stored = await loadChunks(this.scope).catch(() => []);
      for (const item of stored) chunks.set(item.key, item);
      for (const item of this.memory.values()) chunks.set(item.key, item);
      for (const item of [...chunks.values()].sort((a, b) => a.createdAt - b.createdAt || a.part - b.part)) {
        const response = await fetch('/api/interview', { method: 'POST', body: item.data, signal: AbortSignal.timeout(5000),
          headers: { 'Content-Type': 'application/octet-stream', 'X-Recording': 'retained', 'X-Interview': this.invite,
            'X-Stage': String(item.stage), 'X-Segment': item.segment, 'X-Part': String(item.part), 'X-Sample-Rate': String(item.rate) } });
        if (!response.ok || !(await response.json()).accepted) throw new Error('envio');
        this.memory.delete(item.key);
        await removeChunk(item.key).catch(() => {});
      }
    })();
    try { await this.sending; } finally { this.sending = undefined; }
  }

  async stop() {
    this.closing ??= this.stopCapture();
    await this.closing;
    // A previous flush may have started before the final chunk was saved.
    if (this.sending) await this.sending.catch(() => {});
    await this.flush();
  }

  private async stopCapture() {
    const node = this.node;
    if (node) {
      await new Promise<void>(resolve => {
        const timer = window.setTimeout(resolve, 1000);
        this.stopped = () => { window.clearTimeout(timer); resolve(); };
        node.port.postMessage('stop');
      });
    }
    await Promise.all([...this.pending]);
    await this.close();
  }

  async close() {
    this.node?.disconnect();
    this.node?.port.close();
    this.gain?.disconnect();
    this.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    if (this.context && this.context.state !== 'closed') await this.context.close().catch(() => {});
    this.node = undefined;
    this.stream = undefined;
  }
}
