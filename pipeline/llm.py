"""Pluggable LLM and VLM provider layer with:
1. Local open-source Hugging Face `transformers` models sized for free Google Colab T4 GPUs
   (default text LLM: `Qwen/Qwen2.5-3B-Instruct`, Apache-2.0; optional VLM: `Qwen/Qwen2-VL-2B-Instruct`, Apache-2.0).
2. Optional OpenAI-compatible HTTP endpoint (e.g. Gemini API, OpenAI, vLLM, Ollama) reading its
   API key strictly by environment variable NAME (`config.api_key_env`), never stored in config or logs.
3. Deterministic offline heuristic fallback (`heuristic`) requiring zero model weights or network.
4. SHA-256 disk caching keyed by `(provider, model, temperature, system_prompt, user_prompt, image_sha256)`
   and structured prompt/response audit logs written to `<run_dir>/llm_logs/`.
"""

from __future__ import annotations

import base64
from datetime import datetime, timezone
import json
import mimetypes
import os
from pathlib import Path
import time
from typing import Any, Protocol

import httpx

from pipeline.cache import DiskCache, sha256_file, stable_json_hash
from pipeline.config import LLMConfig, VLMConfig


class LLMProvider(Protocol):
    provider_id: str
    model_name: str

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        ...


class VLMProvider(Protocol):
    provider_id: str
    model_name: str

    def describe_image(self, system_prompt: str, user_prompt: str, image_path: str | Path) -> str:
        ...


class CachedLoggedLLM:
    """Wraps any `LLMProvider` with deterministic SHA-256 disk caching and run-folder logging."""

    def __init__(
        self,
        inner: LLMProvider,
        *,
        cache: DiskCache | None = None,
        temperature: float = 0.0,
        log_dir: str | Path | None = None,
    ) -> None:
        self.inner = inner
        self.provider_id = inner.provider_id
        self.model_name = inner.model_name
        self.cache = cache
        self.temperature = round(max(0.0, float(temperature)), 4)
        self.log_dir = Path(log_dir) if log_dir is not None else None
        self._call_counter = 0

    def _cache_key(self, system_prompt: str, user_prompt: str) -> str:
        return stable_json_hash(
            {
                "kind": "llm_text",
                "provider_id": self.provider_id,
                "model_name": self.model_name,
                "temperature": self.temperature,
                "system_prompt": system_prompt,
                "user_prompt": user_prompt,
            }
        )

    def _write_log(
        self,
        key: str,
        system_prompt: str,
        user_prompt: str,
        raw_output: str,
        cache_hit: bool,
        elapsed_ms: float,
    ) -> None:
        if self.log_dir is None:
            return
        self._call_counter += 1
        self.log_dir.mkdir(parents=True, exist_ok=True)
        log_path = self.log_dir / f"llm_{self._call_counter:04d}_{key[:10]}.json"
        record = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "kind": "llm_text",
            "provider_id": self.provider_id,
            "model_name": self.model_name,
            "temperature": self.temperature,
            "cache_key": key,
            "cache_hit": cache_hit,
            "elapsed_ms": round(elapsed_ms, 2),
            "system_prompt": system_prompt,
            "user_prompt": user_prompt,
            "raw_output": raw_output,
        }
        log_path.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        key = self._cache_key(system_prompt, user_prompt)
        t0 = time.perf_counter()
        if self.cache is not None:
            cached = self.cache.get("llm", key)
            if isinstance(cached, dict) and isinstance(cached.get("raw_output"), str):
                out = cached["raw_output"]
                self._write_log(
                    key,
                    system_prompt,
                    user_prompt,
                    out,
                    cache_hit=True,
                    elapsed_ms=(time.perf_counter() - t0) * 1000.0,
                )
                return out

        out = self.inner.generate_text(system_prompt, user_prompt)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        if self.cache is not None:
            self.cache.set(
                "llm",
                key,
                {
                    "provider_id": self.provider_id,
                    "model_name": self.model_name,
                    "raw_output": out,
                },
            )
        self._write_log(key, system_prompt, user_prompt, out, cache_hit=False, elapsed_ms=elapsed_ms)
        return out

    def unload(self) -> None:
        unload_fn = getattr(self.inner, "unload", None)
        if callable(unload_fn):
            unload_fn()


