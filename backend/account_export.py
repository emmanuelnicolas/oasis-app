"""Private account archive. Never publish a URL or store a copy in R2."""
import asyncio
import json
import re
import shutil
import tempfile
from contextlib import closing
from zipfile import ZipFile

from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool
from starlette.responses import StreamingResponse

COLLECTIONS = (
    "product_analyses", "skin_analyses", "skin_tracking", "journal",
    "routines", "tracking", "product_feedback", "product_trials",
    "product_analysis_usage", "skin_analysis_usage",
)
PROFILE = (
    "user_id", "name", "email", "picture", "created_at", "last_active_at",
    "selfie_consent", "selfie_history",
    "skin_profile", "profile_updated_at", "subscription",
)
_busy = set()


class PrivateZip(StreamingResponse):
    def __init__(self, file):
        self.file = file
        size = file.tell()
        file.seek(0)
        super().__init__(
            iter(lambda: file.read(65536), b""),
            media_type="application/zip",
            headers={
                "Content-Length": str(size),
                "Content-Disposition": 'attachment; filename="OASIS.zip"',
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            self.file.close()


def add_photo(archive, row, number, prefix, client, bucket, decode):
    key = row.pop("image_key", None)
    inline = row.pop("image_base64", None)
    row.pop("image_url", None)
    if not key and not inline:
        return
    path = f"photos/{number:06d}.jpg"
    if key:
        tracking = row.get("tracking_id", "")
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", tracking) or key != f"{prefix}{tracking}.jpg":
            raise ValueError("Invalid photo reference")
        with closing(client.get_object(Bucket=bucket, Key=key)["Body"]) as source:
            with archive.open(path, "w") as target:
                shutil.copyfileobj(source, target, 65536)
    else:
        data = decode(inline)
        if data.startswith(b"\x89PNG"):
            path = path[:-3] + "png"
        archive.writestr(path, data)
    row["photo"] = path


async def build_export(db, user, prefix, client, bucket, decode):
    owner = user["user_id"]
    if owner in _busy:
        raise HTTPException(429, "Un export est déjà en cours.")
    _busy.add(owner)
    file = None
    try:
        file = tempfile.TemporaryFile()
        with ZipFile(file, "w") as archive:
            profile = {k: user[k] for k in PROFILE if k in user}
            archive.writestr("profil.json", json.dumps(profile, ensure_ascii=False, default=str, indent=2))
            number = 0
            for name in COLLECTIONS:
                # A second temporary file allows photos to be written while
                # processing the Mongo cursor, without buffering entire lists.
                with tempfile.TemporaryFile() as rows:
                    rows.write(b"[")
                    first = True
                    cursor = db[name].find({"user_id": owner}, {"_id": 0, "_reuse": 0})
                    async for row in cursor:
                        if row.get("user_id") != owner:
                            raise ValueError("Invalid owner")
                        if name in ("skin_tracking", "journal"):
                            number += 1
                            await run_in_threadpool(
                                add_photo, archive, row, number, prefix, client, bucket, decode
                            )
                        if not first:
                            rows.write(b",")
                        first = False
                        rows.write(json.dumps(row, ensure_ascii=False, default=str, indent=2).encode())
                    rows.write(b"]")
                    rows.seek(0)
                    with archive.open(f"{name}.json", "w") as target:
                        await run_in_threadpool(shutil.copyfileobj, rows, target)
        return PrivateZip(file)
    except (Exception, asyncio.CancelledError) as exc:
        if file is not None:
            file.close()
        if isinstance(exc, asyncio.CancelledError):
            raise
        raise HTTPException(503, "Export indisponible. Réessayez plus tard.") from None
    finally:
        _busy.discard(owner)
