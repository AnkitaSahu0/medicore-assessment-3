from __future__ import annotations

from datetime import datetime
from math import isnan
from typing import Any, Literal
from pydantic import BaseModel, Field

ALLOWED_UNITS = {
    "mg/dL",
    "mmol/L",
    "g/dL",
    "mIU/L",
    "U/L",
    "%",
    "cells/uL",
    "10^9/L",
    "mmHg",
    "bpm",
}


class RawLabRecord(BaseModel):
    record_id: str | None = None
    patient_ref: str | None = None
    test_code: str | None = None
    value: Any = None
    unit: str | None = None
    reference_low: float | None = None
    reference_high: float | None = None
    ordered_at: str | None = None
    collected_at: str | None = None
    verified_at: str | None = None


class RawAppointmentRecord(BaseModel):
    appointment_id: str | None = None
    department_id: str | None = None
    provider_id: str | None = None
    starts_at: str | None = None
    ends_at: str | None = None
    checked_in_at: str | None = None
    encounter_started_at: str | None = None
    status: str | None = None


class ValidationIssue(BaseModel):
    index: int
    record_id: str | None
    errors: list[str]


class ValidatedLabRecord(BaseModel):
    record_id: str
    patient_ref: str
    test_code: str
    value: float
    unit: str
    reference_low: float | None = None
    reference_high: float | None = None
    range_status: Literal["within_reference", "below_reference", "above_reference", "unclassified"]
    turnaround_minutes: float | None = None


def _parse_iso(ts: str | None) -> datetime | None:
    if not ts or not isinstance(ts, str):
        return None
    try:
        cleaned = ts.replace("Z", "+00:00")
        return datetime.fromisoformat(cleaned)
    except ValueError:
        return None