class CachedLoggedVLM:
    """Wraps any `VLMProvider` with SHA-256 disk caching (including image hash) and run-folder logging."""

    def __init__(
        self,
        inner: VLMProvider,
        *,
        cache: DiskCache | None = None,
        temperature: float = 0.0,
        log_dir: str | Path | None = None,
    ) -> None:
        self.inner = inner
        self.provider_id = inner.provider_id
        self.model_name = inner.model_name
        self.cache = cache
        self.temperature = round(max(0.0, float(temperature)), 4)
        self.log_dir = Path(log_dir) if log_dir is not None else None
        self._call_counter = 0

    def describe_image(self, system_prompt: str, user_prompt: str, image_path: str | Path) -> str:
        img_file = Path(image_path)
        img_hash = sha256_file(img_file)
        key = stable_json_hash(
            {
                "kind": "vlm_image",
                "provider_id": self.provider_id,
                "model_name": self.model_name,
                "temperature": self.temperature,
                "system_prompt": system_prompt,
                "user_prompt": user_prompt,
                "image_sha256": img_hash,
            }
        )
        t0 = time.perf_counter()
        if self.cache is not None:
            cached = self.cache.get("vlm", key)
            if isinstance(cached, dict) and isinstance(cached.get("raw_output"), str):
                out = cached["raw_output"]
                self._write_vlm_log(
                    key,
                    system_prompt,
                    user_prompt,
                    str(img_file),
                    img_hash,
                    out,
                    cache_hit=True,
                    elapsed_ms=(time.perf_counter() - t0) * 1000.0,
                )
                return out

        out = self.inner.describe_image(system_prompt, user_prompt, img_file)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        if self.cache is not None:
            self.cache.set(
                "vlm",
                key,
                {
                    "provider_id": self.provider_id,
                    "model_name": self.model_name,
                    "image_sha256": img_hash,
                    "raw_output": out,
                },
            )
        self._write_vlm_log(
            key,
            system_prompt,
            user_prompt,
            str(img_file),
            img_hash,
            out,
            cache_hit=False,
            elapsed_ms=elapsed_ms,
        )
        return out

    def unload(self) -> None:
        unload_fn = getattr(self.inner, "unload", None)
        if callable(unload_fn):
            unload_fn()

    def _write_vlm_log(
        self,
        key: str,
        system_prompt: str,
        user_prompt: str,
        image_path: str,
        image_sha256: str,
        raw_output: str,
        cache_hit: bool,
        elapsed_ms: float,
    ) -> None:
        if self.log_dir is None:
            return
        self._call_counter += 1
        self.log_dir.mkdir(parents=True, exist_ok=True)
        log_path = self.log_dir / f"vlm_{self._call_counter:04d}_{key[:10]}.json"
        record = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "kind": "vlm_image",
            "provider_id": self.provider_id,
            "model_name": self.model_name,
            "temperature": self.temperature,
            "cache_key": key,
            "cache_hit": cache_hit,
            "elapsed_ms": round(elapsed_ms, 2),
            "image_path": image_path,
            "image_sha256": image_sha256,
            "system_prompt": system_prompt,
            "user_prompt": user_prompt,
            "raw_output": raw_output,
        }
        log_path.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


class HuggingFaceTransformersLLM:
    """Local open-source instruction LLM via Hugging Face `transformers` (Colab T4 friendly)."""

    provider_id = "hf_local"

    def __init__(self, config: LLMConfig | None = None) -> None:
        self.config = config or LLMConfig()
        self.model_name = self.config.model_name
        self._tokenizer: Any = None
        self._model: Any = None

    def _load(self) -> tuple[Any, Any]:
        if self._model is not None and self._tokenizer is not None:
            return self._tokenizer, self._model
        try:
            import torch  # type: ignore[import-not-found]
            from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Hugging Face `transformers` and `torch` are required for llm.provider='hf_local'. "
                "Install pipeline/requirements.txt on Colab or use provider='heuristic' / injected fake."
            ) from exc

        kwargs: dict[str, Any] = {"device_map": "auto"}
        if torch.cuda.is_available():
            if self.config.load_in_4bit:
                try:
                    from transformers import BitsAndBytesConfig  # type: ignore[import-not-found]

                    kwargs["quantization_config"] = BitsAndBytesConfig(
                        load_in_4bit=True,
                        bnb_4bit_compute_dtype=torch.float16,
                        bnb_4bit_quant_type="nf4",
                    )
                except ImportError:
                    kwargs["torch_dtype"] = torch.float16
            else:
                kwargs["torch_dtype"] = torch.float16

        self._tokenizer = AutoTokenizer.from_pretrained(self.model_name)
        self._model = AutoModelForCausalLM.from_pretrained(self.model_name, **kwargs)
        self._model.eval()
        return self._tokenizer, self._model

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        import torch  # type: ignore[import-not-found]

        tokenizer, model = self._load()
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]
        prompt_text = tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True
        )
        inputs = tokenizer([prompt_text], return_tensors="pt").to(model.device)
        do_sample = self.config.temperature > 0.0
        gen_kwargs: dict[str, Any] = {
            "max_new_tokens": self.config.max_new_tokens,
            "do_sample": do_sample,
        }
        if do_sample:
            gen_kwargs["temperature"] = self.config.temperature
        with torch.no_grad():
            generated_ids = model.generate(**inputs, **gen_kwargs)
        trimmed = [
            out_ids[len(in_ids) :] for in_ids, out_ids in zip(inputs.input_ids, generated_ids)
        ]
        return str(tokenizer.batch_decode(trimmed, skip_special_tokens=True)[0]).strip()

    def unload(self) -> None:
        """Releases Hugging Face CausalLM weights and tokenizer to free T4 VRAM."""
        self._model = None
        self._tokenizer = None


