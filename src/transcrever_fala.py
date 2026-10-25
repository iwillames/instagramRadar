# Transcreve a fala de um vídeo/áudio no próprio PC (Whisper via faster-whisper), para o revisor de falas
# (src/revisor_fala.js). Sem prompt inicial de propósito: dar o roteiro ao Whisper faria ele "ouvir" o roteiro
# mesmo quando a Lara troca uma palavra (o "a impressora" no lugar de "uma impressora" de 16/10/2026).
# O áudio sai pelo ffmpeg do imageio-ffmpeg (o PyAV instalado não casa com o faster-whisper 1.2).
# Uso: python transcrever_fala.py <arquivo> [modelo]   → JSON no stdout (texto, palavras com probabilidade)
import json
import os
import subprocess
import sys

os.environ.setdefault('HF_HUB_DISABLE_SYMLINKS_WARNING', '1')


def audio(arquivo):
    import imageio_ffmpeg
    import numpy as np
    saida = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-i', arquivo, '-vn', '-ac', '1',
                            '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(saida, np.float32)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'erro': 'uso: transcrever_fala.py <arquivo> [modelo]'}))
        return 2
    arquivo = sys.argv[1]
    modelo = sys.argv[2] if len(sys.argv) > 2 else 'medium'
    from faster_whisper import WhisperModel
    try:  # modelo já baixado: sem consultar a internet (~10 s a menos); só baixa na primeira vez
        m = WhisperModel(modelo, device='cpu', compute_type='int8', local_files_only=True)
    except Exception:
        m = WhisperModel(modelo, device='cpu', compute_type='int8')
    segs, info = m.transcribe(audio(arquivo), language='pt', beam_size=5, word_timestamps=True,
                              condition_on_previous_text=False, vad_filter=False, temperature=0)
    palavras, partes = [], []
    for s in segs:
        partes.append(s.text.strip())
        for w in (s.words or []):
            palavras.append({'p': w.word.strip(), 'prob': round(float(w.probability), 3),
                             'ini': round(float(w.start), 2), 'fim': round(float(w.end), 2)})
    sys.stdout.reconfigure(encoding='utf-8')
    print(json.dumps({'texto': ' '.join(p for p in partes if p), 'palavras': palavras,
                      'duracao': round(float(info.duration), 2), 'modelo': modelo}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:  # o revisor trata qualquer falha como "não conferido" (não publica)
        sys.stdout.reconfigure(encoding='utf-8')
        print(json.dumps({'erro': f'{type(e).__name__}: {e}'}, ensure_ascii=False))
        sys.exit(1)