def process_lab_dataset(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Validate synthetic lab records, units, and reference bounds safely without crashing on malformed rows."""
    valid: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []
    unit_counts: dict[str, int] = {}
    turnarounds: list[float] = []

    for idx, raw in enumerate(records):
        errors: list[str] = []
        record_id = str(raw.get("record_id") or f"row-{idx}")
        patient_ref = raw.get("patient_ref")
        test_code = raw.get("test_code")
        unit = raw.get("unit")
        raw_val = raw.get("value")
        ref_low = raw.get("reference_low")
        ref_high = raw.get("reference_high")

        if not patient_ref or not isinstance(patient_ref, str):
            errors.append("missing_patient_ref")
        if not test_code or not isinstance(test_code, str):
            errors.append("missing_test_code")
        if not unit or unit not in ALLOWED_UNITS:
            errors.append(f"invalid_or_unsupported_unit:{unit}")

        numeric_val: float | None = None
        if raw_val is None or raw_val == "":
            errors.append("missing_value")
        else:
            try:
                numeric_val = float(raw_val)
                if isnan(numeric_val) or numeric_val < 0:
                    errors.append("invalid_numeric_value")
            except (TypeError, ValueError):
                errors.append("non_numeric_value")

        parsed_low: float | None = None
        parsed_high: float | None = None
        if ref_low is not None:
            try:
                parsed_low = float(ref_low)
            except (TypeError, ValueError):
                errors.append("invalid_reference_low")
        if ref_high is not None:
            try:
                parsed_high = float(ref_high)
            except (TypeError, ValueError):
                errors.append("invalid_reference_high")

        if parsed_low is not None and parsed_high is not None and parsed_low > parsed_high:
            errors.append("inverted_reference_range")

        ordered_dt = _parse_iso(raw.get("ordered_at"))
        verified_dt = _parse_iso(raw.get("verified_at"))
        turnaround_minutes: float | None = None
        if ordered_dt and verified_dt:
            diff_min = (verified_dt - ordered_dt).total_seconds() / 60.0
            if diff_min < 0:
                errors.append("verified_before_ordered")
            else:
                turnaround_minutes = round(diff_min, 2)

        if errors:
            rejected.append({"index": idx, "record_id": record_id, "errors": errors})
            continue

        assert numeric_val is not None and isinstance(unit, str)
        range_status: Literal["within_reference", "below_reference", "above_reference", "unclassified"] = "unclassified"
        if parsed_low is not None and numeric_val < parsed_low:
            range_status = "below_reference"
        elif parsed_high is not None and numeric_val > parsed_high:
            range_status = "above_reference"
        elif parsed_low is not None or parsed_high is not None:
            range_status = "within_reference"

        unit_counts[unit] = unit_counts.get(unit, 0) + 1
        if turnaround_minutes is not None:
            turnarounds.append(turnaround_minutes)

        valid.append(
            ValidatedLabRecord(
                record_id=record_id,
                patient_ref=str(patient_ref),
                test_code=str(test_code).upper(),
                value=numeric_val,
                unit=unit,
                reference_low=parsed_low,
                reference_high=parsed_high,
                range_status=range_status,
                turnaround_minutes=turnaround_minutes,
            ).model_dump()
        )

    avg_turnaround = round(sum(turnarounds) / len(turnarounds), 2) if turnarounds else None
    return {
        "total_received": len(records),
        "valid_count": len(valid),
        "rejected_count": len(rejected),
        "unit_distribution": unit_counts,
        "average_turnaround_minutes": avg_turnaround,
        "valid_records": valid,
        "rejected_records": rejected,
    }


def compute_operational_summary(
    appointments: list[dict[str, Any]],
    lab_orders: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute operational utilization, wait-time, and lab turnaround metrics (no clinical diagnoses)."""
    total_appts = len(appointments)
    status_breakdown: dict[str, int] = {}
    wait_times_min: list[float] = []
    booked_minutes = 0.0
    provider_ids: set[str] = set()

    for appt in appointments:
        status = str(appt.get("status") or "unknown")
        status_breakdown[status] = status_breakdown.get(status, 0) + 1
        if appt.get("provider_id"):
            provider_ids.add(str(appt["provider_id"]))

        start_dt = _parse_iso(appt.get("starts_at"))
        end_dt = _parse_iso(appt.get("ends_at"))
        if start_dt and end_dt and end_dt > start_dt and status not in {"cancelled", "no_show"}:
            booked_minutes += (end_dt - start_dt).total_seconds() / 60.0

        checked_in_dt = _parse_iso(appt.get("checked_in_at"))
        enc_start_dt = _parse_iso(appt.get("encounter_started_at"))
        if checked_in_dt and enc_start_dt and enc_start_dt >= checked_in_dt:
            wait_times_min.append((enc_start_dt - checked_in_dt).total_seconds() / 60.0)

    active_appts = total_appts - status_breakdown.get("cancelled", 0) - status_breakdown.get("no_show", 0)
    # Utilization against an 8-hour (480 min) standard shift per active provider
    capacity_minutes = max(len(provider_ids), 1) * 480.0
    utilization_pct = round(min((booked_minutes / capacity_minutes) * 100.0, 100.0), 2) if total_appts > 0 else 0.0

    lab_turnaround_min: list[float] = []
    lab_status_breakdown: dict[str, int] = {}
    for lab in lab_orders:
        l_status = str(lab.get("status") or "unknown")
        lab_status_breakdown[l_status] = lab_status_breakdown.get(l_status, 0) + 1
        ord_dt = _parse_iso(lab.get("ordered_at"))
        ver_dt = _parse_iso(lab.get("verified_at"))
        if ord_dt and ver_dt and ver_dt >= ord_dt:
            lab_turnaround_min.append((ver_dt - ord_dt).total_seconds() / 60.0)

    return {
        "disclaimer": "Operational telemetry only. Does not generate medical diagnoses or treatment recommendations.",
        "appointments": {
            "total": total_appts,
            "active": active_appts,
            "utilization_pct": utilization_pct,
            "booked_minutes": round(booked_minutes, 1),
            "status_breakdown": status_breakdown,
            "avg_wait_time_minutes": round(sum(wait_times_min) / len(wait_times_min), 2) if wait_times_min else None,
        },
        "laboratory": {
            "total_orders": len(lab_orders),
            "status_breakdown": lab_status_breakdown,
            "avg_turnaround_minutes": round(sum(lab_turnaround_min) / len(lab_turnaround_min), 2)
            if lab_turnaround_min
            else None,
            "max_turnaround_minutes": round(max(lab_turnaround_min), 2) if lab_turnaround_min else None,
        },
    }


def compute_population_demographics(patients: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute synthetic population age-band and gender counts (strictly non-diagnostic)."""
    gender_counts: dict[str, int] = {}
    age_bands = {"0-17": 0, "18-39": 0, "40-64": 0, "65+": 0, "unknown": 0}
    current_year = 2026

    for p in patients:
        gender = str(p.get("gender") or "unknown")
        gender_counts[gender] = gender_counts.get(gender, 0) + 1
        dob = p.get("date_of_birth")
        if isinstance(dob, str) and len(dob) >= 4 and dob[:4].isdigit():
            age = max(0, current_year - int(dob[:4]))
            if age < 18:
                age_bands["0-17"] += 1
            elif age < 40:
                age_bands["18-39"] += 1
            elif age < 65:
                age_bands["40-64"] += 1
            else:
                age_bands["65+"] += 1
        else:
            age_bands["unknown"] += 1

    return {
        "disclaimer": "Synthetic population administrative summary only. No clinical diagnosis or treatment inference.",
        "total_patients": len(patients),
        "gender_distribution": gender_counts,
        "age_bands": age_bands,
    }