class HuggingFaceTransformersVLM:
    """Optional local open-source VLM (`Qwen/Qwen2-VL-2B-Instruct`, ~4.5 GB fp16 on Colab T4)."""

    provider_id = "hf_local"

    def __init__(self, config: VLMConfig | None = None) -> None:
        self.config = config or VLMConfig()
        self.model_name = self.config.model_name
        self._processor: Any = None
        self._model: Any = None

    def _load(self) -> tuple[Any, Any]:
        if self._model is not None and self._processor is not None:
            return self._processor, self._model
        try:
            import torch  # type: ignore[import-not-found]
            from transformers import AutoProcessor, Qwen2VLForConditionalGeneration  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Qwen2-VL requires `transformers`, `torch`, and `qwen-vl-utils` on Colab."
            ) from exc

        dtype = torch.float16 if torch.cuda.is_available() else torch.float32
        self._processor = AutoProcessor.from_pretrained(self.model_name)
        self._model = Qwen2VLForConditionalGeneration.from_pretrained(
            self.model_name, torch_dtype=dtype, device_map="auto"
        )
        self._model.eval()
        return self._processor, self._model

    def describe_image(self, system_prompt: str, user_prompt: str, image_path: str | Path) -> str:
        import torch  # type: ignore[import-not-found]
        from PIL import Image

        processor, model = self._load()
        with Image.open(image_path) as raw_img:
            img = raw_img.convert("RGB")
            messages = [
                {"role": "system", "content": [{"type": "text", "text": system_prompt}]},
                {
                    "role": "user",
                    "content": [
                        {"type": "image", "image": img},
                        {"type": "text", "text": user_prompt},
                    ],
                },
            ]
            text = processor.apply_chat_template(
                messages, tokenize=False, add_generation_prompt=True
            )
            inputs = processor(text=[text], images=[img], padding=True, return_tensors="pt").to(
                model.device
            )
            with torch.no_grad():
                out_ids = model.generate(
                    **inputs,
                    max_new_tokens=self.config.max_new_tokens,
                    do_sample=False,
                )
            trimmed = [o[len(i) :] for i, o in zip(inputs.input_ids, out_ids)]
            return str(processor.batch_decode(trimmed, skip_special_tokens=True)[0]).strip()

    def unload(self) -> None:
        """Releases Qwen2-VL weights and processor to free T4 VRAM."""
        self._model = None
        self._processor = None


