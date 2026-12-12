import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.access import AccessLevel, require_patient_access
from app.core.database import get_db
from app.deps import get_current_user
from app.models.feststellung import Feststellung
from app.models.user import User
from app.schemas.feststellung import FeststellungCreateRequest, FeststellungDto, FeststellungUpdateRequest
from app.services.gdb import latest_query, sync_ausweis_reminder

router = APIRouter()


async def _get_owned(feststellung_id, user, db) -> Feststellung:
    row = (await db.execute(select(Feststellung).where(
        Feststellung.id == feststellung_id, Feststellung.is_deleted == False,  # noqa: E712
    ))).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    await require_patient_access(row.patient_id, user, db, AccessLevel.contribute)
    return row


@router.get("/patients/{patient_id}/feststellungen", response_model=list[FeststellungDto])
async def list_feststellungen(
    patient_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Newest first by valid_from: a Bescheid often takes effect retroactively (ADR 065)."""
    await require_patient_access(patient_id, user, db)
    return (await db.execute(latest_query(patient_id))).scalars().all()


@router.post("/patients/{patient_id}/feststellungen", response_model=FeststellungDto, status_code=status.HTTP_201_CREATED)
async def create_feststellung(
    patient_id: uuid.UUID,
    body: FeststellungCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await require_patient_access(patient_id, user, db, AccessLevel.contribute)
    row = Feststellung(patient_id=patient_id, owner_id=user.id, source="manual", **body.model_dump())
    db.add(row)
    await sync_ausweis_reminder(db, patient_id, user.id)
    await db.commit()
    await db.refresh(row)
    return row


@router.put("/feststellungen/{feststellung_id}", response_model=FeststellungDto)
async def update_feststellung(
    feststellung_id: uuid.UUID,
    body: FeststellungUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row = await _get_owned(feststellung_id, user, db)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(row, field, value)
    await sync_ausweis_reminder(db, row.patient_id, user.id)
    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/feststellungen/{feststellung_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_feststellung(
    feststellung_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row = await _get_owned(feststellung_id, user, db)
    row.is_deleted = True
    await sync_ausweis_reminder(db, row.patient_id, user.id)
    await db.commit()
