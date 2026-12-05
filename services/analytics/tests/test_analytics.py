from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_readiness():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_lab_validation_handles_valid_and_malformed_rows():
    payload = {
        "records": [
            {
                "record_id": "LAB-1",
                "patient_ref": "MRN-2026-100421",
                "test_code": "LIPID",
                "value": 176,
                "unit": "mg/dL",
                "reference_low": 120,
                "reference_high": 200,
                "ordered_at": "2026-12-04T09:00:00Z",
                "verified_at": "2026-12-04T09:42:00Z",
            },
            {
                "record_id": "LAB-BAD-UNIT",
                "patient_ref": "MRN-2026-100422",
                "test_code": "GLU",
                "value": 95,
                "unit": "bad_unit",
                "reference_low": 70,
                "reference_high": 100,
            },
            {
                "record_id": "LAB-INVERTED",
                "patient_ref": "MRN-2026-100423",
                "test_code": "TSH",
                "value": "not-a-number",
                "unit": "mIU/L",
                "reference_low": 5.0,
                "reference_high": 1.0,
            },
        ]
    }
    res = client.post("/api/v1/processing/validate-labs", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["total_received"] == 3
    assert body["valid_count"] == 1
    assert body["rejected_count"] == 2
    assert body["average_turnaround_minutes"] == 42.0
    assert body["valid_records"][0]["range_status"] == "within_reference"
    assert "invalid_or_unsupported_unit:bad_unit" in body["rejected_records"][0]["errors"]
    assert "non_numeric_value" in body["rejected_records"][1]["errors"]
    assert "inverted_reference_range" in body["rejected_records"][1]["errors"]


def test_operational_summary_metrics_and_no_diagnosis_policy():
    payload = {
        "appointments": [
            {
                "appointment_id": "a1",
                "provider_id": "p1",
                "starts_at": "2026-12-04T09:00:00Z",
                "ends_at": "2026-12-04T09:30:00Z",
                "checked_in_at": "2026-12-04T08:50:00Z",
                "encounter_started_at": "2026-12-04T09:05:00Z",
                "status": "completed",
            },
            {
                "appointment_id": "a2",
                "provider_id": "p1",
                "starts_at": "2026-12-04T10:00:00Z",
                "ends_at": "2026-12-04T10:30:00Z",
                "status": "cancelled",
            },
        ],
        "lab_orders": [
            {
                "order_id": "l1",
                "status": "verified",
                "ordered_at": "2026-12-04T09:10:00Z",
                "verified_at": "2026-12-04T10:10:00Z",
            }
        ],
    }
    res = client.post("/api/v1/analytics/operational-summary", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert "Does not generate medical diagnoses" in body["disclaimer"]
    assert body["appointments"]["active"] == 1
    assert body["appointments"]["avg_wait_time_minutes"] == 15.0
    assert body["laboratory"]["avg_turnaround_minutes"] == 60.0


def test_population_demographics():
    res = client.post(
        "/api/v1/analytics/population-demographics",
        json={
            "patients": [
                {"gender": "female", "date_of_birth": "1989-04-14"},
                {"gender": "male", "date_of_birth": "1955-01-20"},
                {"gender": "female", "date_of_birth": "2015-08-09"},
            ]
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["total_patients"] == 3
    assert data["age_bands"]["0-17"] == 1
    assert data["age_bands"]["18-39"] == 1
    assert data["age_bands"]["65+"] == 1
