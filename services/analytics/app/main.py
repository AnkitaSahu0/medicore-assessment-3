from typing import Any
from fastapi import FastAPI
from pydantic import BaseModel, Field
from .processor import (
    compute_operational_summary,
    compute_population_demographics,
    process_lab_dataset,
)

app = FastAPI(
    title="MediCore Clinical Analytics & Data Processing Service",
    version="1.0.0",
    description="Bounded operational reporting and synthetic dataset validation service. Strictly non-diagnostic.",
)


class LabBatchRequest(BaseModel):
    records: list[dict[str, Any]] = Field(default_factory=list)


class OperationalSummaryRequest(BaseModel):
    appointments: list[dict[str, Any]] = Field(default_factory=list)
    lab_orders: list[dict[str, Any]] = Field(default_factory=list)


class PopulationRequest(BaseModel):
    patients: list[dict[str, Any]] = Field(default_factory=list)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "medicore-analytics"}


@app.get("/ready")
def ready() -> dict[str, str]:
    return {"status": "ready"}


@app.post("/api/v1/processing/validate-labs")
def validate_labs(payload: LabBatchRequest) -> dict[str, Any]:
    return process_lab_dataset(payload.records)


@app.post("/api/v1/analytics/operational-summary")
def operational_summary(payload: OperationalSummaryRequest) -> dict[str, Any]:
    return compute_operational_summary(payload.appointments, payload.lab_orders)


@app.post("/api/v1/analytics/population-demographics")
def population_demographics(payload: PopulationRequest) -> dict[str, Any]:
    return compute_population_demographics(payload.patients)