class OpenAICompatibleHTTPProvider:
    """Hosted or local OpenAI-compatible chat completions client reading API key strictly by env var name."""

    provider_id = "openai_compatible"

    def __init__(
        self,
        *,
        model_name: str,
        api_base_url: str,
        api_key_env: str,
        max_new_tokens: int = 256,
        temperature: float = 0.0,
        timeout_s: float = 60.0,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.model_name = model_name
        self.api_base_url = api_base_url.rstrip("/")
        self.api_key_env = api_key_env
        self.max_new_tokens = max_new_tokens
        self.temperature = max(0.0, float(temperature))
        self.timeout_s = timeout_s
        self._client = http_client

    def _resolve_api_key(self) -> str:
        key = os.environ.get(self.api_key_env, "").strip()
        if not key:
            raise RuntimeError(
                f"Environment variable {self.api_key_env!r} is not set. "
                "Supply the API key via Colab Secrets or environment variable (never in config files)."
            )
        return key

    def _post_chat(self, messages: list[dict[str, Any]]) -> str:
        api_key = self._resolve_api_key()
        url = f"{self.api_base_url}/chat/completions"
        payload = {
            "model": self.model_name,
            "messages": messages,
            "temperature": self.temperature,
            "max_tokens": self.max_new_tokens,
        }
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        if self._client is not None:
            resp = self._client.post(url, json=payload, headers=headers, timeout=self.timeout_s)
        else:
            with httpx.Client(timeout=self.timeout_s) as client:
                resp = client.post(url, json=payload, headers=headers)
        resp.raise_for_status()
        body = resp.json()
        return str(body["choices"][0]["message"]["content"]).strip()

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        return self._post_chat(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ]
        )

    def describe_image(self, system_prompt: str, user_prompt: str, image_path: str | Path) -> str:
        img_path = Path(image_path)
        mime, _ = mimetypes.guess_type(img_path.name)
        mime = mime or "image/jpeg"
        b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
        data_uri = f"data:{mime};base64,{b64}"
        return self._post_chat(
            [
                {"role": "system", "content": system_prompt},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": user_prompt},
                        {"type": "image_url", "image_url": {"url": data_uri}},
                    ],
                },
            ]
        )


class HeuristicOfflineLLM:
    """Zero-model deterministic OCR heuristic implementation so `pipeline` can run without GPU/API."""

    provider_id = "heuristic"
    model_name = "deterministic-ocr-heuristic-v1"

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        if '"needs_visual"' in system_prompt:
            ocr_marker = "Slide OCR text at timestamp:"
            ocr_text = ""
            if ocr_marker in user_prompt:
                ocr_text = user_prompt.split(ocr_marker, 1)[1].strip()
            has_ocr = bool(ocr_text and ocr_text != "[no OCR text detected]")
            ref = "text"
            if any(sym in ocr_text for sym in ("=", "+", "-", "^", "sum", "beta", "sigma")):
                ref = "equation"
            elif any(w in ocr_text.lower() for w in ("plot", "chart", "graph", "axis", "vs")):
                ref = "chart"
            return json.dumps(
                {
                    "needs_visual": has_ocr,
                    "referent_type": ref,
                    "confidence": 0.75 if has_ocr else 0.4,
                    "reason": "Heuristic OCR presence check.",
                }
            )
        # Description or QA fallback
        if "Slide OCR:" in user_prompt:
            ocr_part = user_prompt.split("Slide OCR:", 1)[1].split("\nMax words:", 1)[0].strip()
            cleaned = " ".join(ocr_part.split())
            return f"On slide: {cleaned}" if cleaned else "Slide visual referenced without readable text."
        return "0"


def create_llm_provider(
    config: LLMConfig,
    *,
    cache: DiskCache | None = None,
    log_dir: str | Path | None = None,
) -> LLMProvider:
    if config.provider == "heuristic":
        base: LLMProvider = HeuristicOfflineLLM()
    elif config.provider == "openai_compatible":
        base = OpenAICompatibleHTTPProvider(
            model_name=config.model_name,
            api_base_url=config.api_base_url,
            api_key_env=config.api_key_env,
            max_new_tokens=config.max_new_tokens,
            temperature=config.temperature,
            timeout_s=config.timeout_s,
        )
    else:
        base = HuggingFaceTransformersLLM(config)
    return CachedLoggedLLM(base, cache=cache, temperature=config.temperature, log_dir=log_dir)


def create_vlm_provider(
    config: VLMConfig,
    *,
    cache: DiskCache | None = None,
    log_dir: str | Path | None = None,
) -> VLMProvider | None:
    if not config.enabled:
        return None
    if config.provider == "openai_compatible":
        base: VLMProvider = OpenAICompatibleHTTPProvider(
            model_name=config.model_name,
            api_base_url=config.api_base_url,
            api_key_env=config.api_key_env,
            max_new_tokens=config.max_new_tokens,
            temperature=config.temperature,
        )
    else:
        base = HuggingFaceTransformersVLM(config)
    return CachedLoggedVLM(base, cache=cache, temperature=config.temperature, log_dir=log_dir)
