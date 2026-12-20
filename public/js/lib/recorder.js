import { h } from './dom.js';
import { fmtDuration } from './format.js';
import { toast } from './ui.js';

export const MAX_SECONDS = 180;
const MAX_BYTES = 2.9 * 1024 * 1024; // أقل بقليل من حد الخادم (3MB بعد فك base64)
const CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

export const recordingSupported = () => Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(new Error('تعذّرت قراءة التسجيل'));
  reader.readAsDataURL(blob);
});

/**
 * مسجّل صوت آمن: لا يبقي الميكروفون مفتوحاً عند التنقل (dispose)، يحدّ المدة والحجم،
 * ويعالج رفض الإذن وغياب الجهاز. send(audio) تُرجع وعداً يرفضه الخادم إن لزم.
 */
export function createRecorder({ send, onDone }) {
  let recorder = null;
  let stream = null;
  let chunks = [];
  let timer = null;
  let startedAt = 0;
  let discard = false;

  const clock = h('span', { class: 'rec-clock', role: 'timer', 'aria-live': 'off', text: '00:00' });
  const startBtn = h('button', { type: 'button', class: 'btn btn-secondary', text: 'تسجيل ملاحظة صوتية' });
  const stopBtn = h('button', { type: 'button', class: 'btn btn-danger', text: 'إيقاف وإرسال', hidden: true });
  const cancelBtn = h('button', { type: 'button', class: 'btn btn-secondary', text: 'إلغاء', hidden: true });
  const status = h('span', { class: 'rec-status', hidden: true }, h('span', { class: 'rec-dot', 'aria-hidden': 'true' }), 'جارٍ التسجيل ', clock);
  const root = h('div', { class: 'recorder' }, startBtn, status, stopBtn, cancelBtn);

  const ui = (recording) => {
    startBtn.hidden = recording;
    stopBtn.hidden = !recording;
    cancelBtn.hidden = !recording;
    status.hidden = !recording;
  };

  function releaseStream() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  function reset() {
    clearInterval(timer);
    timer = null;
    releaseStream();
    recorder = null;
    chunks = [];
    ui(false);
    clock.textContent = '00:00';
  }

  async function finish() {
    const mime = ((recorder && recorder.mimeType) || 'audio/webm').split(';')[0];
    const blob = new Blob(chunks, { type: mime });
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    const skip = discard;
    reset();
    if (skip) return;
    if (!blob.size) { toast('لم يُلتقط أي صوت. تحقق من الميكروفون.', 'error'); return; }
    if (blob.size > MAX_BYTES) { toast('التسجيل طويل جدًا. سجّل مقطعًا أقصر.', 'error'); return; }
    startBtn.disabled = true;
    try {
      await send({ data: await blobToBase64(blob), mime, duration: seconds });
      toast('تم إرسال الملاحظة الصوتية', 'success');
      if (onDone) onDone();
    } catch (err) {
      toast(err.message || 'تعذّر إرسال التسجيل', 'error');
    } finally {
      startBtn.disabled = false;
    }
  }

  function stop(shouldDiscard) {
    discard = shouldDiscard;
    if (recorder && recorder.state !== 'inactive') recorder.stop(); else reset();
  }

  async function start() {
    if (!recordingSupported()) { toast('متصفحك لا يدعم التسجيل الصوتي.', 'error'); return; }
    startBtn.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      const missing = err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError');
      toast(denied ? 'لم يُسمح باستخدام الميكروفون. فعّل الإذن من إعدادات المتصفح.' : missing ? 'لم يُعثر على ميكروفون.' : 'تعذّر تشغيل الميكروفون.', 'error');
      startBtn.disabled = false;
      return;
    }
    startBtn.disabled = false;
    try {
      const mimeType = CANDIDATES.find((m) => window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(m));
      recorder = new window.MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
    } catch {
      releaseStream();
      toast('تعذّر بدء التسجيل في هذا المتصفح.', 'error');
      return;
    }
    chunks = [];
    discard = false;
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onerror = () => { toast('حدث خطأ أثناء التسجيل.', 'error'); stop(true); };
    recorder.onstop = () => { finish().catch(() => reset()); };
    recorder.start(1000);
    startedAt = Date.now();
    ui(true);
    timer = setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      clock.textContent = fmtDuration(elapsed);
      if (elapsed >= MAX_SECONDS) stop(false);
    }, 500);
    stopBtn.focus();
  }

  startBtn.addEventListener('click', start);
  stopBtn.addEventListener('click', () => stop(false));
  cancelBtn.addEventListener('click', () => { stop(true); startBtn.focus(); });

  return { element: root, dispose: () => { discard = true; if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* تجاهل */ } } reset(); } };
}
