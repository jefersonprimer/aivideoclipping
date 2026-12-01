"""Optional local AI worker. Install only the models/features needed by your VPS."""
import os
import logging
import subprocess
import threading
import sys
import time
import resource
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

app = FastAPI(title="AI Video Clipper local providers")
logger = logging.getLogger("uvicorn.error")
model_semaphore = threading.Semaphore(max(1, int(os.getenv("AI_MAX_MODEL_JOBS", "1"))))


def _memory_metrics():
    """Return Linux process RSS and host available memory in MiB when available."""
    rss_mb = None
    available_mb = None
    try:
        for line in Path("/proc/self/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                rss_mb = round(int(line.split()[1]) / 1024, 1)
                break
    except (OSError, ValueError, IndexError):
        pass
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemAvailable:"):
                available_mb = round(int(line.split()[1]) / 1024, 1)
                break
    except (OSError, ValueError, IndexError):
        pass
    return rss_mb, available_mb


def _system_cpu_times():
    try:
        fields = Path("/proc/stat").read_text().splitlines()[0].split()[1:]
        values = [int(value) for value in fields]
        idle = values[3] + (values[4] if len(values) > 4 else 0)
        return sum(values) - idle, sum(values)
    except (OSError, ValueError, IndexError):
        return None


@app.middleware("http")
async def log_request_metrics(request, call_next):
    started = time.monotonic()
    cpu_started = resource.getrusage(resource.RUSAGE_SELF)
    system_cpu_started = _system_cpu_times()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        elapsed = time.monotonic() - started
        cpu_ended = resource.getrusage(resource.RUSAGE_SELF)
        cpu_seconds = (cpu_ended.ru_utime + cpu_ended.ru_stime) - (cpu_started.ru_utime + cpu_started.ru_stime)
        cpu_pct = (cpu_seconds / elapsed * 100) if elapsed > 0 else 0
        system_cpu_ended = _system_cpu_times()
        system_cpu_pct = None
        if system_cpu_started and system_cpu_ended:
            total_delta = system_cpu_ended[1] - system_cpu_started[1]
            if total_delta > 0:
                system_cpu_pct = (system_cpu_ended[0] - system_cpu_started[0]) / total_delta * 100
        rss_mb, available_mb = _memory_metrics()
        logger.info(
            "[recursos] %s %s status=%s tempo=%.2fs cpu_worker=%.1f%% cpu_sistema=%s%% rss_worker=%sMB ram_disponivel=%sMB",
            request.method, request.url.path, status, elapsed, cpu_pct,
            f"{system_cpu_pct:.1f}" if system_cpu_pct is not None else "n/d",
            rss_mb if rss_mb is not None else "n/d",
            available_mb if available_mb is not None else "n/d",
        )


class TranscribeRequest(BaseModel):
    audioPath: str
    language: str = "pt-BR"
    durationSec: float = 0


class FramesRequest(BaseModel):
    frames: list[dict]


class DiarizeRequest(BaseModel):
    audioPath: str


class TTSRequest(BaseModel):
    text: str
    outputPath: str


class TranslateRequest(BaseModel):
    texts: list[str]
    sourceLanguage: str = "pt-BR"
    targetLanguage: str = "en-US"
    style: str = "natural"
    preserveProperNouns: bool = True


class VoiceCloneTTSRequest(BaseModel):
    text: str
    targetLanguage: str = "en-US"
    outputPath: str
    speakerSampleRelPath: str | None = None
    speakerSamplePath: str | None = None
    useVoiceCloning: bool = False
    ownerConsentGranted: bool = False


@lru_cache(maxsize=1)
def whisper_model():
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise HTTPException(503, "Faster-Whisper não instalado. Execute pip install -r worker/requirements.txt.") from exc
    return WhisperModel(os.getenv("WHISPER_MODEL", "small"), device="cpu", compute_type=os.getenv("WHISPER_COMPUTE_TYPE", "int8"), cpu_threads=int(os.getenv("AI_CPU_THREADS", "4")))


@app.get("/health")
def health():
    has_argos = False
    has_xtts = False
    try:
        import argostranslate.translate  # type: ignore  # noqa: F401
        has_argos = True
    except ImportError:
        pass
    try:
        from TTS.api import TTS  # type: ignore  # noqa: F401
        has_xtts = True
    except ImportError:
        pass
    return {
        "status": "ok",
        "transcription": "faster-whisper",
        "tts": bool(os.getenv("PIPER_VOICE")),
        "xtts": has_xtts,
        "translation": has_argos,
        "diarization": False,
    }


@app.post("/transcribe")
def transcribe(req: TranscribeRequest):
    if not Path(req.audioPath).is_file():
        raise HTTPException(400, "Arquivo de áudio não encontrado no worker.")
    try:
        with model_semaphore:
            segments, _ = whisper_model().transcribe(req.audioPath, language=req.language.split("-")[0], word_timestamps=True, vad_filter=True)
            result = []
            for i, segment in enumerate(segments):
                words = [{"word": (word.word or "").strip(), "start": round(float(word.start), 2), "end": round(float(word.end), 2)} for word in (segment.words or [])]
                result.append({"id": f"seg-{i+1}", "start": round(float(segment.start), 2), "end": round(float(segment.end), 2), "text": segment.text.strip(), "words": words})
    except Exception as exc:
        logger.exception("Falha no endpoint /transcribe")
        raise HTTPException(500, f"Faster-Whisper falhou ({type(exc).__name__}): {exc}") from exc
    return {"segments": result}


@lru_cache(maxsize=1)
def diarization_pipeline():
    if not os.getenv("HF_TOKEN"):
        raise HTTPException(503, "Diarização opcional: configure HF_TOKEN e aceite os termos do modelo Hugging Face.")
    try:
        from pyannote.audio import Pipeline
    except ImportError as exc:
        raise HTTPException(503, "Pyannote não instalado. Execute pip install -r worker/requirements-diarization.txt.") from exc
    model = os.getenv("PYANNOTE_MODEL", "pyannote/speaker-diarization-community-1")
    try:
        pipeline = Pipeline.from_pretrained(model, token=os.environ["HF_TOKEN"])
        pipeline.to(__import__("torch").device("cpu"))
        return pipeline
    except Exception as exc:
        raise HTTPException(503, f"Falha ao carregar {model}. Confira o acesso/termos do modelo: {exc}") from exc


@app.post("/diarize")
def diarize(req: DiarizeRequest):
    if not Path(req.audioPath).is_file():
        raise HTTPException(400, "Arquivo de áudio não encontrado no worker.")
    with model_semaphore:
        # Decode via the system FFmpeg and pass samples directly to pyannote.
        # This avoids pyannote's TorchCodec file reader, which may be unavailable
        # or incompatible with CPU-only PyTorch installations.
        try:
            import numpy as np
            import torch
            decoded = subprocess.run(
                [os.getenv("FFMPEG_PATH", "ffmpeg"), "-v", "error", "-i", req.audioPath,
                 "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                check=True, capture_output=True,
            )
            waveform = torch.from_numpy(np.frombuffer(decoded.stdout, dtype=np.float32).copy()).unsqueeze(0)
            if waveform.numel() == 0:
                raise ValueError("FFmpeg não retornou amostras de áudio.")
        except Exception as exc:
            logger.exception("Falha ao decodificar áudio para /diarize")
            raise HTTPException(500, f"Não foi possível decodificar áudio com FFmpeg: {exc}") from exc
        annotation = diarization_pipeline()({"waveform": waveform, "sample_rate": 16000})
    diarization = getattr(annotation, "speaker_diarization", annotation)
    segments = [{"start": round(float(turn.start), 2), "end": round(float(turn.end), 2), "speaker": str(label)}
                for turn, _, label in diarization.itertracks(yield_label=True)]
    return {"segments": segments}


@app.post("/detect-faces")
def detect_faces(req: FramesRequest):
    try:
        import cv2
    except ImportError as exc:
        raise HTTPException(503, "OpenCV não instalado. Execute pip install opencv-python-headless.") from exc
    cascade_file = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    detector = cv2.CascadeClassifier(cascade_file)
    output = []
    previous = []
    for frame in req.frames:
        image = cv2.imread(frame["filePath"])
        faces = []
        if image is not None:
            height, width = image.shape[:2]
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            current = []
            for x, y, w, h in detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(24, 24)):
                face = {"xmin": x / width, "ymin": y / height, "xmax": (x+w) / width, "ymax": (y+h) / height, "activity": 0.0}
                roi = gray[y:y+h, x:x+w]
                if roi.size:
                    roi = cv2.resize(roi, (64, 64))
                    match = min(previous, key=lambda old: (old["cx"]-((x+w/2)/width))**2 + (old["cy"]-((y+h/2)/height))**2, default=None)
                    if match is not None and match["roi"] is not None:
                        delta = cv2.absdiff(roi, match["roi"])
                        # Mouth motion relative to upper-face motion discounts head movement.
                        mouth_motion = float(delta[36:58, 12:52].mean())
                        upper_motion = float(delta[5:29, 12:52].mean())
                        face["activity"] = max(0.0, min(1.0, (mouth_motion - upper_motion * 0.65) / 45.0))
                    current.append({"cx": (x+w/2)/width, "cy": (y+h/2)/height, "roi": roi})
                faces.append(face)
            previous = current
        output.append({"t": frame["t"], "faces": sorted(faces, key=lambda face: (face["xmax"]-face["xmin"]) * (face["ymax"]-face["ymin"]), reverse=True)})
    return {"frames": output}


@app.post("/tts")
def tts(req: TTSRequest):
    voice = os.getenv("PIPER_VOICE")
    executable = os.getenv("PIPER_BIN")
    if not voice:
        raise HTTPException(503, "Piper TTS opcional: configure PIPER_VOICE com o caminho de uma voz pt-BR baixada.")
    try:
        command = [executable, "--model", voice, "--output_file", req.outputPath] if executable else [sys.executable, "-m", "piper", "-m", voice, "-f", req.outputPath, "--", req.text]
        subprocess.run(command, text=True, check=True, timeout=300)
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        raise HTTPException(503, f"Não foi possível executar Piper ({executable}): {exc}") from exc
    return {"ok": True}


@app.post("/translate")
def translate(req: TranslateRequest):
    src = (req.sourceLanguage or "pt-BR").split("-")[0].lower()
    tgt = (req.targetLanguage or "en-US").split("-")[0].lower()
    if src == tgt:
        return {"translations": list(req.texts)}

    try:
        import argostranslate.translate  # type: ignore

        with model_semaphore:
            translated = [
                argostranslate.translate.translate(text, src, tgt)
                for text in req.texts
            ]
        return {"translations": translated, "provider": "argostranslate"}
    except ImportError:
        pass
    except Exception as exc:
        logger.warning("Argos Translate indisponível para %s->%s: %s", src, tgt, exc)

    raise HTTPException(
        503,
        "Provedor neural local de tradução não instalado no worker (argostranslate opcional).",
    )


@app.post("/voice-clone-tts")
def voice_clone_tts(req: VoiceCloneTTSRequest):
    if req.useVoiceCloning and not req.ownerConsentGranted:
        raise HTTPException(
            400,
            "Autorização explícita do proprietário da voz é obrigatória para Voice Cloning.",
        )
    try:
        from TTS.api import TTS  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            503,
            "Coqui XTTS-v2 opcional não instalado no worker.",
        ) from exc

    speaker_wav = req.speakerSamplePath or req.speakerSampleRelPath
    if req.useVoiceCloning and (not speaker_wav or not Path(speaker_wav).is_file()):
        raise HTTPException(400, "Amostra vocal de referência não encontrada para clonagem.")

    lang = (req.targetLanguage or "en-US").split("-")[0].lower()
    if lang == "zh":
        lang = "zh-cn"
    model_name = os.getenv("XTTS_MODEL", "tts_models/multilingual/multi-dataset/xtts_v2")
    try:
        with model_semaphore:
            tts_engine = TTS(model_name)
            Path(req.outputPath).parent.mkdir(parents=True, exist_ok=True)
            if req.useVoiceCloning and speaker_wav:
                tts_engine.tts_to_file(
                    text=req.text,
                    speaker_wav=speaker_wav,
                    language=lang,
                    file_path=req.outputPath,
                )
            else:
                tts_engine.tts_to_file(
                    text=req.text,
                    language=lang,
                    file_path=req.outputPath,
                )
        return {"ok": True, "provider": "xtts_worker"}
    except Exception as exc:
        logger.exception("Falha no endpoint /voice-clone-tts")
        raise HTTPException(500, f"XTTS falhou ({type(exc).__name__}): {exc}") from exc

