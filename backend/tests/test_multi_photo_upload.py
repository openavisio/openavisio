"""Several photos of one paper document become one PDF Document (#486, ADR 066)."""

import io
import re
from datetime import UTC, datetime

from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.models.access import PatientAccess
from app.models.patient import Patient
from app.models.user import User


async def _setup(db: AsyncSession, client: AsyncClient):
    u = User(email="photos@t.com", hashed_password=hash_password("Pass1!"), role="user",
             is_active=True, first_name="T", last_name="User")
    db.add(u)
    await db.commit()
    p = Patient(given_name="Emma", family_name="Test", created_by=u.id)
    db.add(p)
    await db.commit()
    db.add(PatientAccess(patient_id=p.id, user_id=u.id, access_level="admin", granted_at=datetime.now(UTC)))
    await db.commit()
    r = await client.post("/api/auth/login", json={"email": "photos@t.com", "password": "Pass1!"})
    return p, {"Authorization": f"Bearer {r.json()['access_token']}"}


def _jpeg(size) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, "white").save(buf, "JPEG")
    return buf.getvalue()


async def test_photos_join_into_one_pdf(client: AsyncClient, db: AsyncSession):
    p, h = await _setup(db, client)
    photos = [("file", (f"IMG_{i}.jpg", _jpeg((400, 300 + i)), "image/jpeg")) for i in range(3)]
    r = await client.post(f"/api/patients/{p.id}/documents/upload", headers=h, files=photos)
    assert r.status_code == 201, r.text
    doc = r.json()
    assert doc["content_type"] == "application/pdf" and doc["file_name"] == "IMG_0.pdf"

    pdf = (await client.get(f"/api/documents/{doc['id']}/file", headers=h)).content
    assert pdf.startswith(b"%PDF")
    assert re.findall(rb"/Count (\d+)", pdf)[-1] == b"3", "one page per photo"

    r = await client.post(f"/api/patients/{p.id}/documents/upload", headers=h, files=photos)
    assert r.status_code == 409, "the same photos again are a duplicate"

    r = await client.post(f"/api/patients/{p.id}/documents/upload", headers=h,
                          files=[("file", ("a.jpg", _jpeg((10, 10)), "image/jpeg")),
                                 ("file", ("b.pdf", b"%PDF-1.4", "application/pdf"))])
    assert r.status_code == 422, "only photos are joined"

    r = await client.post(f"/api/patients/{p.id}/documents/upload", headers=h,
                          files=[("file", ("a.jpg", b"not an image", "image/jpeg")),
                                 ("file", ("b.jpg", _jpeg((10, 10)), "image/jpeg"))])
    assert r.status_code == 422, "an unreadable photo is refused, not a 500"


async def test_single_file_upload_unchanged(client: AsyncClient, db: AsyncSession):
    p, h = await _setup(db, client)
    r = await client.post(f"/api/patients/{p.id}/documents/upload", headers=h,
                          files={"file": ("brief.jpg", _jpeg((50, 50)), "image/jpeg")})
    assert r.status_code == 201
    assert r.json()["content_type"] == "image/jpeg" and r.json()["file_name"] == "brief.jpg"
