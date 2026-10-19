"""Metadata-only generation fingerprint prototype.

This module intentionally does not inspect image files. It consumes the cleaned
prompt reports produced by the existing Prompt Organizer pipeline.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
import sqlite3
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Iterable


# Version 2 (G2_): the original file's exact byte size is part of identity.
# The separator is "_" (not "-") so Windows search treats the name as one word.
# ComfyUI metadata can be incomplete (bypassed nodes, missing cfg/steps), so
# two different images can carry identical recipes; their byte sizes almost
# never match. The size is measured once and recorded in the report
# (original_size_bytes); it is never re-read from a file that may since have
# been re-tagged.
FINGERPRINT_VERSION = 2
FIELD_ORDER = (
    "model",
    "base_model",
    "vae",
    "clip",
    "txt_encoder",
    "loras",
    "steps",
    "cfg",
    "sampler",
    "scheduler",
    "seed",
    "width",
    "height",
    "negative",
    "prompt",
    "original_size_bytes",
)

CODE_PREFIXES = {
    "model": "M",
    "base_model": "B",
    "vae": "V",
    "clip": "C",
    "txt_encoder": "T",
    "sampler": "A",
    "scheduler": "H",
    "prompt": "P",
    "negative": "N",
    "lora": "L",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def canonical_text(value: Any) -> str:
    """Normalize transport noise without rewriting prompt meaning."""

    text = unicodedata.normalize("NFKC", str(value))
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = "\n".join(line.rstrip() for line in text.split("\n"))
    return text.strip()


def state_of(value: Any) -> str | None:
    if value is None:
        return "NA"
    text = canonical_text(value)
    if not text or text.casefold() in {"n/a", "na"}:
        return "NA"
    if text.casefold() in {"not used", "not_used", "not-used"}:
        return "NU"
    return None


def canonical_number(value: Any) -> str:
    text = canonical_text(value)
    # Historical Invoke Explorer writers used both raw values and labeled
    # values. The label is transport metadata, not part of generation identity.
    text = re.sub(r"^(?:seed|cfg|steps)_\s*", "", text, flags=re.I)
    try:
        number = Decimal(text)
    except (InvalidOperation, ValueError):
        return text
    if number == number.to_integral_value():
        return str(number.quantize(Decimal("1")))
    return format(number.normalize(), "f")


def short_digest(*parts: str, length: int = 10) -> str:
    payload = "\0".join(parts).encode("utf-8")
    digest = hashlib.sha256(payload).digest()
    return base64.b32encode(digest).decode("ascii").rstrip("=")[:length]


def full_digest(payload: str) -> str:
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def safe_code(db: sqlite3.Connection, kind: str, value: str) -> str:
    prefix = CODE_PREFIXES.get(kind, "X")
    length = 8
    while True:
        code = prefix + short_digest(kind, value, length=length)
        row = db.execute(
            "SELECT canonical_value FROM component_codes WHERE kind = ? AND code = ?",
            (kind, code),
        ).fetchone()
        if row is None or row[0] == value:
            return code
        length += 2


def register_component(db: sqlite3.Connection, kind: str, value: Any) -> str:
    canonical = canonical_text(value)
    existing = db.execute(
        "SELECT code FROM component_codes WHERE kind = ? AND canonical_value = ?",
        (kind, canonical),
    ).fetchone()
    if existing:
        return str(existing[0])
    code = safe_code(db, kind, canonical)
    db.execute(
        "INSERT INTO component_codes(kind, canonical_value, code, created_at) VALUES (?, ?, ?, ?)",
        (kind, canonical, code, now_iso()),
    )
    return code


def _collapse_repeated_loras(items: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """Collapse an exact whole-list repetition caused by metadata rewriting."""
    count = len(items)
    if count < 2:
        return items
    for size in range(1, count // 2 + 1):
        if count % size == 0 and items[:size] * (count // size) == items:
            return items[:size]
    return items


def parse_loras(value: Any) -> list[tuple[str, str]]:
    state = state_of(value)
    if state:
        return []
    result: list[tuple[str, str]] = []
    for raw_item in canonical_text(value).split(";"):
        item = raw_item.strip()
        if not item:
            continue
        match = re.match(r"^(?P<name>.+?)\s+x(?P<weight>-?\d+(?:\.\d+)?)$", item, re.I)
        if match:
            result.append((canonical_text(match.group("name")), canonical_number(match.group("weight"))))
        else:
            result.append((item, ""))
    return _collapse_repeated_loras(result)


def field_value(fields: dict[str, Any], name: str) -> Any:
    return fields.get(name)


@dataclass(frozen=True)
class FingerprintResult:
    fingerprint_hash: str
    filename_code: str
    descriptor: str
    canonical_json: str
    prompt_code: str
    negative_code: str
    prompt_chars: int
    negative_chars: int


class FingerprintDatabase:
    def __init__(self, path: Path):
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.initialize()

    def initialize(self) -> None:
        self.db.executescript(
            """
            CREATE TABLE IF NOT EXISTS component_codes (
                kind TEXT NOT NULL,
                canonical_value TEXT NOT NULL,
                code TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (kind, canonical_value),
                UNIQUE (kind, code)
            );

            CREATE TABLE IF NOT EXISTS generation_fingerprints (
                fingerprint_hash TEXT PRIMARY KEY,
                fingerprint_version INTEGER NOT NULL,
                filename_code TEXT NOT NULL,
                descriptor TEXT NOT NULL,
                canonical_json TEXT NOT NULL,
                prompt_code TEXT NOT NULL,
                negative_code TEXT NOT NULL,
                prompt_chars INTEGER NOT NULL,
                negative_chars INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cleaned_reports (
                report_path TEXT PRIMARY KEY,
                report_name TEXT NOT NULL,
                fingerprint_hash TEXT,
                fingerprint_code TEXT,
                status TEXT NOT NULL,
                error TEXT,
                imported_at TEXT NOT NULL
            );
            """
        )
        self.db.commit()

    def close(self) -> None:
        self.db.close()

    def component(self, kind: str, value: Any) -> str:
        return register_component(self.db, kind, value)

    def create_fingerprint(self, fields: dict[str, Any]) -> FingerprintResult:
        tokens: dict[str, Any] = {}
        descriptor_parts: list[str] = [f"G{FINGERPRINT_VERSION}"]

        for name in FIELD_ORDER:
            value = field_value(fields, name)
            state = state_of(value)
            if name == "loras":
                if state:
                    token: Any = state
                else:
                    token = []
                    for lora_name, weight in parse_loras(value):
                        code = self.component("lora", lora_name)
                        token.append({"code": code, "weight": weight})
                    if not token:
                        token = "NA"
                tokens[name] = token
                if isinstance(token, list):
                    descriptor_parts.append("+".join(f"{item['code']}@{item['weight'] or '1'}" for item in token))
                else:
                    descriptor_parts.append(str(token))
                continue

            if name == "original_size_bytes":
                size = canonical_text(value).replace(",", "") if value is not None else ""
                if not size.isdigit() or int(size) <= 0:
                    raise ValueError("original_size_bytes is missing; it is required for G2 names")
                token = str(int(size))
            elif state:
                token = state
            elif name in {"prompt", "negative"}:
                token = self.component(name, canonical_text(value))
            elif name in CODE_PREFIXES and name not in {"sampler", "scheduler"}:
                token = self.component(name, canonical_text(value))
            elif name in {"steps", "seed", "width", "height", "cfg"}:
                token = canonical_number(value)
            else:
                token = self.component(name, canonical_text(value))
            tokens[name] = token
            descriptor_parts.append(str(token))

        prompt_value = canonical_text(fields.get("prompt")) if not state_of(fields.get("prompt")) else ""
        negative_value = canonical_text(fields.get("negative")) if not state_of(fields.get("negative")) else ""
        canonical_record = {
            "fingerprint_version": FINGERPRINT_VERSION,
            "fields": tokens,
            "prompt_chars": len(prompt_value),
            "negative_chars": len(negative_value),
        }
        canonical_json = json.dumps(canonical_record, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        fingerprint_hash = full_digest(canonical_json)
        filename_code = f"G{FINGERPRINT_VERSION}_" + base64.b32encode(bytes.fromhex(fingerprint_hash)).decode("ascii").rstrip("=")[:24]
        prompt_code = str(tokens["prompt"]) if isinstance(tokens["prompt"], str) else "NA"
        negative_code = str(tokens["negative"]) if isinstance(tokens["negative"], str) else "NA"
        return FingerprintResult(
            fingerprint_hash=fingerprint_hash,
            filename_code=filename_code,
            descriptor="-".join(descriptor_parts),
            canonical_json=canonical_json,
            prompt_code=prompt_code,
            negative_code=negative_code,
            prompt_chars=len(prompt_value),
            negative_chars=len(negative_value),
        )

    def save_fingerprint(self, result: FingerprintResult) -> None:
        self.db.execute(
            """
            INSERT OR IGNORE INTO generation_fingerprints
            (fingerprint_hash, fingerprint_version, filename_code, descriptor,
             canonical_json, prompt_code, negative_code, prompt_chars,
             negative_chars, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                result.fingerprint_hash,
                FINGERPRINT_VERSION,
                result.filename_code,
                result.descriptor,
                result.canonical_json,
                result.prompt_code,
                result.negative_code,
                result.prompt_chars,
                result.negative_chars,
                now_iso(),
            ),
        )
        self.db.commit()

    def record_report(self, path: Path, result: FingerprintResult | None, error: str | None) -> None:
        status = "indexed" if result else "skipped"
        self.db.execute(
            """
            INSERT OR REPLACE INTO cleaned_reports
            (report_path, report_name, fingerprint_hash, fingerprint_code,
             status, error, imported_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(path.resolve()),
                path.name,
                result.fingerprint_hash if result else None,
                result.filename_code if result else None,
                status,
                error,
                now_iso(),
            ),
        )
        self.db.commit()


def extract_cleaned_metadata(path: Path) -> dict[str, Any]:
    text = path.read_text(encoding="utf-8", errors="replace")
    marker = None
    for line in text.splitlines():
        if line.strip().startswith('{"cleaned":'):
            try:
                marker = json.loads(line.strip())
            except json.JSONDecodeError:
                pass
            break
    if not marker or marker.get("cleaned") is not True:
        raise ValueError("missing valid cleaned:true marker")

    # Windows PowerShell's UTF-8 output may leave a BOM on the first header.
    # It is transport metadata, not part of the section name.
    lines = [line.lstrip("\ufeff") if index == 0 else line for index, line in enumerate(text.splitlines())]
    try:
        header_index = next(i for i, line in enumerate(lines) if line.strip() == "--- normalized metadata (one-line JSON) ---")
    except StopIteration as exc:
        raise ValueError("missing normalized metadata JSON section") from exc

    for line in lines[header_index + 1 :]:
        if not line.strip():
            continue
        try:
            payload = json.loads(line.strip())
        except json.JSONDecodeError as exc:
            raise ValueError("normalized metadata line is not valid JSON") from exc
        if not isinstance(payload, dict):
            raise ValueError("normalized metadata must be a JSON object")
        payload.pop("source_report", None)
        # The source filename is evidence for humans, but must not change the
        # generation fingerprint or the canonical filename.
        payload.pop("source_image", None)
        payload.pop("original_image_name", None)
        payload.pop("generated_name", None)
        return payload
    raise ValueError("normalized metadata JSON is empty")


def ingest_folder(db: FingerprintDatabase, input_folder: Path) -> dict[str, int]:
    counts = {"found": 0, "indexed": 0, "skipped": 0}
    for path in sorted(input_folder.rglob("*.txt")):
        counts["found"] += 1
        try:
            fields = extract_cleaned_metadata(path)
            result = db.create_fingerprint(fields)
            db.save_fingerprint(result)
            db.record_report(path, result, None)
            counts["indexed"] += 1
        except (OSError, ValueError, KeyError, TypeError) as exc:
            db.record_report(path, None, str(exc))
            counts["skipped"] += 1
    return counts


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Index cleaned prompt metadata without opening image files")
    parser.add_argument("--db", type=Path, required=True, help="SQLite database path")
    parser.add_argument("--input-folder", type=Path, required=True, help="Folder containing cleaned .txt reports")
    return parser


def main(argv: Iterable[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if not args.input_folder.is_dir():
        raise SystemExit(f"Input folder does not exist: {args.input_folder}")
    database = FingerprintDatabase(args.db)
    try:
        counts = ingest_folder(database, args.input_folder)
        print(json.dumps(counts, sort_keys=True))
    finally:
        database.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
